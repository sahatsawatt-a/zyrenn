<?php

namespace App\Support\Note;

use App\Support\Markdown\TiptapMarkdown;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * A note as blocks: each paragraph, heading, list, list item, table and so on
 * carries an id (attrs.id), so one can be read or changed on its own -- over
 * MCP, say -- rather than sending the whole note both ways for one sentence.
 * Which kinds carry one is shared with the editor and the collaboration
 * server, in resources/js/features/notes/lib/note-blocks.json.
 *
 * Ids, not positions: someone else writing above a block, live, doesn't
 * change which block an id names.
 */
final class NoteBlocks
{
    /** Kinds that only hold words, left out of kinds(). */
    private const WORDS = ['doc', 'paragraph', 'text', 'hardBreak', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote'];

    /** Kinds of list, and the kind of item each holds. */
    private const LISTS = ['bulletList' => 'listItem', 'orderedList' => 'listItem', 'taskList' => 'taskItem'];

    /** The block attribute that leaves a block out of the PDF (features/notes/nodes/PdfHidden.ts). */
    public const PDF_HIDDEN = 'pdfHidden';

    /**
     * @return array{attribute: string, idLength: int, types: list<string>}
     */
    private static function spec(): array
    {
        static $spec;

        return $spec ??= json_decode(
            (string) file_get_contents(resource_path('js/features/notes/lib/note-blocks.json')),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
    }

    /**
     * The kinds of block the built app now being served was built with
     * (public/build/note-blocks.json, written by the build): null when it
     * serves none -- the dev server -- or a build from before the list.
     *
     * @return list<string>|null
     */
    public static function served(): ?array
    {
        $path = public_path('build/note-blocks.json');

        if (! config('app.serve_built') || ! is_file($path)) {
            return null;
        }

        static $read = [];
        $key = $path.'@'.filemtime($path);

        return $read[$key] ??= array_values(array_map('strval', (array) (json_decode((string) file_get_contents($path), true)['types'] ?? [])));
    }

    /**
     * The kinds of block in what is to be written -- a note, or edits to
     * one -- that this app knows and the built app being served does not.
     * Its editor would drop them the next time the note is opened there:
     * that is how a lesson lost its videos (#65). None while no build is
     * served.
     *
     * @param  array<array-key, mixed>  $nodes
     * @return list<string>
     */
    public static function unserved(array $nodes): array
    {
        $served = self::served();

        if ($served === null) {
            return [];
        }

        $found = [];
        $walk = function (array $node) use (&$walk, &$found): void {
            if (is_string($node['type'] ?? null)) {
                $found[$node['type']] = true;
            }

            foreach ($node as $value) {
                if (is_array($value)) {
                    $walk($value);
                }
            }
        };
        $walk($nodes);

        return array_values(array_diff(array_intersect(array_keys($found), self::spec()['types']), $served));
    }

    /**
     * Refuses to write what the app being served would drop, saying why.
     *
     * @param  array<array-key, mixed>  $nodes
     *
     * @throws ValidationException
     */
    public static function refuseUnserved(array $nodes): void
    {
        $kinds = self::unserved($nodes);

        if ($kinds !== []) {
            throw ValidationException::withMessages(['content' => sprintf(
                'Not written: the note would hold %s, which the app being served was built without -- its editor would drop %s the next time the note is opened. Build the app (npx vp build), then write it again.',
                implode(', ', array_map(fn (string $kind) => "\"{$kind}\"", $kinds)),
                count($kinds) === 1 ? 'it' : 'them',
            )]);
        }
    }

    /**
     * The document with an id on every block that should carry one. A block
     * without one, or with one used before it (a paragraph split in two), gets
     * a new one; the rest keep theirs.
     *
     * @param  array<string, mixed>|null  $doc
     * @return array<string, mixed>|null
     */
    public static function withIds(?array $doc): ?array
    {
        if ($doc === null) {
            return null;
        }

        $seen = [];

        return self::giveIds($doc, $seen);
    }

    /**
     * How many of each kind of thing the note holds -- pictures, videos,
     * tables, diagrams, maths -- leaving out the kinds that only hold words
     * (paragraphs, headings, lists), which come and go as anyone types.
     *
     * @param  array<string, mixed>|null  $doc
     * @return array<string, int>
     */
    public static function kinds(?array $doc): array
    {
        $kinds = [];

        $count = function (array $node) use (&$count, &$kinds): void {
            $type = (string) ($node['type'] ?? '');
            $kind = $type === 'codeBlock' && ($node['attrs']['language'] ?? 'plaintext') !== 'plaintext'
                ? 'codeBlock:'.$node['attrs']['language']
                : $type;

            if (! in_array($type, self::WORDS, true)) {
                $kinds[$kind] = ($kinds[$kind] ?? 0) + 1;
            }

            foreach ($node['content'] ?? [] as $child) {
                if (is_array($child)) {
                    $count($child);
                }
            }
        };

        foreach ($doc['content'] ?? [] as $block) {
            if (is_array($block)) {
                $count($block);
            }
        }

        return $kinds;
    }

    /**
     * The note's top-level blocks, each as its id, kind and first words.
     *
     * @param  array<string, mixed>|null  $doc
     * @return list<array<string, mixed>>
     */
    public static function outline(?array $doc): array
    {
        return array_map(
            fn (array $block) => array_filter([
                'id' => self::idOf($block),
                'type' => self::kindOf($block),
                'text' => Str::limit(self::text($block), 80),
                'items' => isset(self::LISTS[$block['type'] ?? '']) ? count($block['content'] ?? []) : null,
                'hidden_in_pdf' => self::hiddenInPdf($block) ?: null,
            ], fn ($value) => $value !== null && $value !== ''),
            self::blocks($doc),
        );
    }

    /**
     * Blocks as Markdown, each under its id. A list also gives each of its
     * items, so one bullet can be changed on its own.
     *
     * @param  list<array<string, mixed>>  $blocks
     * @return list<array<string, mixed>>
     */
    public static function present(array $blocks): array
    {
        return array_map(function (array $block) {
            $shown = ['id' => self::idOf($block), 'type' => self::kindOf($block), 'markdown' => self::markdown($block)];

            if (self::hiddenInPdf($block)) {
                $shown['hidden_in_pdf'] = true;
            }

            if (isset(self::LISTS[$block['type'] ?? ''])) {
                $shown['items'] = array_map(
                    fn (array $item) => ['id' => self::idOf($item), 'markdown' => self::markdown($item)],
                    array_values(array_filter($block['content'] ?? [], 'is_array')),
                );
            }

            return $shown;
        }, $blocks);
    }

    /**
     * The blocks with these ids, at any depth, in the order asked for.
     *
     * @param  array<string, mixed>|null  $doc
     * @param  list<string>  $ids
     * @return list<array<string, mixed>>
     *
     * @throws NoteBlockProblem when one isn't in the note
     */
    public static function find(?array $doc, array $ids): array
    {
        return array_map(function (string $id) use ($doc) {
            $path = self::pathTo($doc ?? [], $id) ?? throw NoteBlockProblem::missing($id);

            return self::nodeAt($doc ?? [], $path);
        }, $ids);
    }

    /**
     * A section: the heading with this text (any case) and every block after
     * it up to the next heading as big or bigger.
     *
     * @param  array<string, mixed>|null  $doc
     * @return list<array<string, mixed>>
     *
     * @throws NoteBlockProblem when there is no such heading
     */
    public static function section(?array $doc, string $heading): array
    {
        $blocks = self::blocks($doc);
        $wanted = mb_strtolower(trim($heading));

        foreach ($blocks as $at => $block) {
            if (($block['type'] ?? '') !== 'heading' || mb_strtolower(trim(self::text($block))) !== $wanted) {
                continue;
            }

            $level = (int) ($block['attrs']['level'] ?? 1);
            $section = [$block];

            foreach (array_slice($blocks, $at + 1) as $next) {
                if (($next['type'] ?? '') === 'heading' && (int) ($next['attrs']['level'] ?? 1) <= $level) {
                    break;
                }

                $section[] = $next;
            }

            return $section;
        }

        throw new NoteBlockProblem("There is no heading \"{$heading}\" in this note. get-note without a section lists its blocks.");
    }

    /**
     * Makes changes, in order, by block id: replace, insert_before,
     * insert_after, append, prepend, delete and move. Markdown given for a list
     * item becomes list items.
     *
     * Answers with the document as it now is, the same changes put for the
     * collaboration server to make in a live copy (each naming blocks by id,
     * with the finished blocks), and the ids of the blocks made or changed.
     *
     * @param  array<string, mixed>|null  $doc
     * @param  list<array<string, mixed>>  $operations
     * @return array{doc: array<string, mixed>, edits: list<array<string, mixed>>, changed: list<string>}
     *
     * @throws NoteBlockProblem when a change can't be made; then none are
     */
    public static function apply(?array $doc, array $operations): array
    {
        $doc = self::withIds($doc ?? ['type' => 'doc', 'content' => []]) ?? [];
        $doc['content'] ??= [];
        $edits = [];
        $changed = [];

        foreach ($operations as $number => $operation) {
            $op = (string) ($operation['op'] ?? '');
            $block = $operation['block'] ?? null;
            $problem = fn (string $why) => new NoteBlockProblem('Change '.($number + 1)." ({$op}): {$why}");

            switch ($op) {
                case 'replace':
                    $path = self::pathOf($doc, $block, $problem);
                    $old = self::nodeAt($doc, $path);
                    $nodes = self::newBlocks($doc, (string) ($operation['markdown'] ?? ''), $old['type'] ?? null, keep: self::idOf($old));
                    // What was left out of the PDF stays out, rewritten or not
                    if (self::hiddenInPdf($old)) {
                        $nodes = array_map(fn (array $node) => [...$node, 'attrs' => [...($node['attrs'] ?? []), self::PDF_HIDDEN => true]], $nodes);
                    }
                    self::splice($doc, $path, 1, $nodes);
                    $edits[] = ['do' => 'replace', 'id' => $block, 'nodes' => $nodes];
                    array_push($changed, ...array_map(self::idOf(...), $nodes));
                    break;

                case 'insert_before':
                case 'insert_after':
                    $path = self::pathOf($doc, $block, $problem);
                    $nodes = self::newBlocks($doc, (string) ($operation['markdown'] ?? ''), self::nodeAt($doc, $path)['type'] ?? null);
                    $side = $op === 'insert_after' ? 'after' : 'before';
                    self::splice($doc, self::beside($path, $side), 0, $nodes);
                    $edits[] = ['do' => 'insert', $side => $block, 'nodes' => $nodes];
                    array_push($changed, ...array_map(self::idOf(...), $nodes));
                    break;

                case 'append':
                case 'prepend':
                    $nodes = self::newBlocks($doc, (string) ($operation['markdown'] ?? ''));
                    self::splice($doc, [$op === 'append' ? count($doc['content']) : 0], 0, $nodes);
                    $edits[] = ['do' => 'insert', 'at' => $op === 'append' ? 'end' : 'start', 'nodes' => $nodes];
                    array_push($changed, ...array_map(self::idOf(...), $nodes));
                    break;

                case 'delete':
                    $path = self::pathOf($doc, $block, $problem);
                    self::splice($doc, $path, 1, []);
                    $edits[] = ['do' => 'delete', 'id' => $block];
                    break;

                case 'move':
                    $path = self::pathOf($doc, $block, $problem);
                    $node = self::nodeAt($doc, $path);
                    $side = isset($operation['after']) ? 'after' : 'before';
                    $target = $operation[$side] ?? throw $problem('say where it goes: "after" or "before" another block.');

                    if ($target === $block) {
                        throw $problem('a block can\'t go beside itself.');
                    }

                    self::splice($doc, $path, 1, []);
                    $to = self::pathOf($doc, $target, $problem);

                    if (self::isItem($node) !== self::isItem(self::nodeAt($doc, $to))) {
                        throw $problem('a list item moves among list items, and a block among blocks.');
                    }

                    self::splice($doc, self::beside($to, $side), 0, [$node]);
                    $edits[] = ['do' => 'delete', 'id' => $block];
                    $edits[] = ['do' => 'insert', $side => $target, 'nodes' => [$node]];
                    $changed[] = $block;
                    break;

                default:
                    throw $problem('there is no such change. Use replace, insert_before, insert_after, append, prepend, delete or move.');
            }
        }

        return ['doc' => $doc, 'edits' => $edits, 'changed' => array_values(array_unique($changed))];
    }

    /**
     * A block as Markdown. A list item on its own is written as a one-item list.
     *
     * @param  array<string, mixed>  $block
     */
    public static function markdown(array $block): string
    {
        $alone = match ($block['type'] ?? '') {
            'listItem' => ['type' => 'bulletList', 'content' => [$block]],
            'taskItem' => ['type' => 'taskList', 'content' => [$block]],
            default => $block,
        };

        return rtrim(TiptapMarkdown::toMarkdown(['type' => 'doc', 'content' => [$alone]]), "\n");
    }

    /**
     * @param  array<string, mixed>|null  $doc
     * @return list<array<string, mixed>>
     */
    private static function blocks(?array $doc): array
    {
        return array_values(array_filter($doc['content'] ?? [], 'is_array'));
    }

    /**
     * Whether the block is left out when the note is printed.
     *
     * @param  array<string, mixed>  $node
     */
    private static function hiddenInPdf(array $node): bool
    {
        return ($node['attrs'][self::PDF_HIDDEN] ?? false) === true;
    }

    /**
     * @param  array<string, mixed>  $node
     */
    private static function idOf(array $node): ?string
    {
        $id = $node['attrs'][self::spec()['attribute']] ?? null;

        return is_string($id) ? $id : null;
    }

    /**
     * What kind of block it is, as a reader would name it.
     *
     * @param  array<string, mixed>  $block
     */
    private static function kindOf(array $block): string
    {
        $type = (string) ($block['type'] ?? 'paragraph');

        return match (true) {
            $type === 'heading' => 'heading '.($block['attrs']['level'] ?? 1),
            // A diagram, a board, trip, place or 3D model shown in the note,
            // or a link shown as a card, is a code block underneath
            $type === 'codeBlock' && in_array($block['attrs']['language'] ?? '', ['mermaid', 'circuit', 'plot', 'timing', 'board', 'trip', 'map', 'link', 'quiz', 'model'], true) => $block['attrs']['language'],
            $type === 'pageBreak' => 'page break',
            default => $type,
        };
    }

    /**
     * What a block says, as plain words.
     *
     * @param  array<string, mixed>  $node
     */
    private static function text(array $node): string
    {
        $type = $node['type'] ?? '';

        if ($type === 'text') {
            return (string) ($node['text'] ?? '');
        }

        if ($type === 'image') {
            return (string) ($node['attrs']['alt'] ?? '');
        }

        if ($type === 'video') {
            return (string) ($node['attrs']['title'] ?? '');
        }

        if ($type === YouTube::NODE) {
            return (string) ($node['attrs']['caption'] ?? '');
        }

        if (in_array($type, ['blockMath', 'inlineMath'], true)) {
            return (string) ($node['attrs']['latex'] ?? '');
        }

        if ($type === 'formula') {
            return '{{ '.($node['attrs']['expression'] ?? '').' }}';
        }

        if ($type === PageLinks::NODE) {
            return (string) (($node['attrs']['text'] ?? '') ?: ($node['attrs']['title'] ?? ''));
        }

        $parts = array_map(fn ($child) => is_array($child) ? self::text($child) : '', $node['content'] ?? []);

        return trim(preg_replace('/\s+/u', ' ', implode(' ', $parts)) ?? '');
    }

    /**
     * @param  array<string, mixed>  $node
     * @param  array<string, true>  $seen
     * @return array<string, mixed>
     */
    private static function giveIds(array $node, array &$seen): array
    {
        $spec = self::spec();

        if (in_array($node['type'] ?? null, $spec['types'], true)) {
            $id = $node['attrs'][$spec['attribute']] ?? null;

            if (! is_string($id) || $id === '' || isset($seen[$id])) {
                do {
                    $id = Str::lower(Str::random($spec['idLength']));
                } while (isset($seen[$id]));

                $node['attrs'][$spec['attribute']] = $id;
            }

            $seen[$id] = true;
        }

        foreach ($node['content'] ?? [] as $at => $child) {
            if (is_array($child)) {
                $node['content'][$at] = self::giveIds($child, $seen);
            }
        }

        return $node;
    }

    /**
     * New blocks from Markdown, with ids none of the note's use. In place of a
     * list item they are list items. The first can keep an id -- a replaced
     * block's, so what named it still does.
     *
     * @param  array<string, mixed>  $doc
     * @return list<array<string, mixed>>
     */
    private static function newBlocks(array $doc, string $markdown, ?string $like = null, ?string $keep = null): array
    {
        $blocks = self::blocks(TiptapMarkdown::toDoc($markdown));

        if (in_array($like, ['listItem', 'taskItem'], true)) {
            $blocks = self::asItems($blocks, $like);
        }

        if ($blocks === []) {
            return [];
        }

        $seen = [];
        self::giveIds($doc, $seen);

        if ($keep !== null) {
            unset($seen[$keep]);
            $blocks[0]['attrs'][self::spec()['attribute']] = $keep;
        }

        $made = self::giveIds(['type' => 'doc', 'content' => $blocks], $seen);

        return $made['content'];
    }

    /**
     * Blocks as items of a list: a list's own items, each of the kind asked
     * for; anything else becomes an item holding it.
     *
     * @param  list<array<string, mixed>>  $blocks
     * @return list<array<string, mixed>>
     */
    private static function asItems(array $blocks, string $kind): array
    {
        $items = [];

        foreach ($blocks as $block) {
            $inside = isset(self::LISTS[$block['type'] ?? '']) ? ($block['content'] ?? []) : [['content' => [$block]]];

            foreach ($inside as $item) {
                $items[] = array_filter([
                    'type' => $kind,
                    'attrs' => $kind === 'taskItem' ? ['checked' => (bool) ($item['attrs']['checked'] ?? false)] : null,
                    'content' => $item['content'] ?? [],
                ], fn ($value) => $value !== null);
            }
        }

        return $items;
    }

    /**
     * @param  array<string, mixed>  $node
     */
    private static function isItem(array $node): bool
    {
        return in_array($node['type'] ?? '', ['listItem', 'taskItem'], true);
    }

    /**
     * Where the block with this id is: its index at each depth.
     *
     * @param  array<string, mixed>  $node
     * @return list<int>|null
     */
    private static function pathTo(array $node, string $id): ?array
    {
        foreach ($node['content'] ?? [] as $at => $child) {
            if (! is_array($child)) {
                continue;
            }

            if (self::idOf($child) === $id) {
                return [$at];
            }

            $below = self::pathTo($child, $id);

            if ($below !== null) {
                return [$at, ...$below];
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $doc
     * @param  callable(string): NoteBlockProblem  $problem
     * @return list<int>
     */
    private static function pathOf(array $doc, mixed $id, callable $problem): array
    {
        if (! is_string($id) || $id === '') {
            throw $problem('name the block by its id ("block").');
        }

        return self::pathTo($doc, $id) ?? throw $problem("there is no block \"{$id}\". get-note lists the note's blocks and their ids.");
    }

    /**
     * @param  array<string, mixed>  $doc
     * @param  list<int>  $path
     * @return array<string, mixed>
     */
    private static function nodeAt(array $doc, array $path): array
    {
        $node = $doc;

        foreach ($path as $at) {
            $node = $node['content'][$at];
        }

        return $node;
    }

    /**
     * The place just before or after the node at a path.
     *
     * @param  list<int>  $path
     * @return list<int>
     */
    private static function beside(array $path, string $side): array
    {
        $last = array_pop($path);

        return [...$path, $side === 'after' ? $last + 1 : $last];
    }

    /**
     * Takes out $remove nodes where the path points, and puts $nodes there.
     *
     * @param  array<string, mixed>  $doc
     * @param  list<int>  $path
     * @param  list<array<string, mixed>>  $nodes
     */
    private static function splice(array &$doc, array $path, int $remove, array $nodes): void
    {
        $at = array_pop($path);
        $parent = &$doc;

        foreach ($path as $step) {
            $parent = &$parent['content'][$step];
        }

        $content = array_values($parent['content'] ?? []);
        array_splice($content, $at, $remove, $nodes);
        $parent['content'] = $content;
    }
}
