// The plain geometry a route is worked out in: boxes by their edges, whether
// they meet or a run passes through one, and paths as points or flat lists.
import { boundsOf } from '../geometry';
import type { Item } from '../items';

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };

export const boxOf = (item: Item): Box => {
    const { x, y, width, height } = boundsOf(item);

    return { left: x, top: y, right: x + width, bottom: y + height };
};

export const grown = (box: Box, by: number): Box => ({
    left: box.left - by,
    top: box.top - by,
    right: box.right + by,
    bottom: box.bottom + by,
});

export const meet = (a: Box, b: Box) =>
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top;

export const holds = (box: Box, point: Point) =>
    point.x > box.left &&
    point.x < box.right &&
    point.y > box.top &&
    point.y < box.bottom;

/** Whether a straight run from one point to another passes inside a box. */
export const runThrough = (from: Point, to: Point, box: Box) =>
    meet(
        {
            left: Math.min(from.x, to.x),
            right: Math.max(from.x, to.x),
            top: Math.min(from.y, to.y),
            bottom: Math.max(from.y, to.y),
        },
        box,
    ) &&
    // A run that only grazes an edge is not inside
    (from.x === to.x
        ? from.x > box.left && from.x < box.right
        : from.y === to.y
          ? from.y > box.top && from.y < box.bottom
          : true);

export const pointsOf = (flat: number[]): Point[] => {
    const points: Point[] = [];

    for (let index = 0; index + 1 < flat.length; index += 2) {
        points.push({ x: flat[index], y: flat[index + 1] });
    }

    return points;
};

export const flatOf = (points: Point[]) =>
    points.flatMap((point) => [point.x, point.y]);

export const spanOf = (points: Point[]): Box => ({
    left: Math.min(...points.map((point) => point.x)),
    top: Math.min(...points.map((point) => point.y)),
    right: Math.max(...points.map((point) => point.x)),
    bottom: Math.max(...points.map((point) => point.y)),
});
