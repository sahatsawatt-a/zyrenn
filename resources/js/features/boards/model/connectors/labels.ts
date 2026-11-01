// A connector's label: halfway along its path, on a chip about this big.
import type { Item } from '../items';

/**
 * Whether a connector's points are a Bezier (start, two handles, end) rather
 * than a polyline: a curved one, unless it fell back to a straight line.
 */
export const isSwept = (item: Item, points: number[]) =>
    item.routing === 'curved' && points.length === 8;

// Close enough for a label's backing chip: Konva would have to measure the
// text to do better, and this only has to keep the line out of the words.
export const labelWidth = (item: Item) =>
    Math.max(28, item.text.length * 7 + 16);

/** How tall a connector's label chip is. */
export const LABEL_HEIGHT = 22;

/** Halfway along a connector's path, where its label belongs. */
export const midpointOf = (points: number[], swept = false) => {
    if (points.length < 4) {
        return { x: 0, y: 0 };
    }

    // The middle of the curve itself; the handles are off it
    if (swept) {
        const [x0, y0, x1, y1, x2, y2, x3, y3] = points;

        return {
            x: (x0 + 3 * x1 + 3 * x2 + x3) / 8,
            y: (y0 + 3 * y1 + 3 * y2 + y3) / 8,
        };
    }

    const steps: { x: number; y: number }[] = [];

    for (let index = 0; index < points.length; index += 2) {
        steps.push({ x: points[index], y: points[index + 1] });
    }

    const lengths = steps
        .slice(1)
        .map((point, index) =>
            Math.hypot(point.x - steps[index].x, point.y - steps[index].y),
        );
    const total = lengths.reduce((sum, length) => sum + length, 0);

    let walked = 0;

    for (let index = 0; index < lengths.length; index++) {
        if (walked + lengths[index] >= total / 2) {
            const into = (total / 2 - walked) / (lengths[index] || 1);

            return {
                x:
                    steps[index].x +
                    (steps[index + 1].x - steps[index].x) * into,
                y:
                    steps[index].y +
                    (steps[index + 1].y - steps[index].y) * into,
            };
        }

        walked += lengths[index];
    }

    return steps[Math.floor(steps.length / 2)];
};
