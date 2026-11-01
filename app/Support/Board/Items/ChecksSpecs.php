<?php

namespace App\Support\Board\Items;

use App\Support\Board\BoardPins;
use App\Support\Board\BoardRows;
use App\Support\Board\LabelFit;
use App\Support\Board\Symbols;

/**
 * BoardItems: what is wrong with a client's list or a board, said so it can
 * be put right -- ids used twice, connectors pinned to what they cannot be,
 * symbols that do not say which part they are, and labels with more words
 * than room.
 */
trait ChecksSpecs
{
    /**
     * The items whose label has more words than room, and how tall each would
     * have to be to hold them. The canvas draws such a label running out past
     * the item's edge.
     *
     * @param  list<array<string, mixed>>  $items  canvas items
     * @return list<array{id: string, kind: string, height: float, needs_height: float}>
     */
    public static function overflowing(array $items): array
    {
        $found = [];

        foreach ($items as $item) {
            if (LabelFit::overflows($item)) {
                $box = LabelFit::box($item);
                $found[] = [
                    'id' => (string) $item['id'],
                    'kind' => (string) $item['kind'],
                    'height' => self::round($item['height'] ?? 0),
                    'needs_height' => (float) ceil(LabelFit::needed($item) + $box['y'] * 2),
                ];
            }
        }

        return $found;
    }

    /**
     * The ids that appear more than once in a client's list.
     *
     * @param  list<array<string, mixed>>  $specs
     * @return list<string>
     */
    public static function duplicateIds(array $specs): array
    {
        $ids = array_filter(
            array_map(fn (array $spec) => is_string($spec['id'] ?? null) ? $spec['id'] : null, $specs),
            fn (?string $id) => $id !== null && $id !== '',
        );

        return array_values(array_unique(array_diff_assoc($ids, array_unique($ids))));
    }

    /**
     * Every connector end that names an item the list does not hold, or holds
     * as something a connector cannot pin itself to.
     *
     * @param  list<array<string, mixed>>  $specs
     * @return list<string>
     */
    public static function badReferences(array $specs): array
    {
        $kinds = [];
        $symbols = [];
        $rows = [];

        foreach (self::withIds($specs) as $spec) {
            $kinds[$spec['id']] = is_string($spec['kind'] ?? null) ? $spec['kind'] : 'sticky';

            // The rows a table or a class is sent with, for an end that names one
            if (is_array($spec['rows'] ?? null) && BoardRows::kindOf($kinds[$spec['id']]) !== null) {
                $rows[$spec['id']] = BoardRows::fromSpec($spec['rows'], (string) BoardRows::kindOf($kinds[$spec['id']]));
            }
            $symbols[$spec['id']] = Symbols::find(is_string($spec['symbol'] ?? null) ? $spec['symbol'] : null);
        }

        $problems = [];

        foreach ($specs as $spec) {
            if (($spec['kind'] ?? null) !== self::CONNECTOR) {
                continue;
            }

            foreach (['from', 'to'] as $end) {
                $item = BoardPins::referencedItem($spec[$end] ?? null);

                if ($item === null) {
                    continue;
                }

                if (! array_key_exists($item, $kinds)) {
                    $problems[] = "\"{$end}\" points at \"{$item}\", which is not an item on this board.";
                } elseif (! in_array($kinds[$item], self::connectable(), true)) {
                    $problems[] = "\"{$end}\" points at \"{$item}\", which is a {$kinds[$item]}; connectors can only pin to a shape, a sticky, a text or a picture.";
                } elseif (is_string($spec[$end]['pin'] ?? null) && $spec[$end]['pin'] !== '') {
                    $symbol = $symbols[$item];
                    $pin = $spec[$end]['pin'];

                    if (BoardRows::kindOf($kinds[$item]) !== null) {
                        // A row of a table or a class: one of those it is sent with
                        if (isset($rows[$item]) && BoardRows::named(['rows' => $rows[$item]], $pin) === null) {
                            $problems[] = "\"{$end}\" names row \"{$pin}\" of \"{$item}\", whose rows are ".BoardRows::names(['rows' => $rows[$item]]).'.';
                        }
                    } elseif ($symbol === null) {
                        $problems[] = "\"{$end}\" names pin \"{$pin}\" of \"{$item}\", which is a {$kinds[$item]}; only a symbol has pins, and a table or a class its rows.";
                    } elseif (Symbols::pinName($symbol, $pin) === null) {
                        $problems[] = "\"{$end}\" names pin \"{$pin}\" of \"{$item}\", a {$symbol['id']}, whose pins are ".implode(', ', array_column($symbol['pins'], 'name')).'.';
                    }
                }
            }
        }

        return array_values(array_unique($problems));
    }

    /**
     * What is wrong with the symbols in a client's list: one that does not
     * say which part it is, and is not already one on the board.
     *
     * @param  list<array<string, mixed>>  $specs
     * @param  list<mixed>  $current  the board's items as stored
     */
    public static function symbolProblem(array $specs, array $current = []): ?string
    {
        $known = [];

        foreach ($current as $item) {
            if (is_array($item) && ($item['kind'] ?? '') === self::SYMBOL) {
                $known[(string) ($item['id'] ?? '')] = true;
            }
        }

        foreach ($specs as $spec) {
            if (($spec['kind'] ?? null) === self::SYMBOL
                && ! is_string($spec['symbol'] ?? null)
                && ! isset($known[(string) ($spec['id'] ?? '')])) {
                return 'An item of kind "symbol" needs a "symbol" to say which part it is: '.implode(', ', Symbols::ids()).' -- or "chip:VCC,GND|OUT" for a chip with pins of your own.';
            }
        }

        return null;
    }
}
