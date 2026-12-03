<?php

namespace App\Mcp\Tools;

use App\Models\Note\Note;
use App\Models\Note\NoteFolder;
use App\Models\Note\NoteVersion;
use App\Models\Owner;
use App\Models\User;
use App\Support\Live\Collab;
use App\Support\Note\InsideBlocks;
use App\Support\Note\NoteBlockProblem;
use App\Support\Note\NoteBlocks;
use App\Support\Note\PageLinks;
use App\Support\Note\SyncedBlocks;
use Carbon\Exceptions\InvalidFormatException;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\JsonSchema\Types\Type;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Response;

/**
 * Base for the note tools shared by both MCP servers. Finding, listing and
 * folders are FiledTool's; notes add their Markdown.
 *
 * @extends FiledTool<NoteFolder, Note>
 */
abstract class NoteTool extends FiledTool
{
    protected function noun(): string
    {
        return 'note';
    }

    /**
     * Note folders came first, so theirs is the plain name.
     */
    protected function folderTool(): string
    {
        return 'list-folders';
    }

    /**
     * @return HasMany<NoteFolder, covariant Model&Owner>
     */
    protected function folders(Owner $owner): HasMany
    {
        return $owner->noteFolders();
    }

    /**
     * @return HasMany<Note, covariant Model&Owner>
     */
    protected function things(Owner $owner): HasMany
    {
        return $owner->notes();
    }

    /**
     * By ref_id, a synced block is read and changed as a note is; only lists
     * leave it out.
     *
     * @return Note|null
     */
    protected function find(Owner $owner, string $refId): ?Model
    {
        return $owner->notesAndSyncedBlocks()->getQuery()->where('ref_id', $refId)->first();
    }

    protected function searchIn(): array
    {
        return ['title' => 'title', 'plain_text' => 'text'];
    }

    /**
     * @param  Note  $thing
     */
    protected function details(Model $thing): array
    {
        return array_filter(['is_wide' => $thing->is_wide, 'position' => $thing->position, 'synced_block' => $thing->synced ?: null], fn ($value) => $value !== null);
    }

    /** The changes edit-note and edit-notes make (NoteBlocks::apply). */
    protected const EDIT_OPS = ['replace', 'replace_text', 'insert_before', 'insert_after', 'append', 'prepend', 'delete', 'move', ...InsideBlocks::TABLE_OPS];

    /** A row or column: its words, or its number. */
    private const ROW = ['nullable', 'regex:/^.{1,200}$/su'];

    /**
     * The "changes" edit-note and edit-notes take, as their schema.
     */
    protected function changesArgument(JsonSchema $schema): Type
    {
        return $schema->array()->max(100)->items($schema->object([
            'op' => $schema->string()->enum(self::EDIT_OPS)->required(),
            'block' => $schema->string()->max(32)->description('The block\'s id (a list item\'s, too).'),
            'markdown' => $schema->string()->description('The new content, as Markdown: for a row, one line of cells ("| Tea | 45 |").'),
            'find' => $schema->string()->max(2000)->description('For replace_text: the words to change, in the block exactly once.'),
            'with' => $schema->string()->max(20000)->description('For replace_text: the words they become, plain ("" to take them out).'),
            'row' => $schema->string()->max(200)->description('For a table: the row, by its first cell\'s words or its number (1 is the first row).'),
            'column' => $schema->string()->max(200)->description('For replace_cell: the column, by its header\'s words or its number.'),
            'after' => $schema->string()->max(200)->description('For move: the block it goes after. For insert_row: the row it goes after.'),
            'before' => $schema->string()->max(200)->description('For move: the block it goes before. For insert_row: the row it goes before.'),
        ]))->description('The changes, made in order.');
    }

    /**
     * Rules for "changes" at $at ("changes", "notes.*.changes").
     *
     * @return array<string, mixed>
     */
    protected function changesRules(string $at): array
    {
        return [
            $at => ['required', 'array', 'min:1', 'max:100'],
            "{$at}.*.op" => ['required', Rule::in(self::EDIT_OPS)],
            "{$at}.*.block" => ['nullable', 'string', 'max:32'],
            "{$at}.*.markdown" => ['nullable', 'string', 'max:200000'],
            "{$at}.*.find" => ['nullable', 'string', 'max:2000'],
            "{$at}.*.with" => ['nullable', 'string', 'max:20000'],
            "{$at}.*.row" => self::ROW,
            "{$at}.*.column" => self::ROW,
            "{$at}.*.after" => self::ROW,
            "{$at}.*.before" => self::ROW,
        ];
    }

    /**
     * Changes worked out on the note as everyone has it now, nothing written
     * yet: the error to answer with when they can't be made, or the note has
     * changed since "base".
     *
     * @param  list<array<string, mixed>>  $changes
     * @return array{doc: array<string, mixed>, edits: list<array<string, mixed>>, changed: list<string>, unlinked: list<string>}|Response
     */
    protected function planEdit(Note $note, array $changes, ?string $base, Owner $owner): array|Response
    {
        // The ids are checked against the note as everyone has it now
        Collab::flush($note);
        $note->refresh();

        if (filled($base) && ($refused = $this->refusedSince($note, $base))) {
            return $refused;
        }

        try {
            $done = NoteBlocks::apply($note->content, $changes);
        } catch (NoteBlockProblem $problem) {
            return Response::error($problem->getMessage().$this->syncedHint($note, $changes, $owner));
        }

        // Words under ":::synced" that can't be written are refused here,
        // before anything is; new ones are made as it is written
        SyncedBlocks::settledEdit($done, $note, null, write: false);

        // [[Title]] in what was written is pointed at the page of that name
        // here: a note that is open is changed in its live copy, which
        // nothing on the server reads the links of
        [$done['edits']] = PageLinks::resolve($done['edits'], $owner);
        [$done['doc'], $unlinked] = PageLinks::resolve($done['doc'], $owner);

        return [...$done, 'unlinked' => $unlinked];
    }

    /**
     * Where to make a change that named a block inside a synced block, or the
     * words of one: they are its own, not the note's.
     *
     * @param  list<array<string, mixed>>  $changes
     */
    private function syncedHint(Note $note, array $changes, Owner $owner): string
    {
        $named = array_filter(array_column($changes, 'block'), 'is_string');

        foreach (SyncedBlocks::shown($note->content, $owner)['content'] ?? [] as $block) {
            foreach (NoteBlocks::syncedIn($block) as $ref => $ids) {
                if (array_intersect($named, $ids) !== []) {
                    return " That is in the synced block {$ref}, whose words are changed in every note it is in: edit-note with ref_id \"{$ref}\".";
                }
            }
        }

        return '';
    }

    /**
     * Writes what planEdit() worked out, and says how it went.
     *
     * @param  array{doc: array<string, mixed>, edits: list<array<string, mixed>>, changed: list<string>, unlinked: list<string>}  $plan
     * @return array<string, mixed>
     */
    protected function writeEdit(Note $note, array $plan, User $user): array
    {
        $plan = [...$plan, ...SyncedBlocks::settledEdit($plan, $note, $user->id)];

        // Open somewhere: made in the live copy, block by block, which the app is then handed
        $live = Collab::apply($note, $plan['edits'], $user);

        if ($live === null) {
            $note->content = $plan['doc'];
            $note->save();
        } else {
            $note->refresh();
        }

        return $this->answer($note, array_filter([
            'changed' => $plan['changed'],
            // Deleted by someone, live, in the moment between reading and changing
            'not_found' => $live['missing'] ?? null,
            ...($plan['unlinked'] === [] ? [] : PageLinks::report($plan['doc'])),
        ]));
    }

    /**
     * "since" and "base" as get-note, edit-note and update-note take them.
     */
    protected function sinceArgument(JsonSchema $schema, string $description): Type
    {
        return $schema->string()->max(40)->description($description.' A "version" from get-note (exact), or an "updated_at" you saw.');
    }

    /**
     * The version a "since" names: by its ref, or the note as it was saved at
     * that time (the newest version kept by then). A string says why there is
     * none.
     */
    protected function versionSince(Note $note, string $since): NoteVersion|string
    {
        $since = trim($since);
        $version = $note->versions()->where('ref_id', $since)->first();

        if ($version) {
            return $version;
        }

        try {
            $at = Carbon::parse($since);
        } catch (InvalidFormatException) {
            return "\"{$since}\" is neither a version of this note nor a time.";
        }

        // Its last save (the updated_at a write answers with) or later: as it is now
        if ($note->updated_at && $at->greaterThanOrEqualTo($note->updated_at)) {
            return $note->versionNow();
        }

        return $note->versions()->where('created_at', '<=', $at)->reorder('created_at', 'desc')->orderByDesc('id')->first()
            ?? "Nothing of this note is kept from {$since} or before (the oldest versions are let go): read it again.";
    }

    /**
     * What changed in the note since that version, block by block, with each
     * save since (who, when, how), and the version it is now. Empty but for
     * "version" and "unchanged" when nothing did.
     *
     * @return array<string, mixed>
     */
    protected function changesSince(Note $note, NoteVersion $base): array
    {
        $now = $note->versionNow();
        $changes = NoteBlocks::changes($base->content, $note->content);
        $since = ['version' => $base->ref_id, 'at' => $base->created_at?->toIso8601String()];

        if ($changes === [] && $base->title === $note->title) {
            return ['since' => $since, 'version' => $now->ref_id, 'unchanged' => "No changes since {$since['at']}."];
        }

        $saves = $note->versions()->with('user:id,name')->where('id', '>', $base->id)->reorder('id')->get()
            ->map(fn (NoteVersion $version) => $this->shownSave($version))->all();

        return array_filter([
            'since' => $since,
            'version' => $now->ref_id,
            'saves' => $saves,
            'title' => $base->title !== $note->title ? ['from' => $base->title, 'to' => $note->title] : null,
            ...$changes,
        ]);
    }

    /**
     * A version as a save: when, by whom, how, and how many blocks it changed.
     *
     * @return array<string, mixed>
     */
    protected function shownSave(NoteVersion $version): array
    {
        return [
            'version' => $version->ref_id,
            'at' => $version->created_at?->toIso8601String(),
            'by' => $version->user?->name,
            'via' => $version->via,
            'blocks' => $version->blocks,
        ];
    }

    /**
     * Refuses a write made from a reading that is out of date: null when the
     * note is as it was at "base", otherwise the error to answer with, saying
     * what changed and the version to send to write over it.
     */
    protected function refusedSince(Note $note, string $base): ?Response
    {
        $version = $this->versionSince($note, $base);

        if (is_string($version)) {
            return Response::error($version);
        }

        $since = $this->changesSince($note, $version);

        if (isset($since['unchanged'])) {
            return null;
        }

        return Response::error(
            "The note changed since {$base}, so nothing was written. Read what changed below; to write anyway, send base \"{$since['version']}\".\n"
            .json_encode($since, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        );
    }
}
