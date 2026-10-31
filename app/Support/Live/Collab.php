<?php

namespace App\Support\Live;

use App\Http\Middleware\HandleInertiaRequests;
use App\Models\Board\Board;
use App\Models\Note\Note;
use App\Models\Note\NoteVersion;
use App\Models\User;
use App\Support\Note\NoteBlocks;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * The collaboration server (collab/server.mjs) from Laravel's side: which
 * note or board a shared document is, what it holds, and telling an open one
 * that it changed elsewhere.
 */
final class Collab
{
    /**
     * Whether notes and boards are edited live. Without the server, their
     * pages save as they always did.
     */
    public static function enabled(): bool
    {
        return filled(config('services.collab.url')) && filled(config('services.collab.secret'));
    }

    /**
     * The build of the app's pages, as each page carries it (Inertia's asset
     * version). An editor on another build may not know every kind of block,
     * and would delete what it can't show, so the collaboration server lets
     * in only this one. Null where nothing is built.
     */
    public static function build(): ?string
    {
        return app(HandleInertiaRequests::class)->version(request());
    }

    /**
     * The shared document's name, e.g. "notes.k3x9m2p7qa".
     */
    public static function documentName(Note|Board $thing): string
    {
        return ($thing instanceof Note ? 'notes' : 'boards').'.'.$thing->ref_id;
    }

    /**
     * The note or board a document name is for, if there is one.
     */
    public static function find(string $document): Note|Board|null
    {
        if (! preg_match('/^(notes|boards)\.([a-z0-9]{1,16})$/', $document, $name)) {
            return null;
        }

        $model = $name[1] === 'notes' ? Note::class : Board::class;

        return $model::query()->where('ref_id', $name[2])->first();
    }

    /**
     * What a document holds besides its shared state, as the server seeds it.
     *
     * @return array<string, mixed>
     */
    public static function values(Note|Board $thing): array
    {
        return $thing instanceof Note
            ? ['content' => $thing->content, 'title' => $thing->title, 'is_wide' => $thing->is_wide]
            : ['items' => $thing->content['items'] ?? [], 'deck' => $thing->content['deck'] ?? null, 'title' => $thing->title];
    }

    /**
     * What a save just changed that the people editing it share, in the form
     * values() gives it -- for replace().
     *
     * @return array<string, mixed>
     */
    public static function changes(Note|Board $thing): array
    {
        $values = self::values($thing);
        $changed = [];

        foreach ($thing->getChanges() as $column => $value) {
            // A board's items and deck live in its content
            $keys = $thing instanceof Board && $column === 'content' ? ['items', 'deck'] : [$column];

            foreach ($keys as $key) {
                if (array_key_exists($key, $values)) {
                    $changed[$key] = $values[$key];
                }
            }
        }

        return $changed;
    }

    /**
     * Takes a change made elsewhere into the document's shared state: the
     * server opens it from what was kept if nobody has it open, makes the
     * change as any other, and hands it back before it answers. Everyone who
     * has it open sees it, and a page that held a copy offline merges with it
     * on coming back -- where starting afresh from the saved content would
     * have had that copy's old items, and old values, merged back in (#64).
     * Answers whether the server took it.
     *
     * @param  array<string, mixed>  $changed  values as values() gives them
     */
    public static function replace(Note|Board $thing, array $changed): bool
    {
        return $changed === [] || self::ask('replace', $thing, $changed) !== null;
    }

    /**
     * replace() for what a save just changed; when the server can't take it,
     * the shared state no longer says what was saved, so it is dropped and the
     * next open starts afresh from the saved content -- as a new epoch, which
     * a page holding an older copy is made to reload rather than merge.
     */
    public static function replaceOrDrop(Note|Board $thing): void
    {
        if (! self::replace($thing, self::changes($thing)) && $thing->ydoc !== null) {
            $thing->ydoc = null;
            $thing->saveQuietly();
        }
    }

    /**
     * Has the server hand an open document to the app now, so what is read
     * next is what everyone has typed, not what was kept a moment ago. Never
     * throws: unanswered, what was kept is read. A page waiting on it gives
     * it less time than the default.
     */
    public static function flush(Note|Board $thing, int $timeout = 5): void
    {
        self::ask('flush', $thing, timeout: $timeout);
    }

    /**
     * How the store the server is about to make of this document was made,
     * when the app asked for it (apply()); taken once.
     */
    public static function viaOf(Note|Board $thing): ?string
    {
        return Cache::pull(self::viaKey($thing));
    }

    private static function viaKey(Note|Board $thing): string
    {
        return 'collab.via.'.self::documentName($thing);
    }

    /**
     * Makes changes by block or item in the live copy, when there is one:
     * only what they name changes, so whoever is typing elsewhere in it carries
     * on. The server hands the result to the app before it answers.
     *
     * Null when nobody has it open (or the server can't be reached): the
     * changes are then the app's to save itself.
     *
     * @param  list<array<string, mixed>>  $edits
     * @param  User|null  $by  who made them, kept as its last editor
     * @return array{missing: list<string>}|null
     */
    public static function apply(Note|Board $thing, array $edits, ?User $by = null): ?array
    {
        // Nothing the app being served would drop goes into the live copy (#65)
        if ($thing instanceof Note) {
            NoteBlocks::refuseUnserved($edits);
        }

        // The server keeps the result in a request of its own, before it
        // answers: that request is told how it was made (NoteVersion::$via)
        if (($via = Context::getHidden(NoteVersion::VIA_CONTEXT)) !== null) {
            Cache::put(self::viaKey($thing), $via, now()->addSeconds(30));
        }

        $answer = self::ask('apply', $thing, ['edits' => $edits, 'by' => $by?->id]);

        return ($answer['live'] ?? false) ? ['missing' => array_values($answer['missing'] ?? [])] : null;
    }

    /**
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>|null
     */
    private static function ask(string $path, Note|Board $thing, array $payload = [], int $timeout = 5): ?array
    {
        if (! self::enabled()) {
            return null;
        }

        try {
            return Http::timeout($timeout)
                ->withHeaders(['X-Collab-Secret' => config('services.collab.secret')])
                ->post(rtrim(config('services.collab.url'), '/').'/'.$path, [
                    'document' => self::documentName($thing),
                    // Anyone in it on an older build is put out first
                    'build' => self::build(),
                    ...$payload,
                ])
                ->throw()
                ->json();
        } catch (Throwable $problem) {
            report($problem);

            return null;
        }
    }
}
