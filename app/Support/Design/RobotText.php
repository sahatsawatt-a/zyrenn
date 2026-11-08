<?php

namespace App\Support\Design;

use Closure;

/**
 * A design's robot lines -- joints, sensors, moves, and "base: fixed|free" --
 * read as resources/js/features/designs/lang/robot.ts reads them (#144), for
 * DesignText. Both are tested on tests/fixtures/designs.json.
 *
 * @phpstan-type Joint array{line: int, name: string, kind: string, axis: string, at: list<string>, from: string|null, to: string|null, parts: list<string>, on: string|null, motor: string, torque: string|null, speed: string|null, by: list<string>}
 * @phpstan-type Sensor array{line: int, name: string, kind: string, at: list<string>, facing: list<string>, to: string|null, on: string|null}
 * @phpstan-type Move array{line: int, name: string, tracks: list<array{joint: string, keys: list<array{at: string, value: string, ease: string|null}>}>}
 * @phpstan-type Tip array{line: int, name: string, at: list<string>, on: string|null}
 * @phpstan-type Robot array{joints: list<Joint>, sensors: list<Sensor>, moves: list<Move>, tips: list<Tip>, base: string}
 */
final class RobotText
{
    public const JOINTS = ['hinge', 'slide', 'wheel'];

    public const MOTORS = ['servo', 'dc', 'none'];

    public const SENSORS = ['distance', 'line', 'touch', 'light', 'tilt', 'heading', 'angle'];

    /** Sensors read where their body is, needing no point of their own. */
    public const POINTLESS = ['tilt', 'heading', 'angle'];

    public const BASES = ['fixed', 'free'];

    public const EASES = ['smooth', 'linear', 'ease-in', 'ease-out', 'ease-in-out', 'step'];

    /** A part's line that is one of these: "name: joint ...", and so on. */
    public const LINE = '/^(joint|sensor|move|tip)(\s|$)/';

    /**
     * @return Robot
     */
    public static function empty(): array
    {
        return ['joints' => [], 'sensors' => [], 'moves' => [], 'tips' => [], 'base' => 'fixed'];
    }

    /**
     * What the line says, given its name and what follows the colon.
     *
     * @param  Robot  $robot
     * @param  array<string, true>  $known
     * @param  Closure(string): void  $problem
     */
    public static function read(array &$robot, int $line, string $name, string $body, array $known, Closure $problem): void
    {
        $check = function (string $formula, string $what) use ($known, $problem, $name) {
            $wrong = DesignText::formulaProblem($formula, $known);

            if ($wrong !== null) {
                $problem("{$name}'s {$what}: {$wrong}");
            }
        };
        $triple = function (string $value, string $what) use ($name, $problem, $check): ?array {
            $three = DesignText::list($value);

            if (count($three) !== 3) {
                $problem("{$name}: \"{$what}\" takes three numbers, x, y, z");

                return null;
            }

            foreach ($three as $i => $formula) {
                $check($formula, "{$what} ".'xyz'[$i]);
            }

            return $three;
        };
        $kind = preg_match('/^[a-z]+/', $body, $k) ? $k[0] : '';
        $rest = trim(substr($body, strlen($kind)));

        if ($kind === 'move') {
            $robot['moves'][] = self::move($line, $name, $rest, $check, $problem);

            return;
        }

        // "gripper: tip at 0, 0, 120 on wrist" (#164)
        if ($kind === 'tip') {
            $pieces = DesignText::clauses($rest, ['at', 'on']);
            $said = [];

            if (trim($pieces[0][1] ?? '') !== '') {
                $problem("{$name}: a tip is \"tip at 0, 0, 120 on wrist\"");
            }

            foreach (array_slice($pieces, 1) as [$word, $value]) {
                if (isset($said[$word ?? ''])) {
                    $problem("{$name}: \"{$word}\" is said twice");
                }

                $said[$word ?? ''] = $value;
            }

            $tip = ['line' => $line, 'name' => $name, 'at' => ['0', '0', '0'], 'on' => $said['on'] ?? null];

            if (isset($said['at'])) {
                $tip['at'] = $triple($said['at'], 'at') ?? $tip['at'];
            } else {
                $problem("{$name}: a tip needs its point, \"at 0, 0, 120\"");
            }

            if ($tip['on'] === null) {
                $problem("{$name}: a tip is on a joint's parts, \"on wrist\"");
            }

            $robot['tips'][] = $tip;

            return;
        }

        $words = $kind === 'joint'
            ? ['at', 'from', 'to', 'parts', 'on', 'motor', 'torque', 'speed', 'by']
            : ['at', 'facing', 'to', 'on'];
        $pieces = DesignText::clauses($rest, $words);
        $first = preg_split('/\s+/', $pieces[0][1] ?? '') ?: [];
        $what = $first[0] ?? '';
        $axis = $first[1] ?? '';
        $said = [];

        foreach (array_slice($pieces, 1) as [$word, $value]) {
            if (isset($said[$word ?? ''])) {
                $problem("{$name}: \"{$word}\" is said twice");
            }

            $said[$word ?? ''] = $value;
        }

        if ($kind === 'joint') {
            if (! in_array($what, self::JOINTS, true)) {
                $problem("{$name}: a joint is a hinge, slide or wheel, \"joint hinge z at 0, 0, 10\"");

                return;
            }

            if (! in_array($axis, ['x', 'y', 'z'], true)) {
                $problem("{$name}: a joint turns or slides along x, y or z");

                return;
            }

            $joint = [
                'line' => $line, 'name' => $name, 'kind' => $what, 'axis' => $axis, 'at' => ['0', '0', '0'],
                'from' => $said['from'] ?? null, 'to' => $said['to'] ?? null,
                'parts' => isset($said['parts']) ? DesignText::list($said['parts']) : [],
                'on' => $said['on'] ?? null,
                'motor' => $said['motor'] ?? ($what === 'wheel' ? 'dc' : 'servo'),
                'torque' => $said['torque'] ?? null, 'speed' => $said['speed'] ?? null,
                'by' => isset($said['by']) ? DesignText::list($said['by']) : [],
            ];

            if (! isset($said['at'])) {
                $problem("{$name}: a joint needs its point, \"at 0, 0, 10\"");
            } else {
                $joint['at'] = $triple($said['at'], 'at') ?? $joint['at'];
            }

            if ($what === 'wheel') {
                if ($joint['from'] !== null || $joint['to'] !== null) {
                    $problem("{$name}: a wheel turns for ever, with no ends");
                }
            } elseif ($what === 'slide') {
                if ($joint['from'] === null || $joint['to'] === null) {
                    $problem("{$name}: a slide needs its ends, \"from 0 to 40\"");
                }
            } elseif (($joint['from'] === null) !== ($joint['to'] === null)) {
                $problem("{$name}: a hinge needs both \"from\" and \"to\"");
            }

            foreach (['from', 'to', 'torque', 'speed'] as $end) {
                if ($joint[$end] !== null) {
                    $check($joint[$end], $end);
                }
            }

            if ($joint['parts'] === []) {
                $problem("{$name}: a joint carries parts, \"parts arm, hand_*\"");
            }

            foreach ($joint['parts'] as $part) {
                if (! preg_match(DesignText::NAME, rtrim($part, '*') ?: 'x')) {
                    $problem("{$name}: \"{$part}\" can't name a part");
                }
            }

            if (! in_array($joint['motor'], self::MOTORS, true)) {
                $problem("{$name}: its motor is a servo, dc or none");
            }

            if ($joint['on'] !== null && ! preg_match(DesignText::NAME, $joint['on'])) {
                $problem("{$name}: \"on\" names another joint");
            }

            $robot['joints'][] = $joint;

            return;
        }

        if (! in_array($what, self::SENSORS, true)) {
            $problem("{$name}: a sensor reads a distance, line, touch, light, tilt, heading or angle, \"sensor distance at 30, 0, 20\"");

            return;
        }

        if ($axis !== '') {
            $problem("{$name}: \"{$axis}\" has nothing to go with");
        }

        $sensor = [
            'line' => $line, 'name' => $name, 'kind' => $what, 'at' => ['0', '0', '0'],
            'facing' => $what === 'line' ? ['0', '0', '-1'] : ['1', '0', '0'],
            'to' => $said['to'] ?? null, 'on' => $said['on'] ?? null,
        ];

        if (isset($said['at'])) {
            $sensor['at'] = $triple($said['at'], 'at') ?? $sensor['at'];
        } elseif (! in_array($what, self::POINTLESS, true)) {
            $problem("{$name}: a sensor needs its point, \"at 30, 0, 20\"");
        }

        if ($what === 'angle' && $sensor['on'] === null) {
            $problem("{$name}: an angle sensor reads a joint, \"sensor angle on shoulder\"");
        }

        if (isset($said['facing'])) {
            $sensor['facing'] = $triple($said['facing'], 'facing') ?? $sensor['facing'];
        }

        if ($sensor['to'] !== null) {
            $check($sensor['to'], 'to');
        }

        $robot['sensors'][] = $sensor;
    }

    /**
     * "shoulder 0s 0, 1s 45 ease-out, 2s 0; elbow 0s 0, 1s 90"
     *
     * @param  Closure(string, string): void  $check
     * @param  Closure(string): void  $problem
     * @return Move
     */
    private static function move(int $line, string $name, string $rest, Closure $check, Closure $problem): array
    {
        $move = ['line' => $line, 'name' => $name, 'tracks' => []];

        if ($rest === '') {
            $problem("{$name}: a move keys its joints, \"move arm 0s 0, 1s 45\"");

            return $move;
        }

        foreach (DesignText::list($rest, ';') as $track) {
            $joint = preg_match('/^[^\s]+/', $track, $j) ? $j[0] : '';
            $keys = [];

            if (! preg_match(DesignText::NAME, $joint)) {
                $problem("{$name}: each joint's keys start with its name");

                continue;
            }

            foreach (DesignText::list(substr($track, strlen($joint))) as $key) {
                if (! preg_match('/^(\d+(?:\.\d+)?)s\s+(.+)$/', $key, $read)) {
                    $problem("{$name}: a key is a time and where the joint is then, \"1.5s 45\"");

                    continue;
                }

                [, $at, $said] = $read;
                $last = preg_match('/\s([a-z-]+)$/', $said, $l) ? $l[1] : null;
                $ease = $last !== null && in_array($last, self::EASES, true) ? $last : null;
                $value = $ease !== null ? trim(substr($said, 0, -strlen($ease))) : $said;

                $check($value, "{$joint} at {$at}s");
                $keys[] = ['at' => $at, 'value' => $value, 'ease' => $ease];
            }

            if ($keys === []) {
                $problem("{$name}: {$joint} has no keys");
            }

            $move['tracks'][] = ['joint' => $joint, 'keys' => $keys];
        }

        return $move;
    }

    /**
     * Whether a part, by its name, is one of those a joint names ("arm_*" for all that start so).
     *
     * @param  list<string>  $names
     */
    public static function carries(array $names, string $part): bool
    {
        foreach ($names as $name) {
            if (str_ends_with($name, '*') ? str_starts_with($part, substr($name, 0, -1)) : $name === $part) {
                return true;
            }
        }

        return false;
    }

    /**
     * What moves its joints in the real world (#166), as robotDrives.ts says
     * it: each joint that moves and says neither "motor none" nor a motor or
     * servo of the Parts library "by" name -- warned of, never refused.
     *
     * @param  array{parts: list<array{name: string, shape: string, ref: string|null}>, robot: Robot}  $read
     * @return list<array{line: int, message: string}>
     */
    public static function undriven(array $read): array
    {
        $refs = [];

        foreach ($read['parts'] as $part) {
            if ($part['shape'] === 'component' && $part['ref'] !== null) {
                $refs[$part['name']] = $part['ref'];
            }
        }

        $words = ['hinge' => ['turns', 'turns it'], 'slide' => ['slides', 'moves it'], 'wheel' => ['spins', 'spins it']];
        $out = [];

        foreach ($read['robot']['joints'] as $joint) {
            if ($joint['motor'] === 'none') {
                continue;
            }

            [$does, $doesIt] = $words[$joint['kind']] ?? ['moves', 'moves it'];

            if ($joint['by'] === []) {
                $out[] = ['line' => $joint['line'], 'message' => "{$joint['name']} {$does}, but nothing real {$doesIt}: name its motor or servo, \"by {$joint['name']}_servo\", or say \"motor none\" if it is moved by hand"];

                continue;
            }

            $real = array_filter($joint['by'], fn (string $name) => self::isMotor($refs[$name] ?? ''));

            if ($real === []) {
                $out[] = ['line' => $joint['line'], 'message' => "{$joint['name']} is moved by ".implode(', ', $joint['by']).", which isn't a motor or servo from the Parts library"];
            }
        }

        return $out;
    }

    /** Whether a component is one of the library's motors or servos (not a horn). */
    public static function isMotor(string $ref): bool
    {
        static $motors = null;

        if ($motors === null) {
            $motors = [];

            foreach (glob(resource_path('parts/*/part.json')) ?: [] as $file) {
                $record = json_decode((string) file_get_contents($file), true);

                if (is_array($record) && ($record['group'] ?? null) === 'Motors and servos' && ! str_contains((string) ($record['id'] ?? ''), 'horn')) {
                    $motors[(string) $record['id']] = true;
                }
            }
        }

        return isset($motors[$ref]);
    }

    /**
     * What only the whole text can say: a joint naming parts there aren't, a
     * part carried by two, a joint on one that isn't or round in a ring, a
     * move of a joint there isn't.
     *
     * @param  Robot  $robot
     * @param  list<string>  $parts
     * @return list<array{line: int, message: string}>
     */
    public static function problems(array $robot, array $parts): array
    {
        $problems = [];
        $joints = array_column($robot['joints'], null, 'name');
        $carrier = [];

        foreach ($robot['joints'] as $joint) {
            foreach ($joint['parts'] as $name) {
                $found = array_values(array_filter($parts, fn ($part) => self::carries([$name], $part)));

                if ($found === []) {
                    $problems[] = ['line' => $joint['line'], 'message' => "{$joint['name']}: there is no part called {$name}"];
                }

                foreach ($found as $part) {
                    $other = $carrier[$part] ?? null;

                    if ($other !== null && $other !== $joint['name']) {
                        $problems[] = ['line' => $joint['line'], 'message' => "{$joint['name']}: {$part} is carried by {$other} already"];
                    }

                    $carrier[$part] = $joint['name'];
                }
            }

            if ($joint['on'] !== null && ! isset($joints[$joint['on']])) {
                $problems[] = ['line' => $joint['line'], 'message' => "{$joint['name']}: there is no joint called {$joint['on']}"];
            }

            foreach ($joint['by'] as $name) {
                if (! in_array($name, $parts, true)) {
                    $problems[] = ['line' => $joint['line'], 'message' => "{$joint['name']}: there is no part called {$name} to move it"];
                }
            }

            $seen = [$joint['name'] => true];

            for ($up = $joints[$joint['on'] ?? ''] ?? null; $up !== null; $up = $joints[$up['on'] ?? ''] ?? null) {
                if (isset($seen[$up['name']])) {
                    $problems[] = ['line' => $joint['line'], 'message' => "{$joint['name']}: its joints go round in a ring"];

                    break;
                }

                $seen[$up['name']] = true;
            }
        }

        foreach ($robot['sensors'] as $sensor) {
            if ($sensor['on'] !== null && ! isset($joints[$sensor['on']])) {
                $problems[] = ['line' => $sensor['line'], 'message' => "{$sensor['name']}: there is no joint called {$sensor['on']}"];
            }
        }

        foreach ($robot['tips'] as $tip) {
            if ($tip['on'] !== null && ! isset($joints[$tip['on']])) {
                $problems[] = ['line' => $tip['line'], 'message' => "{$tip['name']}: there is no joint called {$tip['on']}"];
            }
        }

        foreach ($robot['moves'] as $move) {
            foreach ($move['tracks'] as $track) {
                if (! isset($joints[$track['joint']])) {
                    $problems[] = ['line' => $move['line'], 'message' => "{$move['name']}: there is no joint called {$track['joint']}"];
                }
            }
        }

        return $problems;
    }
}
