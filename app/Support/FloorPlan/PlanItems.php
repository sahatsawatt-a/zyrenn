<?php

namespace App\Support\FloorPlan;

use App\Support\Board\BoardItems;
use Illuminate\Validation\ValidationException;

/**
 * A floor plan's pieces as board items (#140): walls, doors, windows, rooms,
 * furniture, stairs, fences and the gates in them, each with what it is under "plan", as
 * features/floorplans/model.ts has them. What is sent -- a sample house, a
 * file brought in, an MCP client's description -- is cleaned to that shape:
 * numbers in their ranges, a door on a wall that is there and a gate on a
 * fence, a wall's or a fence's box worked out from its ends. Board units are centimetres.
 */
class PlanItems
{
    /** How many phases a plan may be built in. */
    public const PHASES = 9;

    public const KINDS = ['wall', 'door', 'window', 'room', 'furniture', 'stair', 'fence', 'gate'];

    /** A fence's styles, each its usual thickness and height in cm. */
    public const FENCE_STYLES = ['mesh' => [10, 240], 'palisade' => [10, 200], 'hedge' => [60, 120]];

    /** A gate's styles, each its usual width in cm. */
    public const GATE_STYLES = ['sliding' => 700, 'swing' => 400];

    public const DOOR_STYLES = ['single', 'double', 'sliding', 'double-sliding', 'folding', 'roller', 'opening'];

    public const WINDOW_STYLES = ['casement', 'double-casement', 'sliding', 'fixed', 'awning'];

    public const USES = ['living', 'bedroom', 'kitchen', 'dining', 'bathroom', 'toilet', 'hall', 'garage', 'office', 'laundry', 'storage', 'balcony', 'other'];

    /** The most pieces one plan is made with at once. */
    public const MOST = 2000;

    /** The furthest from the middle anything is drawn: 1 km. */
    private const FAR = 100000;

    /**
     * Items made whole and checked; what is wrong is said as the form's.
     *
     * @param  list<mixed>  $sent
     * @param  list<string>  $storeys  the plan's storeys' ids
     * @return list<array<string, mixed>>
     */
    public static function clean(array $sent, array $storeys): array
    {
        if (count($sent) > self::MOST) {
            self::fail('A plan is made with '.self::MOST.' pieces at most.');
        }

        $made = [];
        $ids = [];
        $walls = [];
        $fences = [];

        // Walls and fences first, so a door can be checked against the wall
        // it is on and a gate against its fence
        $lines = fn ($item) => (int) in_array(is_array($item) ? ($item['kind'] ?? '') : '', ['wall', 'fence'], true);
        $ordered = $sent;
        usort($ordered, fn ($a, $b) => $lines($b) <=> $lines($a));

        foreach ($ordered as $index => $item) {
            if (! is_array($item)) {
                self::fail("Piece {$index} is not an object.");
            }

            $kind = (string) ($item['kind'] ?? '');

            if (! in_array($kind, self::KINDS, true)) {
                self::fail("\"{$kind}\" is not a piece of a plan: use ".implode(', ', self::KINDS).'.');
            }

            $id = (string) ($item['id'] ?? '');

            if ($id === '' || isset($ids[$id]) || ! preg_match('/^[A-Za-z0-9_-]{1,40}$/', $id)) {
                $id = 'p'.(count($made) + 1);

                while (isset($ids[$id])) {
                    $id .= 'x';
                }
            }

            $ids[$id] = true;
            $plan = is_array($item['plan'] ?? null) ? $item['plan'] : [];
            $storey = (string) ($plan['storey'] ?? $storeys[0] ?? 'ground');

            if (! in_array($storey, $storeys, true)) {
                self::fail("A {$kind} is on storey \"{$storey}\", which the plan hasn't.");
            }

            $piece = match ($kind) {
                'wall' => self::wall($plan, $storey),
                'door', 'window' => self::opening($kind, $plan, $storey, $walls, $fences),
                'fence' => self::fence($plan, $storey),
                'gate' => self::opening($kind, $plan, $storey, $fences, $walls),
                'room' => self::room($plan, $storey),
                'furniture' => self::furniture($plan, $storey),
                'stair' => self::stair($plan, $storey, $storeys),
            };

            // Built in a later phase than the first: open as demand grows
            $phase = (int) self::number($plan['phase'] ?? 1, 1, self::PHASES);

            if ($phase > 1) {
                $piece['phase'] = $phase;
            }

            // Put down from a room type: which, and whether it follows it (#187)
            $tag = RoomTypes::cleanTag($plan['type'] ?? null);

            if ($tag !== null) {
                $piece['type'] = $tag;
            }

            // A shop's shutter, a gate: open in the day, shut at night
            if (in_array($kind, ['door', 'gate'], true) && ! empty($plan['dayOpen'])) {
                $piece['dayOpen'] = true;
            }

            $box = match ($kind) {
                'wall', 'fence' => self::wallBox($piece),
                'door', 'window' => self::openingBox($walls[$piece['wall']], $piece),
                'gate' => self::openingBox($fences[$piece['wall']], $piece),
                default => self::box($item, $kind),
            };
            $made[] = [
                ...BoardItems::PLAIN,
                'id' => $id,
                'kind' => $kind,
                ...$box,
                'rotation' => in_array($kind, ['wall', 'door', 'window', 'fence', 'gate'], true) ? 0 : self::number($item['rotation'] ?? 0, -360, 360),
                'text' => mb_substr(trim((string) ($item['text'] ?? '')), 0, 120),
                'fill' => 'transparent',
                'stroke' => 'transparent',
                // A room's name in letters 24 cm high, read at the zoom a house fits in
                ...($kind === 'room' ? ['fontSize' => self::number($item['fontSize'] ?? 24, 8, 120), 'padding' => 0] : []),
                'plan' => $piece,
            ];

            if ($kind === 'wall') {
                $walls[$id] = $piece;
            } elseif ($kind === 'fence') {
                $fences[$id] = $piece;
            }
        }

        // Walls first, under what stands on them
        return $made;
    }

    /**
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private static function wall(array $plan, string $storey): array
    {
        $a = self::point($plan['a'] ?? null, 'A wall\'s a');
        $b = self::point($plan['b'] ?? null, 'A wall\'s b');

        if (hypot($b['x'] - $a['x'], $b['y'] - $a['y']) < 5) {
            self::fail('A wall is 5 cm long at least.');
        }

        return array_filter([
            'storey' => $storey,
            'a' => $a,
            'b' => $b,
            'thickness' => self::number($plan['thickness'] ?? 15, 5, 80),
            'height' => isset($plan['height']) ? self::number($plan['height'], 50, 1000) : null,
            'exterior' => isset($plan['exterior']) ? (bool) $plan['exterior'] : null,
            // Columns cast in it, spaced evenly
            'piers' => ! empty($plan['piers']) ? (int) self::number($plan['piers'], 1, 60) : null,
        ], fn ($value) => $value !== null);
    }

    /**
     * A fence: a wall's centre line and thickness, in a style, never outside
     * and without piers; it closes no room.
     *
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private static function fence(array $plan, string $storey): array
    {
        $a = self::point($plan['a'] ?? null, 'A fence\'s a');
        $b = self::point($plan['b'] ?? null, 'A fence\'s b');

        if (hypot($b['x'] - $a['x'], $b['y'] - $a['y']) < 5) {
            self::fail('A fence is 5 cm long at least.');
        }

        $style = isset(self::FENCE_STYLES[$plan['style'] ?? '']) ? (string) $plan['style'] : 'mesh';

        return array_filter([
            'storey' => $storey,
            'a' => $a,
            'b' => $b,
            'thickness' => self::number($plan['thickness'] ?? self::FENCE_STYLES[$style][0], 5, 100),
            'height' => isset($plan['height']) ? self::number($plan['height'], 50, 400) : null,
            'style' => $style,
        ], fn ($value) => $value !== null);
    }

    /**
     * A door or a window in its wall, or a gate in its fence.
     *
     * @param  array<string, mixed>  $plan
     * @param  array<string, array<string, mixed>>  $lines  the walls (a gate's: the fences) it can be on
     * @param  array<string, array<string, mixed>>  $others  the fences (a gate's: the walls) it can't
     * @return array<string, mixed>
     */
    private static function opening(string $kind, array $plan, string $storey, array $lines, array $others): array
    {
        $wallId = (string) ($plan['wall'] ?? '');
        $wall = $lines[$wallId] ?? null;
        $on = $kind === 'gate' ? 'fence' : 'wall';

        if ($wall === null && isset($others[$wallId])) {
            self::fail($kind === 'gate'
                ? "A gate goes in a fence, and \"{$wallId}\" is a wall: put a door in it."
                : "A {$kind} goes in a wall, and \"{$wallId}\" is a fence: put a gate in it.");
        }

        if ($wall === null || ($kind === 'gate' && ($wall['storey'] ?? null) !== $storey)) {
            self::fail("A {$kind} is on {$on} \"{$wallId}\", which isn't in the plan".($wall === null ? '.' : ' on its storey.'));
        }

        $length = hypot($wall['b']['x'] - $wall['a']['x'], $wall['b']['y'] - $wall['a']['y']);

        if ($kind === 'gate') {
            $style = isset(self::GATE_STYLES[$plan['style'] ?? '']) ? (string) $plan['style'] : 'sliding';

            return [
                'storey' => $storey,
                'wall' => $wallId,
                'at' => self::number($plan['at'] ?? $length / 2, 0, $length),
                'width' => self::number($plan['width'] ?? self::GATE_STYLES[$style], 100, min(1500, max(100, $length))),
                'height' => self::number($plan['height'] ?? 200, 100, 400),
                'sill' => 0,
                'style' => $style,
                'hinge' => ($plan['hinge'] ?? 'a') === 'b' ? 'b' : 'a',
                'side' => ($plan['side'] ?? 'left') === 'right' ? 'right' : 'left',
            ];
        }

        $styles = $kind === 'door' ? self::DOOR_STYLES : self::WINDOW_STYLES;
        $style = (string) ($plan['style'] ?? $styles[0]);
        $width = self::number($plan['width'] ?? ($kind === 'door' ? 80 : 120), 30, max(30, $length));

        return [
            'storey' => $storey,
            'wall' => $wallId,
            'at' => self::number($plan['at'] ?? $length / 2, 0, $length),
            'width' => $width,
            'height' => self::number($plan['height'] ?? ($kind === 'door' ? 200 : 120), 30, 600),
            'sill' => self::number($plan['sill'] ?? ($kind === 'door' ? 0 : 90), 0, 600),
            'style' => in_array($style, $styles, true) ? $style : $styles[0],
            'hinge' => ($plan['hinge'] ?? 'a') === 'b' ? 'b' : 'a',
            'side' => ($plan['side'] ?? 'left') === 'right' ? 'right' : 'left',
            ...(is_string($plan['colour'] ?? null) && preg_match('/^#[0-9a-fA-F]{6}$/', $plan['colour']) ? ['colour' => $plan['colour']] : []),
        ];
    }

    /**
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private static function room(array $plan, string $storey): array
    {
        $floor = (string) ($plan['floor'] ?? 'tile');
        $use = (string) ($plan['use'] ?? 'other');

        return array_filter([
            'storey' => $storey,
            'floor' => in_array($floor, PlanSettings::FINISHES, true) ? $floor : 'tile',
            'use' => in_array($use, self::USES, true) ? $use : 'other',
            'walls' => in_array($plan['walls'] ?? null, PlanSettings::FINISHES, true) ? $plan['walls'] : null,
            'wallColour' => is_string($plan['wallColour'] ?? null) && preg_match('/^#[0-9a-fA-F]{6}$/', $plan['wallColour']) ? $plan['wallColour'] : null,
            'ceiling' => isset($plan['ceiling']) ? self::number($plan['ceiling'], 180, 1000) : null,
            'ceilingKind' => in_array($plan['ceilingKind'] ?? null, ['board', 'tiles', 'mesh', 'concrete'], true) ? $plan['ceilingKind'] : null,
            'open' => ! empty($plan['open']) ? true : null,
            'void' => ! empty($plan['void']) ? true : null,
        ], fn ($value) => $value !== null);
    }

    /**
     * @param  array<string, mixed>  $plan
     * @return array<string, mixed>
     */
    private static function furniture(array $plan, string $storey): array
    {
        $piece = (string) ($plan['piece'] ?? '');

        if (! preg_match('/^[a-z0-9-]{1,40}$/', $piece)) {
            self::fail('A piece of furniture says which it is in "piece", e.g. "bed-queen".');
        }

        return array_filter([
            'storey' => $storey,
            'piece' => $piece,
            'height' => self::number($plan['height'] ?? 80, 1, 1500),
            'lift' => isset($plan['lift']) ? self::number($plan['lift'], 0, 1200) : null,
            'colour' => is_string($plan['colour'] ?? null) && preg_match('/^#[0-9a-fA-F]{6}$/', $plan['colour']) ? $plan['colour'] : null,
        ], fn ($value) => $value !== null);
    }

    /**
     * @param  array<string, mixed>  $plan
     * @param  list<string>  $storeys
     * @return array<string, mixed>
     */
    private static function stair(array $plan, string $storey, array $storeys): array
    {
        $to = isset($plan['to']) ? (string) $plan['to'] : null;

        if ($to !== null && ! in_array($to, $storeys, true)) {
            self::fail("A stair goes to storey \"{$to}\", which the plan hasn't.");
        }

        return array_filter([
            'storey' => $storey,
            'to' => $to,
            'risers' => isset($plan['risers']) ? (int) self::number($plan['risers'], 2, 40) : null,
            'reverse' => ! empty($plan['reverse']) ? true : null,
        ], fn ($value) => $value !== null);
    }

    /**
     * A wall's or a fence's box: its centre line's, grown by half its thickness.
     *
     * @param  array<string, mixed>  $wall
     * @return array{x: float, y: float, width: float, height: float}
     */
    public static function wallBox(array $wall): array
    {
        $half = $wall['thickness'] / 2;

        return [
            'x' => min($wall['a']['x'], $wall['b']['x']) - $half,
            'y' => min($wall['a']['y'], $wall['b']['y']) - $half,
            'width' => abs($wall['b']['x'] - $wall['a']['x']) + $wall['thickness'],
            'height' => abs($wall['b']['y'] - $wall['a']['y']) + $wall['thickness'],
        ];
    }

    /**
     * A door's, a window's or a gate's box, round where it is on its wall (a
     * gate's fence) and the room
     * its leaf swings through: near enough for the board to find it, until
     * the page fits it to its drawing.
     *
     * @param  array<string, mixed>  $wall
     * @param  array<string, mixed>  $opening
     * @return array{x: float, y: float, width: float, height: float}
     */
    public static function openingBox(array $wall, array $opening): array
    {
        $length = hypot($wall['b']['x'] - $wall['a']['x'], $wall['b']['y'] - $wall['a']['y']) ?: 1;
        $x = $wall['a']['x'] + ($wall['b']['x'] - $wall['a']['x']) / $length * $opening['at'];
        $y = $wall['a']['y'] + ($wall['b']['y'] - $wall['a']['y']) / $length * $opening['at'];
        $reach = $opening['width'] + $wall['thickness'] / 2;

        return ['x' => round($x - $reach, 2), 'y' => round($y - $reach, 2), 'width' => round($reach * 2, 2), 'height' => round($reach * 2, 2)];
    }

    /**
     * Any other piece's box, as sent: a door's and a window's are worked out
     * on the page from its wall, so theirs only has to be somewhere.
     *
     * @param  array<string, mixed>  $item
     * @return array{x: float, y: float, width: float, height: float}
     */
    private static function box(array $item, string $kind): array
    {
        $small = $kind === 'room' ? [120, 40] : [60, 60];

        return [
            'x' => self::number($item['x'] ?? 0, -self::FAR, self::FAR),
            'y' => self::number($item['y'] ?? 0, -self::FAR, self::FAR),
            'width' => self::number($item['width'] ?? $small[0], 1, 5000),
            'height' => self::number($item['height'] ?? $small[1], 1, 5000),
        ];
    }

    /**
     * @return array{x: float, y: float}
     */
    private static function point(mixed $point, string $what): array
    {
        if (! is_array($point) || ! is_numeric($point['x'] ?? null) || ! is_numeric($point['y'] ?? null)) {
            self::fail("{$what} end needs an x and a y, in centimetres.");
        }

        return [
            'x' => self::number($point['x'], -self::FAR, self::FAR),
            'y' => self::number($point['y'], -self::FAR, self::FAR),
        ];
    }

    private static function number(mixed $value, float $low, float $high): float
    {
        $number = is_numeric($value) ? (float) $value : $low;

        return round(min($high, max($low, $number)), 2);
    }

    private static function fail(string $message): never
    {
        throw ValidationException::withMessages(['items' => $message]);
    }
}
