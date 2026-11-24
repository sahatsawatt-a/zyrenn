<?php

namespace App\Support\Note\Blocks;

use Closure;

/**
 * NoteBlocks: two versions of a note compared -- whether they say the same,
 * what the editor's filling-in aside, and what changed block by block.
 */
trait ComparesVersions
{
    /**
     * Whether two versions of a note say the same. The editor, opening one
     * written elsewhere, fills in what its blocks left to their defaults and
     * ends it with an empty paragraph to type in; kept, that would be an edit
     * nobody made -- a new version, and the reader named as who changed it.
     *
     * @param  array<string, mixed>|null  $a
     * @param  array<string, mixed>|null  $b
     */
    public static function same(?array $a, ?array $b): bool
    {
        return self::asSaid($a) === self::asSaid($b);
    }

    /**
     * What changed from one version of a note to another, block by block, by
     * the ids blocks keep through edits: those changed (with what they say
     * now), added (with the block they come after, null for first), removed
     * and moved. A list that changed gives just the items that did.
     *
     * @param  array<string, mixed>|null  $from
     * @param  array<string, mixed>|null  $to
     * @return array{changed?: list<array<string, mixed>>, added?: list<array<string, mixed>>, removed?: list<string>, moved?: list<array<string, mixed>>}
     */
    public static function changes(?array $from, ?array $to): array
    {
        return self::changesIn(self::blocks($from), self::blocks($to), list: false);
    }

    /**
     * How many blocks changes() names, a list's changed items counting once.
     *
     * @param  array<string, mixed>  $changes
     */
    public static function changeCount(array $changes): int
    {
        return array_sum(array_map(fn (string $kind) => count($changes[$kind] ?? []), ['changed', 'added', 'removed', 'moved']));
    }

    /**
     * changes() between two runs of blocks: the note's, or a list's items.
     *
     * @param  list<array<string, mixed>>  $from
     * @param  list<array<string, mixed>>  $to
     * @return array<string, list<mixed>>
     */
    private static function changesIn(array $from, array $to, bool $list): array
    {
        // Keyed by id; one without (made before ids were given) by where it sits
        $key = fn (array $block, int $at) => self::idOf($block) ?? "#{$at}";
        $was = [];

        foreach ($from as $at => $block) {
            $was[$key($block, $at)] = $block;
        }

        $now = [];

        foreach ($to as $at => $block) {
            $now[$key($block, $at)] = $block;
        }

        $shown = fn (string $id, array $block) => $list
            ? ['id' => $id, 'markdown' => self::markdown($block)]
            : ['id' => $id, 'type' => self::kindOf($block), 'markdown' => self::markdown($block)];
        $changes = ['changed' => [], 'added' => [], 'removed' => [], 'moved' => []];
        $ids = array_map('strval', array_keys($now));

        foreach ($ids as $at => $id) {
            $after = $ids[$at - 1] ?? null;

            if (! isset($was[$id])) {
                $changes['added'][] = [...$shown($id, $now[$id]), 'after' => $after];
            } elseif (! self::same($was[$id], $now[$id])) {
                $changes['changed'][] = self::changedBlock($id, $was[$id], $now[$id], $shown);
            }
        }

        $changes['removed'] = array_map('strval', array_keys(array_diff_key($was, $now)));

        // Moved: the blocks kept whose order no longer follows the rest's --
        // all but the longest run of them still in their old order
        $kept = array_values(array_filter($ids, fn ($id) => isset($was[$id])));
        $before = array_flip(array_map('strval', array_keys($was)));
        $stayed = array_flip(self::longestInOrder($kept, fn ($id) => $before[$id]));

        foreach ($kept as $id) {
            if (! isset($stayed[$id])) {
                $at = array_search($id, $ids, true);
                $changes['moved'][] = ['id' => $id, 'after' => $ids[$at - 1] ?? null];
            }
        }

        return array_filter($changes);
    }

    /**
     * A block that changed: a list whose own settings are the same gives the
     * items that changed in it; anything else, all of it as it is now.
     *
     * @param  array<string, mixed>  $was
     * @param  array<string, mixed>  $now
     * @return array<string, mixed>
     */
    private static function changedBlock(string $id, array $was, array $now, Closure $shown): array
    {
        $list = isset(self::LISTS[$now['type'] ?? '']) && ($was['type'] ?? '') === $now['type']
            && self::same(array_diff_key($was, ['content' => 1]), array_diff_key($now, ['content' => 1]));

        if (! $list) {
            return $shown($id, $now);
        }

        $items = fn (array $block) => array_values(array_filter($block['content'] ?? [], 'is_array'));

        return ['id' => $id, 'type' => self::kindOf($now), 'items' => self::changesIn($items($was), $items($now), list: true)];
    }

    /**
     * The longest run of these, in their order, whose places (by $place) only
     * go up: Patience sorting, keeping each pile's predecessor.
     *
     * @param  list<string>  $ids
     * @param  callable(string): int  $place
     * @return list<string>
     */
    private static function longestInOrder(array $ids, callable $place): array
    {
        $tops = [];
        $previous = [];

        foreach ($ids as $at => $id) {
            $value = $place($id);
            $low = 0;
            $high = count($tops);

            while ($low < $high) {
                $middle = intdiv($low + $high, 2);
                if ($place($ids[$tops[$middle]]) < $value) {
                    $low = $middle + 1;
                } else {
                    $high = $middle;
                }
            }

            $previous[$at] = $low > 0 ? $tops[$low - 1] : null;
            $tops[$low] = $at;
        }

        $run = [];

        for ($at = $tops === [] ? null : end($tops); $at !== null; $at = $previous[$at]) {
            array_unshift($run, $ids[$at]);
        }

        return $run;
    }

    /**
     * A node without what the editor would fill in, its keys in one order.
     *
     * @param  array<mixed>|null  $node
     * @return array<mixed>|null
     */
    private static function asSaid(?array $node): ?array
    {
        if ($node === null) {
            return null;
        }

        if (array_is_list($node)) {
            return array_map(fn ($child) => is_array($child) ? self::asSaid($child) : $child, $node);
        }

        $type = (string) ($node['type'] ?? '');

        if (is_array($node['attrs'] ?? null)) {
            foreach ([...self::FILLED_IN['*'], ...(self::FILLED_IN[$type] ?? [])] as $name => $value) {
                if (array_key_exists($name, $node['attrs']) && $node['attrs'][$name] === $value) {
                    unset($node['attrs'][$name]);
                }
            }
        }

        // The empty paragraph the editor ends a note with
        if ($type === 'doc' && is_array($node['content'] ?? null)) {
            while (($last = end($node['content'])) !== false && ($last['type'] ?? '') === 'paragraph' && empty($last['content'])) {
                array_pop($node['content']);
            }
        }

        foreach (['attrs', 'marks', 'content'] as $key) {
            if (($node[$key] ?? null) === []) {
                unset($node[$key]);
            }
        }

        $node = array_map(fn ($value) => is_array($value) ? self::asSaid($value) : $value, $node);
        ksort($node);

        return $node;
    }
}
