<?php

namespace App\Support\Note;

use App\Models\Note\Note;
use App\Models\Owner;
use App\Models\User;
use App\Support\Dashboard\Previews;
use App\Support\Live\Collab;
use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Words shown in several notes at once: changed in one, changed in all.
 *
 * A synced block is kept as a small note of its own that no list of notes
 * shows (notes.synced), so it is co-edited, versioned and permitted as any
 * note is. A note it is shown in holds only a reference to it -- the block
 * "synced", by ref_id (features/notes/nodes/SyncedNode.ts) -- and note_links
 * says which notes those are. Unsynced in a note, its words are put there in
 * the reference's place, and no longer follow the others.
 *
 * What reads a note's words rather than editing them -- search, a PDF, a
 * file, a public link -- reads it opened(), each reference as the blocks it
 * stands for. What is kept or given to anyone takes only the same owner's;
 * made for one reader, whatever they may see.
 *
 * In Markdown it is ":::synced k3x9m2p7qa", its words, ":::" -- the words
 * there to be read, and changed at its own ref_id. Without a ref_id, the
 * words are made a new one (settled()).
 */
final class SyncedBlocks
{
    /** The block a reference is in a note's document. */
    public const NODE = 'synced';

    /** The most notes the block's menu names. */
    private const SHOWN = 50;

    /**
     * The synced blocks a document refers to, once each.
     *
     * @param  array<array-key, mixed>|null  $doc
     * @return list<string>
     */
    public static function refs(?array $doc): array
    {
        $refs = [];

        $look = function (array $node) use (&$look, &$refs): void {
            if (($node['type'] ?? null) === self::NODE && self::refOf($node) !== '') {
                $refs[self::refOf($node)] = true;
            }

            foreach ($node as $value) {
                if (is_array($value)) {
                    $look($value);
                }
            }
        };
        $look($doc ?? []);

        return array_map(strval(...), array_keys($refs));
    }

    /**
     * A new synced block of the owner's, holding these blocks.
     *
     * @param  list<array<string, mixed>>  $blocks
     */
    public static function make(Owner $owner, ?int $by, array $blocks): Note
    {
        $note = new Note;
        $note->setAttribute($owner->ownerColumn(), $owner->getKey());
        $note->created_by = $by;
        $note->synced = true;
        $note->content = ['type' => 'doc', 'content' => $blocks !== [] ? $blocks : [['type' => 'paragraph']]];
        $note->save();

        return $note;
    }

    /**
     * A document with each reference replaced by the blocks it stands for,
     * as whoever reads it without editing sees it. One that is gone, or not
     * the reader's to see, leaves nothing.
     *
     * @param  array<string, mixed>|null  $doc
     * @param  User|null  $reader  whom it is made for; null where it is kept, or anyone may read it
     * @return array<string, mixed>|null
     */
    public static function opened(?array $doc, Owner $owner, ?User $reader = null): ?array
    {
        if ($doc === null || self::refs($doc) === []) {
            return $doc;
        }

        $seen = [];

        return self::ownIds(self::expand($doc, self::finder($owner, $reader), false, []), $seen);
    }

    /**
     * A document with each reference holding the blocks it stands for, kept
     * as one block: how an MCP client reads it, and Markdown writes it.
     *
     * @param  array<string, mixed>|null  $doc
     * @return array<string, mixed>|null
     */
    public static function shown(?array $doc, Owner $owner): ?array
    {
        return $doc === null || self::refs($doc) === [] ? $doc : self::expand($doc, self::finder($owner, null), true, []);
    }

    /**
     * What was written as Markdown, with its synced blocks made references: a
     * new one made of the words of one without a ref_id, the words under one
     * that is there left to it. Only blocks read from Markdown hold words (a
     * reference the note keeps has no "content"), so anything else in the
     * tree is left as it is.
     *
     * Words changed under a ref_id are refused rather than written to every
     * note it is in, or lost: they may be an old reading of it.
     *
     * @template TTree of array<array-key, mixed>
     *
     * @param  TTree  $tree  a document, or parts of one
     * @param  list<string>  $had  the references the note already held, kept even when what they name is gone or another owner's
     * @param  bool  $write  false to only check that it can be done
     * @return TTree
     *
     * @throws ValidationException
     */
    public static function settled(array $tree, Owner $owner, ?int $by, array $had = [], bool $write = true): array
    {
        // The same new block in two parts of the tree -- a document and the
        // edits that make it so -- is made once
        $made = [];

        $settle = function (array $node) use (&$settle, &$made, $owner, $by, $had, $write): array {
            $ref = self::refOf($node);
            $blocks = array_values(array_filter($node['content'] ?? [], 'is_array'));
            $there = $ref === '' ? null : self::of($owner)->where('ref_id', $ref)->first();
            unset($node['content']);

            if ($ref !== '' && $there === null) {
                return match (true) {
                    in_array($ref, $had, true) => [$node],
                    // Brought from another space's note: its words, as a copy
                    $blocks !== [] => array_values(self::each($blocks, $settle)),
                    default => throw self::refused("There is no synced block {$ref} here. Leave the ref_id out to make a new one of the words written under it."),
                };
            }

            if ($there !== null) {
                if ($blocks !== [] && ! self::says($there, $blocks, $owner)) {
                    $notes = self::uses($there)->count();

                    throw self::refused("Nothing was written: the words under \":::synced {$ref}\" are not what it says now. It is shown in {$notes} ".Str::plural('note', $notes)." and changed in all of them at its own ref_id: edit-note (or update-note) with ref_id \"{$ref}\". Here, leave its words as get-note gives them, or write only \":::synced {$ref}\" and \":::\".");
                }

                return [$node];
            }

            $id = (string) ($node['attrs']['id'] ?? Str::random(16));

            if ($write) {
                $made[$id] ??= self::make($owner, $by, $blocks)->ref_id;
                $node['attrs']['ref'] = $made[$id];
            }

            return [$node];
        };

        /** @var TTree */
        return self::each($tree, $settle);
    }

    /**
     * What NoteBlocks::apply() worked out, settled(): its document and its
     * edits alike, for a note changed in its live copy.
     *
     * @param  array{doc: array<string, mixed>, edits: list<array<string, mixed>>, ...}  $done
     * @return array{doc: array<string, mixed>, edits: list<array<string, mixed>>}
     */
    public static function settledEdit(array $done, Note $note, ?int $by, bool $write = true): array
    {
        return self::settled(['doc' => $done['doc'], 'edits' => $done['edits']], $note->owner(), $by, self::refs($note->content), $write);
    }

    /**
     * The notes a synced block is shown in.
     *
     * @return Builder<Note>
     */
    public static function uses(Note $synced): Builder
    {
        return Note::query()->whereIn('id', DB::table('note_links')
            ->where('kind', self::NODE)
            ->where('ref', $synced->ref_id)
            ->select('note_id'));
    }

    /**
     * Those of them the reader may see, as the block's menu and its own page
     * name them, and how many there are besides.
     *
     * @return array{notes: list<array{ref_id: string, title: string, url: string, folder: string|null}>, more: int}
     */
    public static function usedIn(Note $synced, User $reader): array
    {
        $all = self::uses($synced)->with('folder')->orderBy('title')->orderBy('id')->get();
        $seen = $all->filter(fn (Note $note) => $reader->can('view', $note))->take(self::SHOWN);

        return [
            'notes' => array_values($seen->map(fn (Note $note) => [
                'ref_id' => $note->ref_id,
                'title' => $note->synced ? self::name($note) : $note->title,
                'url' => route('notes.show', $note, absolute: false),
                'folder' => $note->folder?->name,
            ])->all()),
            'more' => $all->count() - $seen->count(),
        ];
    }

    /**
     * What to call one: its title, when it was given one, or its first words.
     */
    public static function name(Note $synced): string
    {
        if (trim($synced->title) !== '') {
            return $synced->title;
        }

        $opening = Previews::opening((string) $synced->plain_text);

        return Str::limit(trim((string) ($opening['heading'] ?? '')) ?: trim($opening['text']), 80) ?: 'Empty synced block';
    }

    /**
     * Its words changed, or went: what the notes it is in keep of their own
     * words -- to search, and which pages they link to -- follows. Nobody
     * edited those notes, so nothing else of them changes.
     *
     * @param  list<int>  $done
     */
    public static function tellUses(Note $synced, array $done = []): void
    {
        $done[] = $synced->id;

        foreach (self::uses($synced)->whereNotIn('id', $done)->get() as $note) {
            $note->plain_text = $note->writtenOut();
            $note->timestamps = false;
            $note->saveQuietly();
            PageLinks::sync($note);

            if ($note->synced) {
                self::tellUses($note, $done);
            }
        }
    }

    /**
     * Unsynced everywhere: each note it is in keeps its words as they are
     * now, as its own, and the synced block is gone. A note that is open
     * changes there as it is done.
     */
    public static function unsyncAll(Note $synced, User $by): void
    {
        Collab::flush($synced);
        $synced->refresh();
        $blocks = array_values(array_filter($synced->content['content'] ?? [], 'is_array'));

        foreach (self::uses($synced)->get() as $note) {
            Collab::flush($note);
            $note->refresh();

            $edits = [];
            $doc = self::each($note->content ?? [], function (array $node) use (&$edits, $synced, $blocks): array {
                if (self::refOf($node) !== $synced->ref_id) {
                    return [$node];
                }

                $nodes = self::hiddenAs($node, NoteBlocks::copied($blocks));
                $edits[] = ['do' => 'replace', 'id' => $node['attrs']['id'] ?? '', 'nodes' => $nodes];

                return $nodes;
            }, onlyWritten: false);

            if ($edits !== [] && Collab::apply($note, $edits, $by) === null) {
                $note->content = $doc;
                $note->save();
            }
        }

        $synced->delete();
    }

    /**
     * An owner's synced blocks.
     *
     * @return Builder<Note>
     */
    public static function of(Owner $owner): Builder
    {
        return $owner->syncedBlocks()->getQuery();
    }

    /**
     * Whether blocks read from Markdown say what the synced block says now.
     *
     * @param  list<array<string, mixed>>  $blocks
     */
    private static function says(Note $synced, array $blocks, Owner $owner): bool
    {
        // As get-note writes it, read back: what Markdown doesn't carry is no difference
        $now = TiptapMarkdown::toMarkdown(PageLinks::named(self::shown($synced->content, $owner), $owner));
        $same = fn (string $markdown) => trim(TiptapMarkdown::toMarkdown(TiptapMarkdown::toDoc($markdown)));

        return $same($now) === $same(TiptapMarkdown::toMarkdown(['type' => 'doc', 'content' => $blocks]));
    }

    /**
     * Finds what a reference names, once each: the same owner's, or any that
     * the reader may see.
     *
     * @return callable(string): (array<string, mixed>|null)
     */
    private static function finder(Owner $owner, ?User $reader): callable
    {
        $found = [];

        return function (string $ref) use (&$found, $owner, $reader): ?array {
            if (! array_key_exists($ref, $found)) {
                $synced = self::of($owner)->where('ref_id', $ref)->first()
                    ?? ($reader === null ? null : Note::query()->where('synced', true)->where('ref_id', $ref)->first());

                $found[$ref] = $synced !== null && ($reader === null || $reader->can('view', $synced))
                    ? ($synced->content ?? ['type' => 'doc', 'content' => []])
                    : null;
            }

            return $found[$ref];
        };
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  callable(string): (array<string, mixed>|null)  $find
     * @param  bool  $keep  the reference holding its blocks, rather than its blocks in its place
     * @param  list<string>  $inside  the synced blocks this is in, so one that holds itself ends
     * @return array<string, mixed>
     */
    private static function expand(array $node, callable $find, bool $keep, array $inside): array
    {
        if (! isset($node['content']) || ! is_array($node['content'])) {
            return $node;
        }

        $content = [];

        foreach ($node['content'] as $child) {
            if (! is_array($child)) {
                continue;
            }

            if (($child['type'] ?? null) !== self::NODE) {
                $content[] = self::expand($child, $find, $keep, $inside);

                continue;
            }

            $ref = self::refOf($child);
            $there = $ref === '' || in_array($ref, $inside, true) ? null : $find($ref);
            $blocks = $there === null ? [] : (self::expand($there, $find, $keep, [...$inside, $ref])['content'] ?? []);

            if ($keep) {
                $content[] = $there === null ? $child : [...$child, 'content' => $blocks];
            } else {
                array_push($content, ...self::hiddenAs($child, $blocks));
            }
        }

        // What held only a reference to nothing still holds a line
        $node['content'] = $content !== [] || $node['content'] === [] ? $content : [['type' => 'paragraph']];

        return $node;
    }

    /**
     * A tree with each synced block in it changed to the nodes $change
     * answers with, wherever nodes are listed. `onlyWritten`: those read from
     * Markdown alone, which hold their words.
     *
     * @param  array<array-key, mixed>  $tree
     * @param  callable(array<string, mixed>): list<array<string, mixed>>  $change
     * @return array<array-key, mixed>
     */
    private static function each(array $tree, callable $change, bool $onlyWritten = true): array
    {
        $list = array_is_list($tree);
        $out = [];

        foreach ($tree as $key => $value) {
            if (is_array($value) && ($value['type'] ?? null) === self::NODE && (! $onlyWritten || array_key_exists('content', $value))) {
                array_push($out, ...$change($value));

                continue;
            }

            $value = is_array($value) ? self::each($value, $change, $onlyWritten) : $value;

            if ($list) {
                $out[] = $value;
            } else {
                $out[$key] = $value;
            }
        }

        return $out;
    }

    /**
     * The blocks put in a reference's place, left out of the PDF if it was.
     *
     * @param  array<string, mixed>  $reference
     * @param  list<array<string, mixed>>  $blocks
     * @return list<array<string, mixed>>
     */
    private static function hiddenAs(array $reference, array $blocks): array
    {
        return ($reference['attrs'][NoteBlocks::PDF_HIDDEN] ?? false) !== true
            ? $blocks
            : array_map(fn (array $block) => [...$block, 'attrs' => [...($block['attrs'] ?? []), NoteBlocks::PDF_HIDDEN => true]], $blocks);
    }

    /**
     * The same block opened twice in a note has the same ids twice: the later
     * ones are told apart, the same way each time it is opened -- what
     * pictures a note's diagrams asks for them by id from another request.
     *
     * @param  array<string, mixed>  $node
     * @param  array<string, int>  $seen
     * @return array<string, mixed>
     */
    private static function ownIds(array $node, array &$seen): array
    {
        $id = $node['attrs']['id'] ?? null;

        if (is_string($id)) {
            $seen[$id] = ($seen[$id] ?? 0) + 1;

            if ($seen[$id] > 1) {
                $node['attrs']['id'] = $id.'-'.$seen[$id];
            }
        }

        foreach ($node['content'] ?? [] as $at => $child) {
            if (is_array($child)) {
                $node['content'][$at] = self::ownIds($child, $seen);
            }
        }

        return $node;
    }

    /**
     * @param  array<string, mixed>  $node
     */
    private static function refOf(array $node): string
    {
        return (string) ($node['attrs']['ref'] ?? '');
    }

    private static function refused(string $why): ValidationException
    {
        return ValidationException::withMessages(['markdown' => $why]);
    }
}
