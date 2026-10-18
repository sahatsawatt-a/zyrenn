<?php

namespace App\Support\Board;

/**
 * Slides and what goes with them, as the canvas has it
 * (resources/js/features/boards/model/slides.ts): a frame carries what sits
 * on it and the notes that belong to it -- any item naming the frame as its
 * "slide", wherever it sits. Arranging lays the frames out in the order they
 * are presented, evenly spaced, as one row or so many to a row, each with
 * all it carries. Only positions change; never the order, nor what is on a
 * slide.
 */
final class BoardSlides
{
    /** Room between slides laid out: across, and down (a title sits above each). */
    public const GAP_ACROSS = 120;

    public const GAP_DOWN = 160;

    /** One row, or so many to a row. */
    public const ACROSS = ['row', 1, 2, 3, 4, 5, 6];

    public static function isAcross(mixed $value): bool
    {
        return $value === 'row' || (is_int($value) && $value >= 1 && $value <= 6);
    }

    /**
     * The frame each frame sits on, by id.
     *
     * @param  list<array<string, mixed>>  $items
     * @return array<string, string>
     */
    private static function parents(array $items): array
    {
        $frames = array_values(array_filter($items, fn (array $item) => ($item['kind'] ?? '') === 'frame'));
        $area = fn (array $frame) => (float) ($frame['width'] ?? 0) * (float) ($frame['height'] ?? 0);
        $parents = [];

        foreach ($frames as $frame) {
            $holding = array_values(array_filter(
                $frames,
                fn (array $other) => $other['id'] !== $frame['id'] && $area($other) > $area($frame) && BoardParts::sitsIn($frame, $other),
            ));
            usort($holding, fn (array $a, array $b) => $area($a) <=> $area($b));

            if (isset($holding[0])) {
                $parents[(string) $frame['id']] = (string) $holding[0]['id'];
            }
        }

        return $parents;
    }

    /**
     * The frames on no other frame: the slides, in the order presented.
     *
     * @param  list<array<string, mixed>>  $items
     * @return list<array<string, mixed>>
     */
    public static function slides(array $items): array
    {
        $parents = self::parents($items);

        return array_values(array_filter(
            $items,
            fn (array $item) => ($item['kind'] ?? '') === 'frame' && ! isset($parents[(string) $item['id']]),
        ));
    }

    /**
     * The notes that belong to a frame, wherever they sit.
     *
     * @param  list<array<string, mixed>>  $items
     * @return list<array<string, mixed>>
     */
    public static function notes(array $items, string $frame): array
    {
        return array_values(array_filter(
            $items,
            fn (array $item) => ($item['slide'] ?? null) === $frame && $item['id'] !== $frame,
        ));
    }

    /**
     * What moves with these frames: what sits on them, frames inside them
     * and what is on those, and the notes that belong to any of them -- not
     * the frames themselves. Locked things only when `locked`.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  list<string>  $frames
     * @return list<array<string, mixed>>
     */
    public static function carried(array $items, array $frames, bool $locked = false): array
    {
        $parents = self::parents($items);
        $holding = array_flip($frames);

        do {
            $grew = false;

            foreach ($parents as $child => $parent) {
                if (isset($holding[$parent]) && ! isset($holding[$child])) {
                    $holding[$child] = true;
                    $grew = true;
                }
            }
        } while ($grew);

        $homes = BoardParts::homes($items);
        $own = array_flip($frames);

        return array_values(array_filter($items, function (array $item) use ($holding, $homes, $own, $locked) {
            $id = (string) $item['id'];

            return ! isset($own[$id])
                && ($locked || ($item['locked'] ?? false) !== true)
                && (isset($holding[$id])
                    || isset($holding[$homes[$id] ?? ''])
                    || (is_string($item['slide'] ?? null) && isset($holding[$item['slide']])));
        }));
    }

    /**
     * An item moved by so much: a box by its corner, a connector by its
     * loose ends (one pinned to something goes wherever that does).
     *
     * @param  array<string, mixed>  $item
     * @return array<string, mixed>
     */
    public static function moved(array $item, float $dx, float $dy): array
    {
        if (($item['kind'] ?? '') === BoardItems::CONNECTOR) {
            foreach (['from', 'to'] as $end) {
                if (is_array($item[$end] ?? null) && ! isset($item[$end]['item'])) {
                    $item[$end]['x'] = (float) ($item[$end]['x'] ?? 0) + $dx;
                    $item[$end]['y'] = (float) ($item[$end]['y'] ?? 0) + $dy;
                }
            }

            return $item;
        }

        return [...$item, 'x' => (float) ($item['x'] ?? 0) + $dx, 'y' => (float) ($item['y'] ?? 0) + $dy];
    }

    /**
     * The slides laid out from where the first one is: each frame moved with
     * everything it carries, locked or not, its notes kept beside it.
     *
     * @param  list<array<string, mixed>>  $items
     * @return array{items: list<array<string, mixed>>, moved: list<string>}
     */
    public static function arranged(array $items, string|int $across): array
    {
        $slides = self::slides($items);

        if ($slides === []) {
            return ['items' => $items, 'moved' => []];
        }

        $perRow = $across === 'row' ? count($slides) : max(1, (int) $across);

        $rooms = array_map(function (array $frame) use ($items) {
            $carried = self::carried($items, [(string) $frame['id']], locked: true);
            $boxes = array_map(
                [BoardParts::class, 'bounds'],
                [$frame, ...array_filter($carried, fn (array $item) => ($item['slide'] ?? null) === $frame['id'] && ($item['kind'] ?? '') !== BoardItems::CONNECTOR)],
            );
            $x = min(array_column($boxes, 'x'));
            $y = min(array_column($boxes, 'y'));

            return [
                'ids' => [(string) $frame['id'], ...array_map(fn (array $item) => (string) $item['id'], $carried)],
                'x' => $x,
                'y' => $y,
                'width' => max(array_map(fn (array $box) => $box['x'] + $box['width'], $boxes)) - $x,
                'height' => max(array_map(fn (array $box) => $box['y'] + $box['height'], $boxes)) - $y,
            ];
        }, $slides);

        $width = max(array_column($rooms, 'width'));
        $startX = $rooms[0]['x'];
        $top = $rooms[0]['y'];
        $shifts = [];

        foreach (array_chunk($rooms, $perRow) as $row) {
            foreach ($row as $column => $room) {
                $dx = round($startX + $column * ($width + self::GAP_ACROSS) - $room['x']);
                $dy = round($top - $room['y']);

                if ($dx != 0 || $dy != 0) {
                    foreach ($room['ids'] as $id) {
                        $shifts[$id] = [$dx, $dy];
                    }
                }
            }

            $top += max(array_column($row, 'height')) + self::GAP_DOWN;
        }

        return [
            'items' => array_map(
                fn (array $item) => isset($shifts[$item['id']]) ? self::moved($item, ...$shifts[$item['id']]) : $item,
                $items,
            ),
            'moved' => array_keys($shifts),
        ];
    }
}
