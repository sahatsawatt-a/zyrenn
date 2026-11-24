<?php

namespace App\Support\Note\Blocks;

use App\Support\Markdown\TiptapMarkdown;
use App\Support\Note\InsideBlocks;
use App\Support\Note\NoteBlockProblem;

/**
 * NoteBlocks: changes made by block id -- replaced, put before or after,
 * removed, moved -- and the paths through the note that find a block.
 */
trait EditsBlocks
{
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

                    // Inside one block: what it holds is worked out here, and
                    // goes out as that block replaced (InsideBlocks)
                case 'replace_text':
                case 'replace_row':
                case 'insert_row':
                case 'delete_row':
                case 'replace_cell':
                    $path = self::pathOf($doc, $block, $problem);
                    $old = self::nodeAt($doc, $path);
                    $new = $op === 'replace_text'
                        ? InsideBlocks::replaceText($old, (string) ($operation['find'] ?? ''), (string) ($operation['with'] ?? ''), $problem)
                        : InsideBlocks::table($old, $operation, $problem);
                    $new = self::idsBeside($doc, $path, $new);
                    self::splice($doc, $path, 1, [$new]);
                    $edits[] = ['do' => 'replace', 'id' => $block, 'nodes' => [$new]];
                    $changed[] = $block;
                    break;

                default:
                    throw $problem('there is no such change. Use replace, replace_text, insert_before, insert_after, append, prepend, delete, move, or for a table replace_row, insert_row, delete_row or replace_cell.');
            }
        }

        return ['doc' => $doc, 'edits' => $edits, 'changed' => array_values(array_unique($changed))];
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
     * A block changed in its place: what it held keeps its ids, and anything
     * new in it gets one no other block of the note has.
     *
     * @param  array<string, mixed>  $doc
     * @param  list<int>  $path
     * @param  array<string, mixed>  $block
     * @return array<string, mixed>
     */
    private static function idsBeside(array $doc, array $path, array $block): array
    {
        self::splice($doc, $path, 1, []);
        $seen = [];
        self::giveIds($doc, $seen);

        return self::giveIds($block, $seen);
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
