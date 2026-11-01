// The plain elbow between two ends: out of each by a stub, round one corner
// where one will do, else two turns in the middle -- the shape a diagram tool
// is expected to draw, knowing nothing of what lies in the way.
import type { Side } from '../items';

type Point = { x: number; y: number };

/** How far a line leaves its shape's face before it turns. */
export const STUB = 24;

export const stubbed = (
    point: { x: number; y: number },
    side: Side | null,
    length = STUB,
): { x: number; y: number } => {
    switch (side) {
        case 'top':
            return { x: point.x, y: point.y - length };
        case 'bottom':
            return { x: point.x, y: point.y + length };
        case 'left':
            return { x: point.x - length, y: point.y };
        case 'right':
            return { x: point.x + length, y: point.y };
        default:
            return point;
    }
};

const upright = (side: Side | null) => side === 'top' || side === 'bottom';

/** Whether going from a point by this side heads towards `to`. */
export const ahead = (
    from: { x: number; y: number },
    side: Side,
    to: { x: number; y: number },
) => {
    switch (side) {
        case 'top':
            return to.y < from.y;
        case 'bottom':
            return to.y > from.y;
        case 'left':
            return to.x < from.x;
        default:
            return to.x > from.x;
    }
};

/**
 * The one corner a line needs when its ends leave at right angles to each
 * other and the corner lies ahead of both, by at least `least`: out of the
 * first, round it, and into the second. Nothing when the ends face the same
 * way, or the corner would be behind one of them -- the elbow's two turns
 * are needed then.
 */
const cornerBetween = (
    start: Point,
    fromSide: Side | null,
    end: Point,
    toSide: Side | null,
    least = 0,
) => {
    if (!fromSide || !toSide || upright(fromSide) === upright(toSide)) {
        return null;
    }

    const corner = upright(fromSide)
        ? { x: start.x, y: end.y }
        : { x: end.x, y: start.y };
    const far = (from: Point) =>
        Math.abs(corner.x - from.x) + Math.abs(corner.y - from.y) >= least;

    return ahead(start, fromSide, corner) &&
        ahead(end, toSide, corner) &&
        far(start) &&
        far(end)
        ? corner
        : null;
};

/**
 * Where the elbow makes its turn, along the axis the stubs travel in.
 *
 * Halfway between them, unless that lands behind one of the stubs: an end
 * leaving downwards has to turn below where its stub finishes, or the line
 * doubles back on itself and leaves a tail hanging under the shape.
 */
const turnBetween = (
    axis: 'x' | 'y',
    out: Point,
    back: Point,
    fromSide: Side | null,
    toSide: Side | null,
): number => {
    const halfway = (out[axis] + back[axis]) / 2;

    // The side that pushes the turn further along this axis, and the one that
    // holds it back
    const onwards = axis === 'y' ? 'bottom' : 'right';
    const backwards = axis === 'y' ? 'top' : 'left';

    let atLeast = -Infinity;
    let atMost = Infinity;

    for (const [side, stub] of [
        [fromSide, out],
        [toSide, back],
    ] as const) {
        if (side === onwards) {
            atLeast = Math.max(atLeast, stub[axis]);
        }

        if (side === backwards) {
            atMost = Math.min(atMost, stub[axis]);
        }
    }

    // Two ends pointing at each other leave nowhere that suits both, and
    // halfway is as good as it gets
    if (atLeast > atMost) {
        return halfway;
    }

    return Math.min(Math.max(halfway, atLeast), atMost);
};

/** A path without the points that are no corner: repeats, and points on a straight run. */
export const simplified = (path: Point[]): Point[] => {
    const kept: Point[] = [];

    for (const point of path) {
        const last = kept[kept.length - 1];

        if (
            last &&
            Math.abs(last.x - point.x) < 0.01 &&
            Math.abs(last.y - point.y) < 0.01
        ) {
            continue;
        }

        const before = kept[kept.length - 2];

        if (
            before &&
            ((Math.abs(before.x - last.x) < 0.01 &&
                Math.abs(last.x - point.x) < 0.01 &&
                (last.y - before.y) * (point.y - last.y) > 0) ||
                (Math.abs(before.y - last.y) < 0.01 &&
                    Math.abs(last.y - point.y) < 0.01 &&
                    (last.x - before.x) * (point.x - last.x) > 0))
        ) {
            kept[kept.length - 1] = point;
            continue;
        }

        kept.push(point);
    }

    return kept;
};

/**
 * The elbow between two anchors: once round a corner where once will do,
 * otherwise out along the first anchor's normal, a turn in the middle, and
 * back in along the other's -- the routing a diagram tool is expected to
 * draw. It knows nothing of what lies on the way; connectorRoutes does.
 */
export const elbowPath = (
    start: Point,
    fromSide: Side | null,
    end: Point,
    toSide: Side | null,
    stub: number,
    // How far ahead of both ends a single corner has to be: none for a
    // wire, which turns on its pins' grid; a stub for a line with a head
    least = stub,
): Point[] => {
    const corner = cornerBetween(start, fromSide, end, toSide, least);

    if (corner) {
        return [start, corner, end];
    }

    const out = stubbed(start, fromSide, stub);
    const back = stubbed(end, toSide, stub);

    // Turn in the axis the first stub is already travelling along
    const midpoint =
        fromSide === 'left' || fromSide === 'right'
            ? [
                  {
                      x: turnBetween('x', out, back, fromSide, toSide),
                      y: out.y,
                  },
                  {
                      x: turnBetween('x', out, back, fromSide, toSide),
                      y: back.y,
                  },
              ]
            : [
                  {
                      x: out.x,
                      y: turnBetween('y', out, back, fromSide, toSide),
                  },
                  {
                      x: back.x,
                      y: turnBetween('y', out, back, fromSide, toSide),
                  },
              ];

    return simplified([start, out, ...midpoint, back, end]);
};
