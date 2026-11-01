<?php

namespace App\Support\Board\Items;

use App\Support\Board\Animations;
use App\Support\Board\BoardItemProblem;
use App\Support\Board\BoardLayout;
use App\Support\Board\BoardParts;
use App\Support\Board\BoardPins;
use App\Support\Board\BoardRows;
use App\Support\Board\BoardTables;
use App\Support\Board\LabelFit;
use App\Support\Board\Shapes;
use App\Support\Board\Styles;
use App\Support\Board\Symbols;

/**
 * BoardItems: a client's list made into canvas items -- each item filled in
 * from what its spec says, a step at a time, then the whole board laid out,
 * its connectors pinned and what its items name found.
 */
trait FillsItems
{
    /**
     * The canvas items for a client's list.
     *
     * An item whose id is already on the board, as the same kind of thing,
     * keeps every field the client does not mention -- its ink, its colours,
     * the picture it holds -- so a client can read a board, change one label
     * and send the list back without flattening the rest of it. Items left out
     * of the list are gone. An item sent without an id is new: the id it is
     * given is one nothing on the board, or in the list, already has.
     *
     * @param  list<array<string, mixed>>  $specs
     * @param  list<mixed>  $current  the board's items as they came out of the database
     * @param  BoardTables|null  $tables  the tables a prototype may use, to check what its items name; none, unchecked
     * @return list<array<string, mixed>>
     */
    public static function fromSpec(array $specs, array $current = [], ?BoardTables $tables = null): array
    {
        $existing = [];

        foreach ($current as $item) {
            if (is_array($item) && is_string($item['id'] ?? null)) {
                $existing[$item['id']] = $item;
            }
        }

        $specs = self::withIds($specs, array_keys($existing));
        $items = [];
        $index = 0;
        // Items given actions just now, by id: what those name must be there
        $acted = [];

        foreach ($specs as $spec) {
            $kind = is_string($spec['kind'] ?? null) ? $spec['kind'] : 'sticky';
            $id = $spec['id'];

            // Another kind under an old id is a new thing, not the old one changed
            $item = ($existing[$id]['kind'] ?? null) === $kind
                ? [...self::blank($kind, $index), ...$existing[$id]]
                : self::blank($kind, $index);

            $item['id'] = $id;
            $item['kind'] = $kind;
            $item = self::said($item, $spec, $kind);
            $item = self::partsSized($item, $spec, $kind, isset($existing[$id]));
            $item = self::marked($item, $spec, $kind);

            // In a prototype: what it does in Play (BoardActions) -- the tap,
            // the other triggers, a screen's own after so many seconds -- and
            // how it takes part: kept in place, hidden at first, typed into,
            // one of a choice. Screens and items its actions name are found
            // once every item is known; null takes any of them off
            $acting = self::interactions($spec, $kind, $id, $existing[$id] ?? []);
            $item = array_diff_key([...$item, ...$acting['set']], array_flip($acting['unset']));

            if ($acting['new']) {
                $acted[$id] = true;
            }

            [$item, $inked] = self::inked($item, $spec, $kind);
            $item = self::fitted($item, $spec, $kind);

            // Coordinates are missing far more often than not: a client says
            // what goes on the board and leaves the arranging to us
            $item['placed'] = $inked || (array_key_exists('x', $spec) && array_key_exists('y', $spec));

            $items[] = $item;
            $index++;
        }

        $items = self::pinned(BoardLayout::place($items, self::edges($specs)), $specs, $existing);
        $items = self::actionsResolved($items, $acted);

        if ($tables !== null) {
            $items = self::tablesResolved($items, $acted, $tables);
        }

        // A slide's animations only of items still on the board
        $ids = array_fill_keys(array_column($items, 'id'), true);
        $frames = array_fill_keys(array_column(array_filter($items, fn (array $item) => $item['kind'] === 'frame'), 'id'), true);

        // A slide just given must be a frame's
        $slidesGiven = [];

        foreach ($specs as $spec) {
            if (is_string($spec['slide'] ?? null) && $spec['slide'] !== '' && ($spec['kind'] ?? null) !== 'frame') {
                $slidesGiven[$spec['id']] = $spec['slide'];
            }
        }

        foreach ($slidesGiven as $id => $frame) {
            if (! isset($frames[$frame])) {
                throw new BoardItemProblem("\"slide\" of \"{$id}\" names \"{$frame}\", which is not a frame on this board. get-board lists its frames.");
            }
        }

        // Nothing left painted under the frame it sits on, as the canvas keeps it
        return BoardParts::keepOnFrames(array_map(function (array $item) use ($ids, $frames) {
            unset($item['placed']);

            // A note whose slide has gone belongs to no slide
            if (is_string($item['slide'] ?? null) && ! isset($frames[$item['slide']])) {
                unset($item['slide']);
            }

            if (is_array($item['build'] ?? null)) {
                $item['build'] = Animations::clean($item['build'], $ids);
            }

            return $item;
        }, $items));
    }

    /**
     * What a spec says of an item outright: a style, its box and words, its
     * colours, how it is drawn by hand and painted beyond its colours, and a
     * slide's animations.
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, mixed>  $spec
     * @return array<string, mixed>
     */
    private static function said(array $item, array $spec, string $kind): array
    {
        // A ready-made style first, so that a colour said as well wins
        $styled = is_string($spec['style'] ?? null) ? Styles::parse($spec['style']) : null;

        if ($styled !== null) {
            $item = [...$item, ...Styles::styled($kind, ...$styled)];
        }

        foreach (['x', 'y', 'width', 'height', 'rotation', 'fontSize', 'padding', 'lineWidth', 'headSize'] as $number) {
            if (is_numeric($spec[$number] ?? null)) {
                $item[$number] = (float) $spec[$number];
            }
        }

        foreach (['text', 'fill', 'stroke', 'src', 'fit', 'fontFamily', 'align', 'verticalAlign', 'routing', 'lineStyle', 'startHead', 'endHead'] as $string) {
            if (is_string($spec[$string] ?? null)) {
                $item[$string] = $spec[$string];
            }
        }

        // A lane's title along its top, or down its side; or another of
        // the ways a kind is drawn -- a database as a card with an icon
        if (in_array($spec['variant'] ?? null, ['top', 'left', ...Shapes::designs($kind)], true)) {
            $item['variant'] = $spec['variant'];
        }

        if (is_string($spec['color'] ?? null)) {
            $item['color'] = $spec['color'];
        }

        if (is_bool($spec['shadow'] ?? null)) {
            $item['shadow'] = $spec['shadow'];
        }

        // Drawn as by hand: how rough (true is a little), and what fills it
        if (self::sketchable($kind)) {
            $sketch = ($spec['sketch'] ?? null) === true ? 1 : ($spec['sketch'] ?? null);

            if (($spec['sketch'] ?? null) === false) {
                $sketch = 0;
            }

            if (is_numeric($sketch)) {
                $item['sketch'] = (int) max(0, min(2, round((float) $sketch)));
            }

            if (in_array($spec['hatch'] ?? null, self::HATCHES, true)) {
                $item['hatch'] = $spec['hatch'];
            }
        }

        // How it is painted beyond its colours, a frame's notes and part
        // of the deck, and a video's still: each kept only when said
        foreach (self::LOOKS as $look) {
            if (is_numeric($spec[$look] ?? null)) {
                $item[$look] = (float) $spec[$look];
            }
        }

        foreach (self::WORDS as $words) {
            if (is_string($spec[$words] ?? null)) {
                $item[$words] = $spec[$words];
            }
        }

        foreach (self::STOPS as $stops) {
            if (is_array($spec[$stops] ?? null)) {
                $item[$stops] = array_values(array_map(
                    fn (array $stop) => ['at' => min(1.0, max(0.0, (float) ($stop['at'] ?? 0))), 'color' => (string) ($stop['color'] ?? '#000000')],
                    array_filter($spec[$stops], 'is_array'),
                ));
            }
        }

        foreach (['hug', 'caps'] as $flag) {
            if (is_bool($spec[$flag] ?? null)) {
                $item[$flag] = $spec[$flag];
            }
        }

        // A slide's animations and how the show moves to it (Animations);
        // an empty list takes them off
        if ($kind === 'frame' && is_array($spec['build'] ?? null)) {
            $item['build'] = Animations::clean($spec['build']);
        }

        if ($kind === 'frame' && in_array($spec['transition'] ?? null, Animations::transitions(), true)) {
            $item['transition'] = $spec['transition'];
        }

        return $item;
    }

    /**
     * A table's or a class's rows, and a circuit part, each with the size
     * they need.
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, mixed>  $spec
     * @param  bool  $known  whether the item was on the board already
     * @return array<string, mixed>
     */
    private static function partsSized(array $item, array $spec, string $kind, bool $known): array
    {
        // A table's columns, a class's fields and methods: kept as rows,
        // and the shape made as tall as they need unless told a height
        $rows = BoardRows::kindOf($kind);

        if ($rows !== null) {
            $given = is_array($spec['rows'] ?? null);

            if ($given) {
                $item['rows'] = BoardRows::fromSpec($spec['rows'], $rows, is_array($item['rows'] ?? null) ? $item['rows'] : []);
            }

            if (! is_numeric($spec['height'] ?? null) && ($given || ! $known || array_key_exists('text', $spec) || array_key_exists('fontSize', $spec))) {
                $item['height'] = BoardRows::height($item);
            }
        }

        // A part is the size the library draws it, unless told otherwise:
        // when it is new, and when it becomes another part
        if ($kind === self::SYMBOL) {
            $was = $item['symbol'] ?? '';
            $symbol = Symbols::find(is_string($spec['symbol'] ?? null) ? $spec['symbol'] : $was) ?? Symbols::find('resistor');
            $item['symbol'] = $symbol['id'];

            foreach (['width', 'height'] as $side) {
                if (! is_numeric($spec[$side] ?? null) && ($was !== $symbol['id'] || ! $known)) {
                    $item[$side] = (float) $symbol[$side];
                }
            }
        }

        return $item;
    }

    /**
     * How an item is marked: hidden, locked and the like; the slide it
     * belongs to; and a circuit part broken on the bench.
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, mixed>  $spec
     * @return array<string, mixed>
     */
    private static function marked(array $item, array $spec, string $kind): array
    {
        foreach (['hidden', 'locked', 'rich', 'pdfHidden', 'on', 'bare'] as $flag) {
            if (is_bool($spec[$flag] ?? null)) {
                $item[$flag] = $spec[$flag];
            }
        }

        // The slide it belongs to, by the frame's id -- a note beside it
        // that moves with it (BoardSlides); null or "" takes it off
        if (array_key_exists('slide', $spec)) {
            if (is_string($spec['slide']) && $spec['slide'] !== '' && $kind !== 'frame') {
                $item['slide'] = $spec['slide'];
            } else {
                unset($item['slide']);
            }
        }

        // A circuit part broken on the bench: "part", or an Arduino's dead
        // pins; null or [] puts a new one in its place
        if (array_key_exists('broken', $spec)) {
            $broken = array_values(array_filter((array) ($spec['broken'] ?? []), fn (mixed $what) => is_string($what) && $what !== ''));

            if ($broken !== [] && $kind === self::SYMBOL) {
                $item['broken'] = $broken;
            } else {
                unset($item['broken']);
            }
        }

        return $item;
    }

    /**
     * An item as tall as its words need, where it grows to them on the
     * canvas: a text item, one that hugs its words, a sticky's paper.
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, mixed>  $spec
     * @return array<string, mixed>
     */
    private static function fitted(array $item, array $spec, string $kind): array
    {
        // A text item is only its words: unless told how tall it is, it is as
        // tall as they need, the way it grows on the canvas
        if ($kind === 'text' && ! is_numeric($spec['height'] ?? null)) {
            $item['height'] = max((float) $item['height'], ceil(LabelFit::needed($item)));
        }

        // One that hugs its words is as tall as they are and its padding,
        // whatever height it was given -- as on the canvas (labels.ts)
        $hugged = self::hugged($item);

        if ($hugged !== null) {
            $item['height'] = $hugged;
        } elseif ($kind === 'sticky' && trim((string) ($item['text'] ?? '')) !== '') {
            // A sticky's paper grows to hold what is written on it, as on
            // the canvas (labels.ts fittedHeight): no words left out on
            // the board
            $item['height'] = max((float) $item['height'], ceil(LabelFit::needed($item) + 2 * LabelFit::box($item)['y']));
        }

        return $item;
    }

    /**
     * The height an item that hugs its words should have -- the words and the
     * padding above and below them -- or null for one that doesn't hug.
     *
     * @param  array<string, mixed>  $item
     */
    public static function hugged(array $item): ?float
    {
        if (($item['hug'] ?? false) !== true || ! in_array($item['kind'] ?? '', self::HUGGING, true) || trim((string) ($item['text'] ?? '')) === '') {
            return null;
        }

        return ceil(LabelFit::needed($item) + 2 * (float) ($item['padding'] ?? 12));
    }

    /**
     * The items each connector in the list joins, for laying them out close.
     *
     * @param  list<array<string, mixed>>  $specs
     * @return list<array{0: string, 1: string}>
     */
    private static function edges(array $specs): array
    {
        $edges = [];

        foreach ($specs as $spec) {
            if (($spec['kind'] ?? null) !== self::CONNECTOR) {
                continue;
            }

            $from = BoardPins::referencedItem($spec['from'] ?? null);
            $to = BoardPins::referencedItem($spec['to'] ?? null);

            if ($from !== null && $to !== null) {
                $edges[] = [$from, $to];
            }
        }

        return $edges;
    }

    /**
     * Each connector pinned to the edges of what it joins, now that every
     * item is in its place.
     *
     * @param  list<array<string, mixed>>  $items  laid out
     * @param  list<array<string, mixed>>  $specs  as sent, each with an id
     * @param  array<string, mixed>  $existing  the board's items before, by id
     * @return list<array<string, mixed>>
     */
    private static function pinned(array $items, array $specs, array $existing): array
    {
        $boxes = array_column($items, null, 'id');

        foreach ($items as $position => $item) {
            if ($item['kind'] === self::CONNECTOR) {
                $pinned = BoardPins::pin($item, $specs[$position], $boxes);

                // A line onto a pin is a wire, and a wire has no head: a new
                // one gets none unless it was asked for
                if (! isset($existing[$item['id']]) && ! isset($specs[$position]['endHead'])
                    && (isset($pinned['from']['pin']) || isset($pinned['to']['pin']))) {
                    $pinned['endHead'] = 'none';
                }

                $items[$position] = $pinned;
            }
        }

        return $items;
    }
}
