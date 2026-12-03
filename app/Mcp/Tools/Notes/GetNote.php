<?php

namespace App\Mcp\Tools\Notes;

use App\Mcp\Tools\NoteTool;
use App\Models\Note\Note;
use App\Support\Formula\NoteValues;
use App\Support\Live\Collab;
use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\NoteBlockProblem;
use App\Support\Note\NoteBlocks;
use App\Support\Note\NoteOrder;
use App\Support\Note\PageLinks;
use App\Support\Note\SyncedBlocks;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
Read a note, or the part you need. Cheapest first:

- changed since you read it? {"since": "<version>"}: one line ("unchanged") when nothing did, else
  only the blocks changed, added, removed or moved, by id, and each save since (who, how)
- where are some words? {"find": "PromptPay"}: the blocks holding them, ids and kinds only ("in" the
  list or table they are part of, "row" in a table)
- one part: {"section": "Payments"} (a heading and what follows it, up to the next as big) or
  {"blocks": [ids]}, as Markdown under each id; add "only_ids": true for the ids and kinds alone
- the whole note: no arguments. Its outline (each block's id, kind and first words), and when it is
  short, all of it as Markdown

Every answer has "version": the note exactly as you read it. In a folder kept in order
(set-note-order), "sequence" gives its place, the total, and the previous and next notes. Keep it: it is the exact anchor for
"since", and "base" on edit-note and update-note (an updated_at works too, less exactly). To change
part of a note, use edit-note with the ids from here; it sends only what changes. A list gives each
item's id too.

A "synced" block holds words shown in several notes, written ":::synced <ref_id>", its words, ":::".
Read or change them at that ref_id (get-note gives "used_in", the notes it is in): an edit there shows
in every one, and here "since" tells of none.

A live value is written {{ formula }} -- {{ trip("Shanghai").total_cost }}, {{ sum(table("Budget").thb) }},
{{ text(trip("Shanghai").day(5).date, "D j M") }} -- and shown as what it comes to now, among the same
owner's trips and tables. "values" gives what each in the note comes to, or why it can't be worked out.
TEXT)]
class GetNote extends NoteTool
{
    /** A note this long or shorter, as Markdown, comes whole with its outline. */
    private const WHOLE_UP_TO = 6000;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'section' => $schema->string()->max(255)->description('A heading\'s text: that heading and what follows it, up to the next heading as big.'),
            'blocks' => $schema->array()->max(100)->items($schema->string()->max(32))->description('Block ids from the outline, to read just those.'),
            'since' => $this->sinceArgument($schema, 'Only what changed since then.'),
            'find' => $schema->string()->max(200)->description('Words to look for (any case): the blocks holding them, as ids and kinds.'),
            'only_ids' => $schema->boolean()->description('With "section" or "blocks": the ids, kinds and first words, without the Markdown.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'section' => ['nullable', 'string', 'max:255'],
            'blocks' => ['nullable', 'array', 'max:100'],
            'blocks.*' => ['string', 'max:32'],
            'since' => ['nullable', 'string', 'max:40'],
            'find' => ['nullable', 'string', 'max:200'],
            'only_ids' => ['nullable', 'boolean'],
        ]);

        /** @var Note|null $note */
        $note = $this->find($owner, $validated['ref_id']);

        if (! $note) {
            return $this->notFound($validated['ref_id']);
        }

        // Open and being written in: read what everyone has typed, not what was kept a moment ago
        Collab::flush($note);
        $note->refresh();

        if (filled($validated['since'] ?? null)) {
            $base = $this->versionSince($note, $validated['since']);

            return is_string($base)
                ? Response::error($base)
                : Response::structured([...$this->summary($note), ...$this->changesSince($note, $base)]);
        }

        // What "since" asks from next time, and where it sits among its folder's notes
        $version = ['version' => $note->versionNow()->ref_id, ...array_filter(['sequence' => NoteOrder::around($note)])];

        // Each [[link]] written as its page is called now
        $content = PageLinks::named(SyncedBlocks::shown($note->content, $owner), $owner);

        if (filled($validated['find'] ?? null)) {
            return Response::structured([...$this->summary($note), ...$version, 'found' => NoteBlocks::found($content, $validated['find'])]);
        }

        // Markdown, or with only_ids just which blocks they are
        $shown = fn (array $blocks) => ($validated['only_ids'] ?? false)
            ? NoteBlocks::outline(['type' => 'doc', 'content' => $blocks])
            : NoteBlocks::present(array_values($blocks));

        try {
            if (filled($validated['section'] ?? null)) {
                return Response::structured([...$this->summary($note), ...$version, 'blocks' => $shown(NoteBlocks::section($content, $validated['section'])), ...$this->values($note)]);
            }

            if (filled($validated['blocks'] ?? null)) {
                return Response::structured([...$this->summary($note), ...$version, 'blocks' => $shown(NoteBlocks::find($content, $validated['blocks'])), ...$this->values($note)]);
            }
        } catch (NoteBlockProblem $problem) {
            return Response::error($problem->getMessage());
        }

        $markdown = TiptapMarkdown::toMarkdown($content);

        return Response::structured([
            ...$this->summary($note),
            ...$version,
            'outline' => NoteBlocks::outline($content),
            ...$this->linkedFrom($note, $request),
            ...$this->usedIn($note, $request),
            ...(mb_strlen($markdown) <= self::WHOLE_UP_TO
                ? ['markdown' => $markdown]
                : ['more' => 'The note is long, so only its outline is here. Read parts of it with "section" or "blocks".']),
            ...$this->values($note),
        ]);
    }

    /**
     * The notes a synced block is in.
     *
     * @return array{used_in?: list<array{ref_id: string, title: string}>}
     */
    private function usedIn(Note $note, Request $request): array
    {
        return ! $note->synced ? [] : [
            'used_in' => array_map(
                fn (array $one) => ['ref_id' => $one['ref_id'], 'title' => $one['title']],
                SyncedBlocks::usedIn($note, $this->targetUser($request))['notes'],
            ),
        ];
    }

    /**
     * The notes that link to this one, among those its reader may see.
     *
     * @return array{linked_from?: list<array{ref_id: string, title: string}>}
     */
    private function linkedFrom(Note $note, Request $request): array
    {
        $notes = PageLinks::linkedFrom($note, $this->targetUser($request));

        return $notes === [] ? [] : [
            'linked_from' => array_map(fn (array $from) => ['ref_id' => $from['ref_id'], 'title' => $from['title']], $notes),
        ];
    }

    /**
     * What each live value in the note comes to now, by its formula: the
     * text a reader sees, or {error}.
     *
     * @return array{values?: array<string, string|array{error: string}>}
     */
    private function values(Note $note): array
    {
        $expressions = NoteValues::expressions($note->content);

        if ($expressions === []) {
            return [];
        }

        return ['values' => array_map(
            fn (array $answer) => isset($answer['error']) ? ['error' => $answer['error']] : (string) ($answer['text'] ?? ''),
            NoteValues::of($note, $expressions),
        )];
    }
}
