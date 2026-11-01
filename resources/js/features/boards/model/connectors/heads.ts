// How a connector is drawn: its dash, the caps on its ends, and the line
// pulled back behind them.
import type { HeadType, Item, LineStyle } from '../items';

/** Dash pattern for a connector's line style. */
export const dashFor = (style: LineStyle): number[] => {
    switch (style) {
        case 'dashed':
            return [12, 8];
        case 'dotted':
            return [1, 7];
        default:
            return [];
    }
};

/**
 * Where each end of a connector sits and which way it points, so a head can be
 * drawn there. Konva's own Arrow draws one shape only; every other cap is a
 * shape of ours placed here and rotated to match the line.
 */
export const headsOf = (item: Item, points: number[]) => {
    if (points.length < 4) {
        return [];
    }

    const degrees = (dx: number, dy: number) =>
        (Math.atan2(dy, dx) * 180) / Math.PI;

    const [x1, y1, x2, y2] = points;
    const last = points.length;
    const [x3, y3, x4, y4] = points.slice(last - 4);

    return [
        {
            key: 'start' as const,
            type: item.startHead,
            x: x1,
            y: y1,
            // Points back out of the line, away from the second point
            rotation: degrees(x1 - x2, y1 - y2),
        },
        {
            key: 'end' as const,
            type: item.endHead,
            x: x4,
            y: y4,
            rotation: degrees(x4 - x3, y4 - y3),
        },
    ].filter((head) => head.type !== 'none');
};

/**
 * One piece of a head: a line through points, closed or not, or a circle on
 * the line. Filled with the line's own colour ("ink"), with whatever lies
 * behind the line ("paper", which is how a hollow cap hides the line under
 * it), or not at all.
 */
export type HeadPart = {
    points?: number[];
    closed?: boolean;
    circle?: { x: number; radius: number };
    fill?: 'ink' | 'paper';
    // A solid dot is only its fill; every other piece is drawn in the line too
    stroked: boolean;
};

/**
 * A head's pieces, drawn pointing along +x with the line's end at the
 * origin, so the whole of it only has to be turned into place.
 */
export const headParts = (type: HeadType, size: number): HeadPart[] => {
    const width = size * 0.9;
    const half = width / 2;
    const point = [-size, -half, 0, 0, -size, half];
    const kite = [0, 0, -size / 2, -half, -size, 0, -size / 2, half];
    const bar = (x: number): HeadPart => ({
        points: [x, -half, x, half],
        stroked: true,
    });
    // The three toes of a crow's foot, spread where the line arrives
    const foot: HeadPart = {
        points: [0, -half, -size, 0, 0, half],
        stroked: true,
    };
    const ring = (x: number, radius: number): HeadPart => ({
        circle: { x, radius },
        fill: 'paper',
        stroked: true,
    });

    switch (type) {
        case 'arrow':
            return [
                { points: point, closed: true, fill: 'ink', stroked: true },
            ];
        case 'open':
            return [{ points: point, stroked: true }];
        case 'triangle':
            return [
                { points: point, closed: true, fill: 'paper', stroked: true },
            ];
        case 'diamond':
            return [{ points: kite, closed: true, fill: 'ink', stroked: true }];
        case 'diamond_open':
            return [
                { points: kite, closed: true, fill: 'paper', stroked: true },
            ];
        case 'circle':
            return [
                {
                    circle: { x: 0, radius: size * 0.4 },
                    fill: 'ink',
                    stroked: false,
                },
            ];
        case 'circle_open':
            return [ring(0, size * 0.4)];
        case 'bar':
            return [bar(0)];
        case 'one_only':
            return [bar(-size * 0.45), bar(-size * 0.9)];
        case 'many':
            return [foot];
        case 'one_many':
            return [foot, bar(-size * 1.3)];
        case 'zero_one':
            return [bar(-size * 0.45), ring(-size * 1.15, size * 0.32)];
        case 'zero_many':
            return [foot, ring(-size * 1.4, size * 0.32)];
        default:
            return [];
    }
};

/** How far back a head of this type needs the line to stop. */
export const headRoom = (type: HeadType, size: number): number => {
    switch (type) {
        case 'arrow':
        case 'diamond':
        case 'triangle':
        case 'diamond_open':
            // Solid caps: the line would show through the middle of them
            return size * 0.9;
        case 'circle':
        case 'circle_open':
            return size * 0.4;
        default:
            // An open V, a bar or a crow's foot is drawn on the line and
            // wants it to arrive
            return 0;
    }
};

/** Move a point `distance` along the way towards `towards`. */
const pulledBack = (
    point: { x: number; y: number },
    towards: { x: number; y: number },
    distance: number,
) => {
    const span = Math.hypot(towards.x - point.x, towards.y - point.y);

    if (!span || !distance) {
        return point;
    }

    const ratio = Math.min(1, distance / span);

    return {
        x: point.x + (towards.x - point.x) * ratio,
        y: point.y + (towards.y - point.y) * ratio,
    };
};

/**
 * The line's own points: the full path with each end pulled back far enough to
 * sit behind its head, so a thick line does not show through a solid cap.
 * Heads are still placed on the untrimmed ends.
 */
export const trimmedPoints = (item: Item, points: number[]): number[] => {
    if (points.length < 4) {
        return points;
    }

    const trimmed = [...points];
    const last = trimmed.length;

    const start = pulledBack(
        { x: trimmed[0], y: trimmed[1] },
        { x: trimmed[2], y: trimmed[3] },
        headRoom(item.startHead, item.headSize),
    );
    const end = pulledBack(
        { x: trimmed[last - 2], y: trimmed[last - 1] },
        { x: trimmed[last - 4], y: trimmed[last - 3] },
        headRoom(item.endHead, item.headSize),
    );

    trimmed[0] = start.x;
    trimmed[1] = start.y;
    trimmed[last - 2] = end.x;
    trimmed[last - 1] = end.y;

    return trimmed;
};
