<?php

namespace App\Support\Board\Items;

use App\Support\Board\BoardItemProblem;
use App\Support\Board\BoardParts;
use App\Support\Board\BoardRows;
use App\Support\Board\BoardTables;

/**
 * BoardItems: a board changed by item -- items added, changed by id and
 * deleted, the ids new ones are given, what a deletion takes with it, and
 * the frames put in a new order.
 */
trait ChangesItems
{
    /**
     * Changes by item: new items added on top, some changed by id -- only the
     * fields given -- and others deleted. They go the way a whole list does
     * (fromSpec), so whatever a change leaves out keeps what the canvas has,
     * and connectors pin to anything on the board, old or new.
     *
     * Answers with every item as it now is, those that differ from before
     * (all a live copy needs sent), and the ids added, changed and deleted.
     *
     * @param  list<array<string, mixed>>  $current  the board's items as stored
     * @param  list<array<string, mixed>>  $add
     * @param  list<array<string, mixed>>  $update  each with the item's "id"
     * @param  list<string>  $delete
     * @return array{items: list<array<string, mixed>>, set: list<array<string, mixed>>, added: list<string>, changed: list<string>, deleted: list<string>}
     *
     * @throws BoardItemProblem when a change can't be made; then none are
     */
    public static function change(array $current, array $add = [], array $update = [], array $delete = [], ?BoardTables $tables = null): array
    {
        $specs = [];

        foreach (self::toSpec(['items' => $current]) as $spec) {
            $specs[$spec['id']] = $spec;
        }

        $missing = fn (string $id) => new BoardItemProblem("There is no item \"{$id}\" on this board. get-board lists its items.");

        foreach ($delete as $id) {
            if (! isset($specs[$id])) {
                throw $missing($id);
            }

            unset($specs[$id]);
        }

        // A note whose slide is taken off belongs to no slide
        foreach ($specs as $id => $spec) {
            if (in_array($spec['slide'] ?? null, $delete, true)) {
                unset($specs[$id]['slide']);
            }
        }

        foreach ($update as $spec) {
            $id = (string) ($spec['id'] ?? '');

            if (! isset($specs[$id])) {
                throw $missing($id);
            }

            $specs[$id] = self::updated($specs[$id], $spec);
        }

        $added = [];
        // Past the ids taken off too, so a made-up one is never one going
        $next = self::nextNumber([...array_keys($specs), ...$delete]);

        foreach ($add as $spec) {
            $id = is_string($spec['id'] ?? null) && $spec['id'] !== '' ? $spec['id'] : 'i'.$next++;

            if (in_array($id, $delete, true)) {
                throw new BoardItemProblem("\"{$id}\" is both taken off and added. To change it, send it in update_items; to put something new in its place, give that a new id or leave \"id\" out.");
            }

            if (isset($specs[$id])) {
                throw new BoardItemProblem("An item \"{$id}\" is on the board already; leave \"id\" out and one is made up, or change it with update_items.");
            }

            $specs[$id] = [...$spec, 'id' => $id];
            $added[] = $id;
        }

        $specs = array_values($specs);
        $problems = self::badReferences($specs);

        if ($problems !== []) {
            throw new BoardItemProblem('A connector points at something it cannot pin to. '.implode(' ', $problems));
        }

        $unnamed = self::symbolProblem($specs);

        if ($unnamed !== null) {
            throw new BoardItemProblem($unnamed);
        }

        $items = self::fromSpec($specs, $current, $tables);
        $before = [];

        foreach ($current as $item) {
            $before[(string) ($item['id'] ?? '')] = $item;
        }

        return [
            'items' => $items,
            'set' => array_values(array_filter($items, fn (array $item) => ($before[$item['id']] ?? null) != $item)),
            'added' => $added,
            'changed' => array_map(fn (array $spec) => (string) $spec['id'], $update),
            'deleted' => $delete,
        ];
    }

    /**
     * An item's spec with a change put on it: the fields sent, and those
     * left out that the change would make wrong taken off, to be worked out
     * again.
     *
     * @param  array<string, mixed>  $was
     * @param  array<string, mixed>  $spec
     * @return array<string, mixed>
     */
    private static function updated(array $was, array $spec): array
    {
        $merged = [...$was, ...$spec];

        // A style put on takes the place of the colours it had, but not
        // of any sent with it
        if (is_string($spec['style'] ?? null)) {
            foreach (['fill', 'stroke', 'color', 'lineWidth'] as $field) {
                if (! array_key_exists($field, $spec)) {
                    unset($merged[$field]);
                }
            }
        }

        // New words in a text item: let it grow to them, unless a height is given
        if (($merged['kind'] ?? null) === 'text' && array_key_exists('text', $spec) && ! array_key_exists('height', $spec)) {
            unset($merged['height']);
        }

        // New points for a path, or a pencil stroke, are where they say, the
        // size they say: its old place and size are kept only when sent with them
        if ((($merged['kind'] ?? null) === self::PATH && array_key_exists('d', $spec))
            || (($merged['kind'] ?? null) === 'draw' && array_key_exists('points', $spec))) {
            foreach (['x', 'y', 'width', 'height'] as $field) {
                if (! array_key_exists($field, $spec)) {
                    unset($merged[$field]);
                }
            }
        }

        // New rows in a table or a class, or a longer name: as tall as they now need
        if (BoardRows::kindOf((string) ($merged['kind'] ?? '')) !== null
            && array_intersect(['rows', 'text', 'fontSize'], array_keys($spec)) !== []
            && ! array_key_exists('height', $spec)) {
            unset($merged['height']);
        }

        return $merged;
    }

    /**
     * The client's items, each with an id: its own, or one made up that
     * nothing in the list -- and nothing in $taken, the ids already on the
     * board -- has. A made-up id never lands on an old item and picks up
     * what it had.
     *
     * @param  list<array<string, mixed>>  $specs
     * @param  list<string>  $taken
     * @return list<array<string, mixed>> each with a string "id"
     */
    public static function withIds(array $specs, array $taken = []): array
    {
        $given = fn (array $spec) => is_string($spec['id'] ?? null) && $spec['id'] !== '' ? $spec['id'] : null;
        $next = self::nextNumber([...$taken, ...array_filter(array_map($given, $specs))]);

        foreach ($specs as $position => $spec) {
            $specs[$position]['id'] = $given($spec) ?? 'i'.$next++;
        }

        return $specs;
    }

    /**
     * The number after the highest "i<n>" id in use, so a made-up id is new.
     *
     * @param  list<string>  $ids
     */
    private static function nextNumber(array $ids): int
    {
        $highest = 0;

        foreach ($ids as $id) {
            if (preg_match('/^i(\d+)$/', $id, $number)) {
                $highest = max($highest, (int) $number[1]);
            }
        }

        return $highest + 1;
    }

    /**
     * What deleting these items takes with it: the items, and every
     * connector with an end on one of them -- it would be left pointing at
     * nothing.
     *
     * @param  list<array<string, mixed>>  $items  canvas items
     * @param  list<string>  $ids
     * @return list<string>
     */
    public static function withConnectors(array $items, array $ids): array
    {
        $gone = array_flip($ids);

        foreach ($items as $item) {
            if (($item['kind'] ?? '') === self::CONNECTOR
                && (isset($gone[(string) ($item['from']['item'] ?? '')]) || isset($gone[(string) ($item['to']['item'] ?? '')]))) {
                $gone[(string) $item['id']] = true;
            }
        }

        return array_keys($gone);
    }

    /**
     * The board with its frames -- the slides, presented in the order they
     * are drawn -- in a new order. Each frame takes the place in the drawing
     * order that one of them had; whatever is on a frame that lands above it
     * comes up with it, so no slide is drawn over its own contents.
     *
     * @param  list<array<string, mixed>>  $items  canvas items
     * @param  list<string>  $order  every frame's id, once each
     * @return list<array<string, mixed>>
     *
     * @throws BoardItemProblem when the order doesn't name every frame once
     */
    public static function orderFrames(array $items, array $order): array
    {
        $frames = [];

        foreach ($items as $position => $item) {
            if (($item['kind'] ?? '') === 'frame') {
                $frames[$position] = $item;
            }
        }

        $ids = array_map(fn (array $frame) => (string) $frame['id'], $frames);
        $missing = array_diff($ids, $order);
        $unknown = array_diff($order, $ids);

        if ($missing !== [] || $unknown !== [] || count($order) !== count(array_unique($order))) {
            throw new BoardItemProblem('frame_order needs every frame\'s id, once each. The frames are: "'.implode('", "', $ids).'".');
        }

        $byId = array_column($frames, null, 'id');

        foreach (array_keys($frames) as $slot => $position) {
            $items[$position] = $byId[$order[$slot]];
        }

        // A frame moved into a later slot would be drawn over what is on it
        return BoardParts::keepOnFrames($items);
    }
}
