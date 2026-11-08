<?php

namespace App\Support\Things;

use App\Models\Thing\Thing;
use App\Support\Arduino\Arduino;
use RuntimeException;

/**
 * A thing's program as its Program tab and MCP see it (#169): the sketch
 * (made from its parts, or the expert's own), what of it is theirs, kept
 * as edited, and compiled on the server for its board.
 */
final class ThingProgram
{
    /** What a sketch shows in place of its secret: filled in only when it goes onto the board. */
    public const HIDDEN = '<its secret>';

    /**
     * @return array{board: string, made: bool, sketch: string, own: array<string, string>, libraries: list<string>, places: list<string>, network: string, compiler: bool}
     */
    public static function shown(Thing $thing, Network $network): array
    {
        $mine = ThingSketch::mineOf($thing);

        return [
            'board' => $thing->settingsOf()['board'],
            // Made from its parts, with the expert's own code in its places; else a sketch of their own
            'made' => $mine['whole'] === null,
            'sketch' => ThingSketch::for($thing, $network),
            'own' => $mine['own'],
            // Beyond the compiler's own, from the Arduino library list
            'libraries' => $mine['libraries'],
            'places' => ThingSketch::OWN,
            'network' => $network->said(),
            'compiler' => Arduino::on(),
        ];
    }

    /**
     * Its sketch kept as edited. Given "sketch", the sketch as shown and
     * changed: made from its parts, only what is between its "your own"
     * marks may change, and that is kept; changed elsewhere it is refused,
     * unless "as_own" says to keep it as a sketch of their own. Given "own"
     * (place => code) or "whole" (a sketch, or null for the one made from
     * its parts), those are kept as they are; "libraries" too, with any of
     * them.
     *
     * @param  array{sketch?: mixed, as_own?: mixed, own?: mixed, whole?: mixed, libraries?: mixed}  $given
     *
     * @throws ThingProblem
     */
    public static function keep(Thing $thing, Network $network, array $given): void
    {
        if (array_key_exists('libraries', $given)) {
            ThingSketch::keep($thing, ['libraries' => $given['libraries']]);
            unset($given['libraries']);

            if (! isset($given['sketch']) && ! array_key_exists('own', $given) && ! array_key_exists('whole', $given)) {
                return;
            }
        }

        if (isset($given['sketch'])) {
            if (! is_string($given['sketch'])) {
                throw new ThingProblem('"sketch" is the sketch, as text.');
            }

            $text = str_replace("\r\n", "\n", $given['sketch']);

            if (($given['as_own'] ?? false) === true) {
                ThingSketch::keep($thing, ['whole' => self::secretAsked($text)]);

                return;
            }

            if (ThingSketch::mineOf($thing)['whole'] !== null) {
                // Theirs already: kept as it is now
                ThingSketch::keep($thing, ['whole' => self::secretAsked($text)]);

                return;
            }

            $own = ThingSketch::ownIn($text);
            $before = $thing->getAttribute('settings');
            $tried = clone $thing;
            $tried->setAttribute('settings', [...(is_array($before) ? $before : []), 'sketch' => ['own' => $own, 'whole' => null]]);

            if (rtrim(ThingSketch::for($tried, $network)) !== rtrim($text)) {
                throw new ThingProblem(self::changedOutside(ThingSketch::for($tried, $network), $text));
            }

            ThingSketch::keep($thing, ['own' => $own]);

            return;
        }

        ThingSketch::keep($thing, array_intersect_key(
            [...$given, ...(is_string($given['whole'] ?? null) ? ['whole' => self::secretAsked($given['whole'])] : [])],
            ['own' => true, 'whole' => true],
        ));
    }

    /**
     * Compiled for its board, with its libraries: its sketch as kept, or one
     * given to try first. Its warnings said by line, as its errors are.
     *
     * @return array{board: string, ok: bool, flash?: int|null, ram?: int|null, errors?: list<array{line: int, message: string}>, warnings: list<array{line: int, message: string}>}
     *
     * @throws RuntimeException when there is no compiler, it can't be reached or is busy
     */
    public static function compile(Thing $thing, Network $network, ?string $sketch = null): array
    {
        $board = $thing->settingsOf()['board'];
        $text = $sketch !== null ? str_replace("\r\n", "\n", $sketch) : ThingSketch::for($thing, $network);

        if (strlen($text) > ThingSketch::MOST_WHOLE) {
            throw new ThingProblem('A sketch is '.(ThingSketch::MOST_WHOLE / 1000).' KB at the most.');
        }

        $made = Arduino::compile($text, $board, warnings: true, libraries: ThingSketch::mineOf($thing)['libraries']);
        $warnings = $made['warnings'] ?? [];

        if (isset($made['errors'])) {
            return ['board' => $board, 'ok' => false, 'errors' => $made['errors'], 'warnings' => $warnings];
        }

        return ['board' => $board, 'ok' => true, 'flash' => $made['flash'] ?? null, 'ram' => $made['ram'] ?? null, 'warnings' => $warnings];
    }

    /**
     * What goes onto its board (#170): its program as kept, its secret filled
     * in, compiled -- an ESP32's files at their flash offsets (base64), an
     * Uno's program as Intel HEX. Only for those who may tell it what to do:
     * the secret is in it.
     *
     * @return array{board: string, ok: bool, files?: list<array{offset: int, name: string, data: string}>, hex?: string, errors?: list<array{line: int, message: string}>}
     *
     * @throws RuntimeException when there is no compiler, it can't be reached or is busy
     */
    public static function firmware(Thing $thing, Network $network): array
    {
        $board = $thing->settingsOf()['board'];
        $made = Arduino::compile(ThingSketch::for($thing, $network, secret: true), $board, files: true, libraries: ThingSketch::mineOf($thing)['libraries']);

        if (isset($made['errors'])) {
            return ['board' => $board, 'ok' => false, 'errors' => $made['errors']];
        }

        return $board === 'uno'
            ? ['board' => $board, 'ok' => true, 'hex' => $made['hex'] ?? '']
            : ['board' => $board, 'ok' => true, 'files' => $made['files'] ?? []];
    }

    /** A sketch kept with its secret asked for where it was shown hidden, so it is filled in on the board. */
    private static function secretAsked(string $text): string
    {
        return str_replace(self::HIDDEN, '{{THING_SECRET}}', $text);
    }

    /** Where a made sketch was changed outside its own places, said by line. */
    private static function changedOutside(string $made, string $text): string
    {
        $a = explode("\n", rtrim($made));
        $b = explode("\n", rtrim($text));
        $line = 1;

        while ($line <= min(count($a), count($b)) && $a[$line - 1] === $b[$line - 1]) {
            $line++;
        }

        return "Line {$line} was changed outside your own places: made from its parts, only what is between the \"your own\" marks is kept. Put it there, or keep the sketch as your own.";
    }
}
