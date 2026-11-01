// Where a routed line's label goes: clear of the items round it.
import {
    isSwept,
    LABEL_HEIGHT,
    labelWidth,
    midpointOf,
} from '../connectors/labels';
import type { Item } from '../items';
import type { Box, Point } from './boxes';
import { grown, pointsOf, spanOf } from './boxes';
import type { Obstacle } from './obstacles';

/**
 * Where a label goes: halfway along its line, unless an item is there, then
 * the nearest place along the line -- or beside it -- that is clear. Failing
 * that, wherever it covers least, beside the line rather than over it.
 */
export const labelPlace = (
    item: Item,
    points: number[],
    near: (box: Box) => Obstacle[],
): Point => {
    const middle = midpointOf(points, isSwept(item, points));

    if (isSwept(item, points)) {
        return middle;
    }

    const width = labelWidth(item);
    const chipAt = (at: Point): Box => ({
        left: at.x - width / 2,
        top: at.y - LABEL_HEIGHT / 2,
        right: at.x + width / 2,
        bottom: at.y + LABEL_HEIGHT / 2,
    });
    const items = near(
        grown(spanOf(pointsOf(points)), Math.max(width, LABEL_HEIGHT)),
    );
    const covered = (at: Point) =>
        items.reduce((sum, obstacle) => {
            const chip = chipAt(at);
            const across =
                Math.min(chip.right, obstacle.box.right) -
                Math.max(chip.left, obstacle.box.left);
            const down =
                Math.min(chip.bottom, obstacle.box.bottom) -
                Math.max(chip.top, obstacle.box.top);

            return sum + (across > 0 && down > 0 ? across * down : 0);
        }, 0);

    if (!covered(middle)) {
        return middle;
    }

    // Along the line, out from the middle
    const path = pointsOf(points);
    const lengths = path
        .slice(1)
        .map((point, index) =>
            Math.hypot(point.x - path[index].x, point.y - path[index].y),
        );
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const along = (distance: number) => {
        let walked = 0;

        for (let index = 0; index < lengths.length; index++) {
            if (walked + lengths[index] >= distance) {
                const into = (distance - walked) / (lengths[index] || 1);
                const a = path[index];
                const b = path[index + 1];

                return {
                    point: {
                        x: a.x + (b.x - a.x) * into,
                        y: a.y + (b.y - a.y) * into,
                    },
                    lying: Math.abs(b.y - a.y) < Math.abs(b.x - a.x),
                };
            }

            walked += lengths[index];
        }

        return { point: path[path.length - 1], lying: true };
    };

    // Covering something either way, it had better not cover its own line
    // too: of places that cover as much, one beside the line wins
    let fallback = { at: middle, covers: covered(middle), onLine: true };

    for (const share of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8]) {
        const { point, lying } = along(total * share);
        // On the line, then beside it on either hand
        const beside = lying ? LABEL_HEIGHT / 2 + 4 : width / 2 + 4;

        for (const shift of [0, -beside, beside]) {
            const at = lying
                ? { x: point.x, y: point.y + shift }
                : { x: point.x + shift, y: point.y };
            const covers = covered(at);

            if (!covers) {
                return at;
            }

            if (
                covers < fallback.covers ||
                (covers === fallback.covers && fallback.onLine && shift)
            ) {
                fallback = { at, covers, onLine: !shift };
            }
        }
    }

    return fallback.at;
};
