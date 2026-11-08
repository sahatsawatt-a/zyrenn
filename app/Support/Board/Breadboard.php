<?php

namespace App\Support\Board;

use App\Support\Design\SystemParts;
use Illuminate\Support\Facades\Process;
use RuntimeException;
use Throwable;

/**
 * A circuit on a breadboard (#106): built from circuit text, read back as
 * circuit text, or run on the bench -- what glows, what turns, what would be
 * harmed.
 *
 * The building, reading and running are the browser's own (resources/js/
 * features/circuits), so a circuit comes out here as it does in the app.
 * They are TypeScript, run by Node: collab/breadboard.mjs takes the question
 * as JSON and answers it.
 */
final class Breadboard
{
    /** How a pin may be driven, besides volts from 0 to 5 (a share of 5 V is PWM). */
    public const DRIVES = ['high', 'low', 'input', 'pullup'];

    /**
     * Circuit text built on a breadboard: the items, a bench round them, and
     * the parts with nothing to stand for them on one, by name.
     *
     * @return array{items: list<array<string, mixed>>, left: list<string>}
     *
     * @throws BoardItemProblem when the text cannot be read or built
     */
    public static function build(string $text): array
    {
        $answer = self::ask(['op' => 'build', 'text' => $text], 'The circuit cannot be built on a breadboard.');

        return [
            'items' => array_values(array_filter((array) ($answer['items'] ?? []), 'is_array')),
            'left' => array_values(array_map('strval', (array) ($answer['left'] ?? []))),
        ];
    }

    /**
     * What is wired to the board (an ESP32 or an Uno) on a breadboard, as a
     * thing's parts (features/things/fromCircuit.ts): the board, the parts,
     * and what it couldn't place.
     *
     * @param  list<array<string, mixed>>  $items
     * @return array{board: string|null, parts: list<array<string, mixed>>, left: list<string>}
     *
     * @throws BoardItemProblem
     */
    public static function thingParts(array $items): array
    {
        $answer = self::ask(['op' => 'thingParts', 'items' => $items], 'The circuit cannot be read.');

        return [
            'board' => is_string($answer['board'] ?? null) ? $answer['board'] : null,
            'parts' => array_values(array_filter((array) ($answer['parts'] ?? []), 'is_array')),
            'left' => array_values(array_map('strval', (array) ($answer['left'] ?? []))),
        ];
    }

    /**
     * A breadboard's items read back as circuit text: each part as its
     * symbol, what joins them as wires.
     *
     * @param  list<array<string, mixed>>  $items
     *
     * @throws BoardItemProblem
     */
    public static function diagram(array $items): string
    {
        return (string) (self::ask(['op' => 'diagram', 'items' => $items], 'The circuit cannot be read.')['text'] ?? '');
    }

    /**
     * What is built on the items, run: each part's reading, each wired
     * Arduino pin and what it is asked for, and what is wrong.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array<string, string|int|float>  $pins  by "U1.D9": high, low, input, pullup, or volts
     * @param  list<string>  $pressed  push buttons held down, by name or id
     * @param  array<string, int|float>  $knobs  how far each potentiometer is turned, 0 to 1, by name or id
     * @param  float  $after  seconds after it is switched on, what charges stepped through them; 0 for as it stands once settled
     * @return array{parts: list<array<string, mixed>>, pins: list<array<string, mixed>>, warnings: list<string>, fixes: list<array<string, mixed>>, breaks: list<array<string, mixed>>}
     *
     * @throws BoardItemProblem
     */
    public static function bench(array $items, array $pins = [], array $pressed = [], array $knobs = [], float $after = 0): array
    {
        $answer = self::ask([
            'op' => 'bench', 'items' => $items,
            // As objects, empty or not
            'pins' => (object) $pins, 'pressed' => $pressed, 'knobs' => (object) $knobs,
            'after' => $after,
        ], 'The circuit cannot be run.');

        return [
            'parts' => array_values(array_filter((array) ($answer['parts'] ?? []), 'is_array')),
            'pins' => array_values(array_filter((array) ($answer['pins'] ?? []), 'is_array')),
            'warnings' => array_values(array_map('strval', (array) ($answer['warnings'] ?? []))),
            'fixes' => array_values(array_filter((array) ($answer['fixes'] ?? []), 'is_array')),
            'breaks' => array_values(array_filter((array) ($answer['breaks'] ?? []), 'is_array')),
        ];
    }

    /**
     * Node's answer to a question, when it has one.
     *
     * @param  array<string, mixed>  $question
     * @return array<string, mixed>
     *
     * @throws BoardItemProblem
     */
    private static function ask(array $question, string $cannot): array
    {
        try {
            $run = Process::path(base_path())
                ->timeout(20)
                // With what admins changed of the parts -- their ratings and
                // limits -- as every page has them
                ->input((string) json_encode([...$question, 'parts' => SystemParts::served()['data']]))
                ->run(['node', '--import', './collab/ts-loader.mjs', 'collab/breadboard.mjs']);
        } catch (Throwable $problem) {
            report($problem);

            throw new BoardItemProblem('Circuits cannot be worked out here just now.');
        }

        $answer = json_decode($run->output(), true);

        if (! $run->successful() || ! is_array($answer)) {
            report(new RuntimeException('Breadboard failed: '.mb_substr($run->errorOutput(), 0, 2000)));

            throw new BoardItemProblem('Circuits cannot be worked out here just now.');
        }

        if (($answer['ok'] ?? false) !== true) {
            throw new BoardItemProblem(trim($cannot.' '.($answer['error'] ?? '')));
        }

        return $answer;
    }
}
