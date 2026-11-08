<?php

namespace App\Support\Board;

use App\Support\Design\SystemParts;

/**
 * The electronic parts, each kept as one record in a folder of its own
 * (resources/parts/<name>): its part.json says what it is -- its pins,
 * values, ratings, what it is for -- beside its drawing (art.svg) and its 3D
 * design (model.design). The page reads the same folders
 * (features/circuits/catalogue.ts).
 *
 * The breadboard's parts, drawn as they look, are symbols too (Symbols);
 * the system's 3D parts ("system:aa_cell", what an Uno or a holder is built
 * from) have no drawing, and are named by their design's first line.
 */
final class Parts
{
    /**
     * Every part's record, by id: the breadboard's in the palette's order,
     * then the system's.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function records(): array
    {
        static $records, $read;

        // Read again once a part is added: a long-running process (an MCP
        // server) would otherwise never know of it
        if ($records === null || $read !== self::stamp()) {
            $read = self::stamp();
            $records = [];

            foreach (glob(resource_path('parts/*/part.json')) ?: [] as $file) {
                /** @var array<string, mixed> $record */
                $record = json_decode((string) file_get_contents($file), true, flags: JSON_THROW_ON_ERROR);
                $design = dirname($file).'/model.design';

                // A system part is called what its design's first line says
                if (! isset($record['label']) && is_file($design)
                    && preg_match('/^\s*\/\/\s*(.+)$/m', (string) file_get_contents($design), $named)) {
                    $record['label'] = trim($named[1]);
                }

                $records[(string) $record['id']] = $record;
            }

            uasort($records, fn (array $a, array $b) => ($a['order'] ?? PHP_INT_MAX) <=> ($b['order'] ?? PHP_INT_MAX));
        }

        return $records;
    }

    /** When the parts' folder last changed: a part added or taken away. */
    public static function stamp(): int
    {
        $folder = resource_path('parts');
        clearstatcache(true, $folder);

        return (int) filemtime($folder);
    }

    /** The fields of a record an admin may change on the Parts page. */
    public const EDITABLE = ['use', 'option', 'ratings', 'limits', 'peaks', 'variants'];

    /**
     * Every part's record as it is now: as kept with the code, and over it
     * what an admin changed (PartData, each field whole).
     *
     * @return array<string, array<string, mixed>>
     */
    public static function current(): array
    {
        $records = self::records();

        foreach (SystemParts::served()['data'] as $part => $changed) {
            if (isset($records[$part])) {
                $records[$part] = [...$records[$part], ...array_intersect_key($changed, array_flip(self::EDITABLE))];
            }
        }

        return $records;
    }

    /**
     * The breadboard's parts, drawn as they look, in the palette's order.
     *
     * @return list<array<string, mixed>>
     */
    public static function all(): array
    {
        return array_values(array_filter(self::records(), fn (array $record) => $record['real'] ?? false));
    }

    /**
     * The values a part comes in: its series written short ("4.7k"), or its list.
     *
     * @param  array<string, mixed>  $part
     * @return list<string>|null
     */
    public static function values(array $part): ?array
    {
        $series = $part['values'] ?? null;
        $from = is_array($series) ? Markings::readAmount((string) $series['from']) : null;
        $to = is_array($series) ? Markings::readAmount((string) $series['to']) : null;

        return is_array($series) && $from !== null && $to !== null
            ? array_map(fn (float $value) => Markings::short($value), Markings::series((string) $series['series'], $from, $to))
            : ($part['choices'] ?? null);
    }

    /**
     * What a part is rated for: its own lines, or those of the part it is
     * the same as (the Uno's design is the Uno).
     *
     * @param  array<string, mixed>  $part
     * @return list<array{label: string, value: string}>
     */
    public static function ratings(array $part): array
    {
        $from = isset($part['ratingsOf']) ? (self::current()[$part['ratingsOf']] ?? []) : $part;

        return $from['ratings'] ?? [];
    }

    /**
     * A part by its id, its name, a word it is also called by ("cr2032",
     * "pp3") or the schematic symbol it is drawn as ("led").
     *
     * @return array<string, mixed>|null
     */
    public static function find(string $named): ?array
    {
        $word = mb_strtolower(trim($named));
        $parts = array_values(self::current());

        foreach ([
            fn (array $part) => $part['id'] === $word || $part['id'] === "system:{$word}",
            fn (array $part) => mb_strtolower((string) ($part['label'] ?? '')) === $word,
            fn (array $part) => in_array($word, array_map('mb_strtolower', $part['aliases'] ?? []), true),
            fn (array $part) => ($part['schematic'] ?? null) === $word,
        ] as $matches) {
            foreach ($parts as $part) {
                if ($matches($part)) {
                    return $part;
                }
            }
        }

        return null;
    }

    /**
     * What a person or an agent wants to know of a part: what it is and is
     * for, the values it comes in, what it is rated for, and its pins.
     *
     * @param  array<string, mixed>  $part
     * @return array<string, mixed>
     */
    public static function described(array $part): array
    {
        return array_filter([
            'id' => $part['id'],
            'name' => $part['label'] ?? $part['id'],
            'use' => $part['use'] ?? null,
            'option' => $part['option'] ?? null,
            'family' => $part['family']['name'] ?? null,
            'type' => $part['family']['type'] ?? null,
            'schematic' => $part['schematic'] ?? null,
            'value' => $part['value'] ?? null,
            'values' => self::values($part),
            'marking' => $part['marking'] ?? null,
            'ratings' => self::ratings($part),
            'limits' => $part['limits'] ?? null,
            'peaks' => $part['peaks'] ?? null,
            'needs' => $part['needs'] ?? null,
            // A battery's own resistance and what it holds; a motor's start
            'inside' => $part['inside'] ?? null,
            'capacity' => $part['capacity'] ?? null,
            'start' => $part['start'] ?? null,
            // What a value makes different: an LED's colour, its volts
            'variants' => isset($part['variants']) ? array_map(fn (array $variant) => array_filter([
                'drop' => $variant['drop'] ?? null,
                'ratings' => $variant['ratings'] ?? null,
            ]), $part['variants']) : null,
            'pins' => ($part['role'] ?? null) === 'breadboard'
                ? null
                : array_map(fn (array $pin) => array_filter([
                    'name' => $pin['name'],
                    'also' => $pin['aliases'] ?? null,
                ]), $part['pins'] ?? []),
        ], fn ($value) => $value !== null && $value !== []);
    }
}
