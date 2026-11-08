<?php

namespace App\Support\Things;

use App\Models\Board\Board;
use App\Models\Thing\Thing;
use App\Support\Board\BoardItemProblem;
use App\Support\Board\Breadboard;
use App\Support\Live\Collab;

/**
 * A thing's parts and settings kept (ThingParts checks them), and parts read
 * off a Circuits drawing to be looked at first -- the page's and MCP's way
 * alike.
 */
final class ThingSetup
{
    /** What else is kept in its settings, carried through keeping its parts. */
    public const CARRIED = ['sketch', 'tests', 'alerts', 'alert_state', 'history_days'];

    /**
     * Its parts and settings, as given, kept once they can be.
     *
     * @param  array<array-key, mixed>|null  $settings  left out: as they are
     *
     * @throws ThingProblem
     */
    public static function save(Thing $thing, mixed $parts, ?array $settings = null): void
    {
        $say = fn (string $problem) => throw new ThingProblem($problem);
        $kept = ThingParts::settings($settings ?? $thing->settingsOf(), $say);

        $raw = $thing->getAttribute('settings');

        $thing->forceFill([
            // An expert's own code in its sketch (#169), its test record (#171), its alerts and how
            // long its history is kept (#173) kept through it
            'settings' => [...$kept, ...(is_array($raw) ? array_intersect_key($raw, array_flip(self::CARRIED)) : [])],
            'parts' => ThingParts::clean($parts, $kept, $say),
        ])->save();
    }

    /**
     * What is wired to its board in a Circuits drawing, as a thing's parts:
     * the board, each part checked as it would be kept (and which part of
     * the drawing it came from), and what it couldn't place.
     *
     * @return array{settings: array{board: string, most_on_cap: int|float}, parts: list<array<string, mixed>>, left: list<string>}
     *
     * @throws ThingProblem
     */
    public static function fromCircuit(Board $board, ?Thing $thing = null): array
    {
        Collab::flush($board);
        $board->refresh();

        try {
            $guess = Breadboard::thingParts(array_values(array_filter($board->content['items'] ?? [], 'is_array')));
        } catch (BoardItemProblem $problem) {
            throw new ThingProblem($problem->getMessage());
        }

        if ($guess['board'] === null) {
            throw new ThingProblem("“{$board->title}” has no ESP32 or Uno in it: a thing's parts are read off what is wired to its board.");
        }

        $say = fn (string $problem) => throw new ThingProblem($problem);
        $settings = ThingParts::settings([...($thing !== null ? $thing->settingsOf() : []), 'board' => $guess['board']], $say);
        $parts = ThingParts::clean(
            array_map(fn (array $part) => array_diff_key($part, ['from' => true]), $guess['parts']),
            $settings,
            $say,
        );

        return [
            'settings' => $settings,
            'parts' => array_map(fn (array $part, int $at) => [...$part, 'from' => $guess['parts'][$at]['from'] ?? ''], $parts, array_keys($parts)),
            'left' => $guess['left'],
        ];
    }

    /**
     * Every kind a part can be, as the page builds its forms: its label, its
     * pins, its settings with their defaults and limits; and each board's pins.
     *
     * @return array<string, mixed>
     */
    public static function catalogue(): array
    {
        return [
            'kinds' => array_map(fn (array $def) => [
                'label' => $def['label'],
                'pins' => $def['pins'],
                'out' => $def['out'] ?? false,
                'settings' => ThingParts::schemaOf($def),
            ], ThingParts::KINDS),
            'boards' => array_combine(ThingParts::BOARDS, array_map(
                fn (string $board) => ThingParts::pins($board),
                ThingParts::BOARDS,
            )),
            'on_for' => ThingParts::ON_FOR,
            'on_cap' => ThingParts::ON_CAP,
            'most_cap' => ThingParts::MOST_CAP,
        ];
    }
}
