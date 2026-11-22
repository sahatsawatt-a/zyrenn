<?php

namespace App\Support\FloorPlan;

use App\Models\Board\Board;
use App\Models\Board\BoardShape;
use App\Models\User;
use App\Support\Board\BoardItems;
use App\Support\Live\Collab;
use Illuminate\Support\Facades\DB;

/**
 * Room types (#187), as features/floorplans/roomTypes.ts has them: a room
 * kept to put on any plan (a BoardShape of kind "room", its items at 0,0 on
 * no storey), and the rooms put down from it -- each piece tagged under
 * `plan.type` with the type, the room, the revision, whether it follows the
 * type, where it went and how it was turned. Here the server puts down again
 * the rooms following a type on the plans other than the one it was updated
 * from (the page does its own). The sums are the page's; both agree on
 * tests/fixtures/room-type-placements.json.
 */
final class RoomTypes
{
    public const KIND = 'room';

    private const CONTENT = ['furniture', 'stair', 'room'];

    /**
     * A tag sent with a piece, cleaned: what PlanItems keeps of it.
     *
     * @return array<string, mixed>|null
     */
    public static function cleanTag(mixed $tag): ?array
    {
        if (! is_array($tag) || ! is_string($tag['ref'] ?? null) || ! is_string($tag['of'] ?? null)) {
            return null;
        }

        $turn = (int) ($tag['turn'] ?? 0);

        return [
            'ref' => mb_substr($tag['ref'], 0, 16),
            'of' => mb_substr($tag['of'], 0, 40),
            'rev' => max(1, (int) ($tag['rev'] ?? 1)),
            'follow' => (bool) ($tag['follow'] ?? false),
            'at' => ['x' => round((float) ($tag['at']['x'] ?? 0), 2), 'y' => round((float) ($tag['at']['y'] ?? 0), 2)],
            'turn' => in_array($turn, [0, 90, 180, 270], true) ? $turn : 0,
            'flip' => (bool) ($tag['flip'] ?? false),
            'part' => mb_substr((string) ($tag['part'] ?? ''), 0, 40),
        ];
    }

    /**
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>|null
     */
    public static function tagOf(array $item): ?array
    {
        $tag = $item['plan']['type'] ?? null;

        return is_array($tag) ? $tag : null;
    }

    /** @return array{width: float, height: float} */
    public static function turnedSize(float $width, float $height, int $turn): array
    {
        return $turn === 90 || $turn === 270 ? ['width' => $height, 'height' => $width] : ['width' => $width, 'height' => $height];
    }

    /**
     * A type's pieces flipped then turned clockwise, kept in their box from 0,0.
     *
     * @param  list<array<string, mixed>>  $items
     * @return list<array<string, mixed>>
     */
    public static function transformed(array $items, float $width, float $height, int $turn, bool $flip): array
    {
        $point = function (array $p) use ($width, $height, $turn, $flip): array {
            $x = $flip ? $width - $p['x'] : $p['x'];
            $y = $p['y'];

            return WallMerge::rounded(match ($turn) {
                90 => ['x' => $height - $y, 'y' => $x],
                180 => ['x' => $width - $x, 'y' => $height - $y],
                270 => ['x' => $y, 'y' => $width - $x],
                default => ['x' => $x, 'y' => $y],
            });
        };

        return array_map(function (array $item) use ($point, $turn, $flip) {
            $plan = $item['plan'] ?? [];

            if (in_array($item['kind'], ['wall', 'fence'], true)) {
                $part = [...$plan, 'a' => $point($plan['a']), 'b' => $point($plan['b'])];

                return [...$item, ...PlanItems::wallBox($part), 'plan' => $part];
            }

            if (in_array($item['kind'], ['door', 'window', 'gate'], true)) {
                return $flip ? [...$item, 'plan' => [...$plan, 'side' => ($plan['side'] ?? 'left') === 'left' ? 'right' : 'left']] : $item;
            }

            if ($item['kind'] === 'room') {
                $middle = $point(self::middleOf($item));

                return [...$item, 'x' => round($middle['x'] - $item['width'] / 2, 2), 'y' => round($middle['y'] - $item['height'] / 2, 2)];
            }

            $rotation = (float) ($item['rotation'] ?? 0);
            $r = deg2rad($rotation);
            $corner = $flip
                ? ['x' => $item['x'] + $item['width'] * cos($r), 'y' => $item['y'] + $item['width'] * sin($r)]
                : ['x' => $item['x'], 'y' => $item['y']];
            $at = $point($corner);
            $turned = fmod(fmod(($flip ? -$rotation : $rotation) + $turn, 360) + 360, 360);

            return [
                ...$item,
                'x' => $at['x'],
                'y' => $at['y'],
                'rotation' => round($turned, 2),
                ...($item['kind'] === 'stair' && $flip ? ['plan' => [...$plan, 'reverse' => empty($plan['reverse'])]] : []),
            ];
        }, $items);
    }

    /**
     * A type laid out where it goes, turned and flipped: its own ids.
     *
     * @param  array{items: list<array<string, mixed>>, width: float, height: float}  $type
     * @param  array{x: float, y: float}  $at
     * @return list<array<string, mixed>>
     */
    public static function laidOut(array $type, array $at, int $turn, bool $flip): array
    {
        return array_map(fn (array $item) => self::moved($item, $at['x'], $at['y']), self::transformed($type['items'], (float) $type['width'], (float) $type['height'], $turn, $flip));
    }

    /**
     * A type put down on a plan: its pieces made new, tagged, on the storey;
     * where one of its walls runs along one already there that one is kept.
     *
     * @param  array{ref_id: string, revision: int, items: list<array<string, mixed>>, width: float, height: float}  $type
     * @param  array{at: array{x: float, y: float}, turn: int, flip: bool, follow: bool, storey: string, above?: string|null, of: string}  $placing
     * @param  array<string, array<string, mixed>>  $walls  the storey's walls there, by id: their plan parts
     * @param  callable(): string  $newId
     * @return list<array<string, mixed>>
     */
    public static function place(array $type, array $placing, array $walls, callable $newId): array
    {
        $laid = self::laidOut($type, $placing['at'], $placing['turn'], $placing['flip']);
        $ids = [];

        foreach ($laid as $item) {
            $ids[$item['id']] = $newId();
        }

        $made = array_map(function (array $item) use ($ids, $type, $placing) {
            $plan = [
                ...$item['plan'],
                'storey' => $placing['storey'],
                'type' => [
                    'ref' => $type['ref_id'],
                    'of' => $placing['of'],
                    'rev' => $type['revision'],
                    'follow' => $placing['follow'],
                    'at' => WallMerge::rounded($placing['at']),
                    'turn' => $placing['turn'],
                    'flip' => $placing['flip'],
                    'part' => $item['id'],
                ],
            ];

            if (in_array($item['kind'], ['door', 'window'], true)) {
                $plan['wall'] = $ids[$plan['wall']] ?? $plan['wall'];
            }

            if ($item['kind'] === 'stair' && ! empty($placing['above'])) {
                $plan['to'] = $placing['above'];
            }

            return [
                ...(isset($item['fontSize']) ? ['fontSize' => $item['fontSize']] : []),
                'id' => $ids[$item['id']],
                'kind' => $item['kind'],
                'x' => $item['x'],
                'y' => $item['y'],
                'width' => $item['width'],
                'height' => $item['height'],
                'rotation' => $item['rotation'] ?? 0,
                'text' => $item['text'] ?? '',
                'plan' => $plan,
            ];
        }, $laid);

        $own = [];
        $gaps = [];

        foreach ($made as $item) {
            if ($item['kind'] === 'wall') {
                $own[$item['id']] = $item['plan'];
            } elseif (in_array($item['kind'], ['door', 'window'], true)) {
                $gaps[$item['id']] = $item['plan'];
            }
        }

        $placed = array_fill_keys(array_keys($own), true);
        $merged = WallMerge::merge([...$walls, ...$own], $gaps, $newId, $placed, array_fill_keys(array_map('strval', array_keys($walls)), true), $placed);
        $removed = array_flip($merged['removed']);
        $kept = [];

        foreach ($made as $item) {
            if (isset($removed[$item['id']])) {
                continue;
            }

            if (isset($merged['changed'][$item['id']])) {
                $wall = $merged['changed'][$item['id']];
                $item = [...$item, ...PlanItems::wallBox($wall), 'plan' => $wall];
            } elseif (isset($merged['openings'][$item['id']])) {
                $item = [...$item, 'plan' => $merged['openings'][$item['id']]];
            }

            $kept[] = $item;
        }

        foreach ($merged['added'] as $id => $wall) {
            $kept[] = ['id' => (string) $id, 'kind' => 'wall', ...PlanItems::wallBox($wall), 'rotation' => 0, 'text' => '', 'plan' => $wall];
        }

        // Doors' and windows' boxes round where they are now, near enough
        // for the board until a page fits them to their drawing
        $hosts = $walls;

        foreach ($kept as $item) {
            if ($item['kind'] === 'wall') {
                $hosts[$item['id']] = $item['plan'];
            }
        }

        return array_map(fn (array $item) => in_array($item['kind'], ['door', 'window'], true) && isset($hosts[$item['plan']['wall']])
            ? [...$item, ...PlanItems::openingBox($hosts[$item['plan']['wall']], $item['plan'])]
            : $item, $kept);
    }

    /**
     * The rooms put down from types, by the room: each its tag and pieces.
     *
     * @param  list<array<string, mixed>>  $items
     * @return array<string, array{tag: array<string, mixed>, items: list<array<string, mixed>>}>
     */
    public static function placedRooms(array $items): array
    {
        $found = [];

        foreach ($items as $item) {
            $tag = self::tagOf($item);

            if (! $tag) {
                continue;
            }

            $found[$tag['of']] ??= ['tag' => $tag, 'items' => []];
            $found[$tag['of']]['items'][] = $item;
        }

        return $found;
    }

    /**
     * Where a room put down stands now: the move most of its pieces agree on.
     *
     * @param  array{tag: array<string, mixed>, items: list<array<string, mixed>>}  $placed
     * @param  array{items: list<array<string, mixed>>, width: float, height: float}  $type
     * @return array{x: float, y: float}
     */
    public static function whereNow(array $placed, array $type): array
    {
        $tag = $placed['tag'];
        $laid = [];

        foreach (self::laidOut($type, $tag['at'], (int) $tag['turn'], (bool) $tag['flip']) as $item) {
            $laid[$item['id']] = $item;
        }

        $votes = [];
        $vote = function (float $dx, float $dy) use (&$votes) {
            $key = self::jsRound($dx).','.self::jsRound($dy);
            $votes[$key] ??= ['d' => ['x' => $dx, 'y' => $dy], 'n' => 0];
            $votes[$key]['n']++;
        };

        foreach ($placed['items'] as $item) {
            $was = $laid[self::tagOf($item)['part'] ?? ''] ?? null;

            if (! $was || $was['kind'] !== $item['kind']) {
                continue;
            }

            if ($item['kind'] === 'wall') {
                foreach (['a', 'b'] as $end) {
                    $vote($item['plan'][$end]['x'] - $was['plan'][$end]['x'], $item['plan'][$end]['y'] - $was['plan'][$end]['y']);
                }
            } elseif (in_array($item['kind'], self::CONTENT, true)) {
                $vote($item['x'] - $was['x'], $item['y'] - $was['y']);
            }
        }

        // The most votes; even, the first counted (as the page's stable sort)
        $best = null;

        foreach ($votes as $one) {
            if (! $best || $one['n'] > $best['n']) {
                $best = $one;
            }
        }

        return $best
            ? WallMerge::rounded(['x' => $tag['at']['x'] + $best['d']['x'], 'y' => $tag['at']['y'] + $best['d']['y']])
            : ['x' => (float) $tag['at']['x'], 'y' => (float) $tag['at']['y']];
    }

    /**
     * A room put down again from its type, where it stands now, turned or
     * switched as asked; other rooms' doors that were in its walls go into
     * whatever wall is there after.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  array{ref_id: string, revision: int, items: list<array<string, mixed>>, width: float, height: float}  $type
     * @param  array{turn?: int, flip?: bool, follow?: bool, above?: string|null}  $change
     * @param  callable(): string  $newId
     * @return array{remove: list<string>, add: list<array<string, mixed>>, openings: array<string, array<string, mixed>>}|null
     */
    public static function replaced(array $items, string $of, array $type, array $change, callable $newId): ?array
    {
        $placed = self::placedRooms($items)[$of] ?? null;

        if (! $placed) {
            return null;
        }

        $tag = $placed['tag'];
        $storey = (string) ($placed['items'][0]['plan']['storey'] ?? '');
        $at = self::whereNow($placed, $type);
        $turn = $change['turn'] ?? (int) $tag['turn'];

        if ($turn !== (int) $tag['turn']) {
            $was = self::turnedSize((float) $type['width'], (float) $type['height'], (int) $tag['turn']);
            $now = self::turnedSize((float) $type['width'], (float) $type['height'], $turn);
            $at = WallMerge::rounded(['x' => $at['x'] + $was['width'] / 2 - $now['width'] / 2, 'y' => $at['y'] + $was['height'] / 2 - $now['height'] / 2]);
        }

        $remove = array_column($placed['items'], 'id');
        $gone = array_flip($remove);
        $removedWalls = [];

        foreach ($placed['items'] as $item) {
            if ($item['kind'] === 'wall') {
                $removedWalls[$item['id']] = $item['plan'];
            }
        }

        $others = array_values(array_filter($items, fn (array $item) => ! isset($gone[$item['id']])));
        $homeless = [];

        foreach ($others as $item) {
            if (in_array($item['kind'] ?? '', ['door', 'window'], true) && isset($removedWalls[$item['plan']['wall'] ?? ''])) {
                $wall = $removedWalls[$item['plan']['wall']];
                $homeless[] = ['item' => $item, 'middle' => WallMerge::pointAlong($wall, (float) $item['plan']['at']), 'd' => WallMerge::along($wall)];
            }
        }

        $stair = current(array_filter($placed['items'], fn (array $item) => $item['kind'] === 'stair')) ?: null;
        $add = self::place($type, [
            'at' => $at,
            'turn' => $turn,
            'flip' => $change['flip'] ?? (bool) $tag['flip'],
            'follow' => $change['follow'] ?? (bool) $tag['follow'],
            'storey' => $storey,
            'above' => $change['above'] ?? ($stair['plan']['to'] ?? null),
            'of' => $of,
        ], self::wallsOf($others, $storey), $newId);

        $there = [...self::wallsOf($others, $storey), ...self::wallsOf($add, $storey)];
        $openings = [];

        foreach ($homeless as ['item' => $item, 'middle' => $middle, 'd' => $d]) {
            foreach ($there as $wid => $wall) {
                if (! self::inBody($middle, $wall, WallMerge::SLACK)) {
                    continue;
                }

                $part = $item['plan'];
                $reversed = WallMerge::dot($d, WallMerge::along($wall)) < 0;
                $openings[$item['id']] = [
                    ...$part,
                    'wall' => (string) $wid,
                    'at' => round(WallMerge::clampAt($wall, (float) $part['width'], WallMerge::project($wall, $middle)['at']), 2),
                    ...($reversed ? ['hinge' => ($part['hinge'] ?? 'a') === 'a' ? 'b' : 'a', 'side' => ($part['side'] ?? 'left') === 'left' ? 'right' : 'left'] : []),
                ];
                break;
            }
        }

        return ['remove' => $remove, 'add' => $add, 'openings' => $openings];
    }

    /**
     * The rooms following a type put down again from its latest revision on
     * every plan the person may change, but the one it was updated from (its
     * page does its own). Answers with how many rooms on how many plans.
     *
     * @return array{plans: int, rooms: int}
     */
    public static function follow(BoardShape $type, User $by, ?Board $except = null): array
    {
        $plans = 0;
        $rooms = 0;
        // The type's ref is random enough to look for as it is written: the
        // rooms on each plan found are read properly after
        $needle = '%"'.$type->ref_id.'"%';
        $content = DB::connection((new Board)->getConnectionName())->getDriverName() === 'pgsql' ? 'content::text' : 'content';

        $boards = Board::query()
            ->where('kind', Board::FLOOR_PLAN)
            ->when($except, fn ($query) => $query->whereKeyNot($except->getKey()))
            ->whereRaw("{$content} like ?", [$needle])
            ->get();

        foreach ($boards as $board) {
            if ($by->cannot('update', $board)) {
                continue;
            }

            Collab::flush($board);
            $board->refresh();
            $done = self::followOn($board, $type, $by);

            if ($done > 0) {
                $plans++;
                $rooms += $done;
            }
        }

        return ['plans' => $plans, 'rooms' => $rooms];
    }

    /** The rooms following a type on one plan put down again; how many. */
    public static function followOn(Board $board, BoardShape $type, ?User $by = null): int
    {
        $items = array_values(array_filter($board->content['items'] ?? [], 'is_array'));
        $shape = self::shapeOf($type);
        $taken = array_flip(array_column($items, 'id'));
        $newId = function () use (&$taken): string {
            do {
                $id = 'i'.bin2hex(random_bytes(5));
            } while (isset($taken[$id]));

            $taken[$id] = true;

            return $id;
        };
        $set = [];
        $delete = [];
        $count = 0;

        foreach (self::placedRooms($items) as $of => $placed) {
            $tag = $placed['tag'];

            if ($tag['ref'] !== $type->ref_id || empty($tag['follow']) || (int) $tag['rev'] >= $type->revision) {
                continue;
            }

            $again = self::replaced($items, (string) $of, $shape, [], $newId);

            if (! $again) {
                continue;
            }

            // Each room's change seen by the next on the same plan
            $gone = array_flip($again['remove']);
            $items = [
                ...array_map(fn (array $item) => isset($again['openings'][$item['id']]) ? [...$item, 'plan' => $again['openings'][$item['id']]] : $item, array_values(array_filter($items, fn (array $item) => ! isset($gone[$item['id']])))),
                ...$again['add'],
            ];
            $delete = [...$delete, ...$again['remove']];
            $count++;
        }

        if ($count === 0) {
            return 0;
        }

        // Every item it changed or made, whole, as the board holds them
        $before = array_flip($delete);
        $byId = array_column(array_values(array_filter($board->content['items'] ?? [], 'is_array')), null, 'id');

        foreach ($items as $item) {
            $old = $byId[$item['id']] ?? null;

            if ($old === null || $old !== $item) {
                $set[] = $old === null ? self::asBoardItem($item) : $item;
            }
        }

        $now = array_flip(array_column($items, 'id'));
        $deleted = array_values(array_filter(array_map('strval', array_keys($before)), fn ($id) => ! isset($now[$id])));
        $items = array_map(fn (array $item) => isset($byId[$item['id']]) ? $item : self::asBoardItem($item), $items);
        $live = Collab::apply($board, [
            ['do' => 'set', 'items' => $set],
            ['do' => 'delete', 'ids' => $deleted],
        ], $by);

        if ($live === null) {
            $board->content = [...($board->content ?? []), 'items' => $items];
            $board->save();
        }

        return $count;
    }

    /**
     * A piece made here as the board holds every item: its look as a plan's
     * pieces have it (PlanItems::clean).
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    public static function asBoardItem(array $item): array
    {
        return [
            ...BoardItems::PLAIN,
            'fill' => 'transparent',
            'stroke' => 'transparent',
            ...($item['kind'] === 'room' ? ['fontSize' => 24, 'padding' => 0] : []),
            ...$item,
        ];
    }

    /**
     * A type as the sums take it.
     *
     * @return array{ref_id: string, revision: int, items: list<array<string, mixed>>, width: float, height: float}
     */
    public static function shapeOf(BoardShape $type): array
    {
        return ['ref_id' => $type->ref_id, 'revision' => (int) $type->revision, 'items' => $type->items, 'width' => (float) $type->width, 'height' => (float) $type->height];
    }

    /**
     * @param  list<array<string, mixed>>  $items
     * @return array<string, array<string, mixed>>
     */
    private static function wallsOf(array $items, string $storey): array
    {
        $walls = [];

        foreach ($items as $item) {
            if (($item['kind'] ?? '') === 'wall' && is_array($item['plan'] ?? null) && ($item['plan']['storey'] ?? null) === $storey) {
                $walls[(string) $item['id']] = $item['plan'];
            }
        }

        return $walls;
    }

    /**
     * @param  array<string, mixed>  $p
     * @param  array<string, mixed>  $wall
     */
    private static function inBody(array $p, array $wall, float $slack = 0.5): bool
    {
        $at = WallMerge::project($wall, $p);
        $l = WallMerge::length($wall);

        return $at['at'] >= -$wall['thickness'] / 2 && $at['at'] <= $l + $wall['thickness'] / 2 && abs($at['off']) <= $wall['thickness'] / 2 + $slack;
    }

    /**
     * @param  array<string, mixed>  $item
     * @return array{x: float, y: float}
     */
    private static function middleOf(array $item): array
    {
        $r = deg2rad((float) ($item['rotation'] ?? 0));

        return [
            'x' => $item['x'] + $item['width'] / 2 * cos($r) - $item['height'] / 2 * sin($r),
            'y' => $item['y'] + $item['width'] / 2 * sin($r) + $item['height'] / 2 * cos($r),
        ];
    }

    /**
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    private static function moved(array $item, float $dx, float $dy): array
    {
        $item['x'] = round($item['x'] + $dx, 2);
        $item['y'] = round($item['y'] + $dy, 2);

        if (in_array($item['kind'], ['wall', 'fence'], true)) {
            $item['plan']['a'] = WallMerge::rounded(['x' => $item['plan']['a']['x'] + $dx, 'y' => $item['plan']['a']['y'] + $dy]);
            $item['plan']['b'] = WallMerge::rounded(['x' => $item['plan']['b']['x'] + $dx, 'y' => $item['plan']['b']['y'] + $dy]);
        }

        return $item;
    }

    /** Math.round, as the page rounds: halves up. */
    private static function jsRound(float $n): int
    {
        return (int) floor($n + 0.5);
    }
}
