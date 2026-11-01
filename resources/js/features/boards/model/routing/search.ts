// The search for a way round: the cheapest path on a grid of the boxes' edges
// and the gaps between them, a turn costing more than a little length.
import type { Side } from '../items';
import type { Box, Point } from './boxes';

/** What a turn costs a route, in board units of length. */
const BEND = 40;

// Directions a route travels in: right, down, left, up
export const STEPS = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
];

export const OUTWARDS: Record<Side, number> = {
    right: 0,
    bottom: 1,
    left: 2,
    top: 3,
};

/** A small binary heap of numbers, cheapest first, for the search. */
class Queue {
    private keys: number[] = [];
    private costs: number[] = [];

    get size() {
        return this.keys.length;
    }

    push(key: number, cost: number) {
        const { keys, costs } = this;
        let at = keys.length;

        keys.push(key);
        costs.push(cost);

        while (at > 0) {
            const parent = (at - 1) >> 1;

            if (costs[parent] <= cost) {
                break;
            }

            keys[at] = keys[parent];
            costs[at] = costs[parent];
            at = parent;
        }

        keys[at] = key;
        costs[at] = cost;
    }

    pop(): number {
        const { keys, costs } = this;
        const top = keys[0];
        const lastKey = keys.pop()!;
        const lastCost = costs.pop()!;

        if (keys.length) {
            let at = 0;

            for (;;) {
                const left = at * 2 + 1;
                const right = left + 1;
                let least = at;
                let leastCost = lastCost;

                if (left < keys.length && costs[left] < leastCost) {
                    least = left;
                    leastCost = costs[left];
                }

                if (right < keys.length && costs[right] < leastCost) {
                    least = right;
                }

                if (least === at) {
                    break;
                }

                keys[at] = keys[least];
                costs[at] = costs[least];
                at = least;
            }

            keys[at] = lastKey;
            costs[at] = lastCost;
        }

        return top;
    }
}

const sorted = (values: number[]) =>
    [...new Set(values.map((value) => Math.round(value * 100) / 100))].sort(
        (a, b) => a - b,
    );

/** Each coordinate, and halfway between each and the next: the middle of a gap. */
const withMiddles = (values: number[]) =>
    sorted([
        ...values,
        ...values.slice(1).map((value, index) => (value + values[index]) / 2),
    ]);

/**
 * The cheapest way from `out` to `back` that keeps out of every box, on a
 * grid made of the boxes' edges, the gaps between them and the two points:
 * the lines along which a tidy route would run. A turn costs BEND, so of two
 * ways about as long the one with fewer corners wins. It leaves heading the
 * way `out` points and arrives heading into `back`; nothing when there is no
 * way at all.
 */
export const search = (
    out: Point,
    leaving: number,
    back: Point,
    arriving: number,
    boxes: Box[],
    bounds: Box,
): Point[] | null => {
    const xs = withMiddles(
        sorted([
            out.x,
            back.x,
            bounds.left,
            bounds.right,
            ...boxes.flatMap((box) => [box.left, box.right]),
        ]),
    );
    const ys = withMiddles(
        sorted([
            out.y,
            back.y,
            bounds.top,
            bounds.bottom,
            ...boxes.flatMap((box) => [box.top, box.bottom]),
        ]),
    );
    const across = xs.length;
    const down = ys.length;
    const nodes = across * down;

    // Which grid points lie inside a box, and which runs to the next point
    // along (right, or down) pass through one
    const inside = new Uint8Array(nodes);
    const blockedRight = new Uint8Array(nodes);
    const blockedDown = new Uint8Array(nodes);

    for (const box of boxes) {
        const x0 = xs.findIndex((x) => x >= box.left);
        const y0 = ys.findIndex((y) => y >= box.top);

        for (
            let ix = Math.max(0, x0);
            ix < across && xs[ix] <= box.right;
            ix++
        ) {
            for (
                let iy = Math.max(0, y0);
                iy < down && ys[iy] <= box.bottom;
                iy++
            ) {
                const node = iy * across + ix;
                const inX = xs[ix] > box.left && xs[ix] < box.right;
                const inY = ys[iy] > box.top && ys[iy] < box.bottom;

                if (inX && inY) {
                    inside[node] = 1;
                }

                if (inY && ix + 1 < across && xs[ix + 1] <= box.right) {
                    blockedRight[node] = 1;
                }

                if (inX && iy + 1 < down && ys[iy + 1] <= box.bottom) {
                    blockedDown[node] = 1;
                }
            }
        }
    }

    const start =
        ys.indexOf(Math.round(out.y * 100) / 100) * across +
        xs.indexOf(Math.round(out.x * 100) / 100);
    const goal =
        ys.indexOf(Math.round(back.y * 100) / 100) * across +
        xs.indexOf(Math.round(back.x * 100) / 100);

    if (start < 0 || goal < 0) {
        return null;
    }

    // A state is a grid point and the way the route is heading there
    const best = new Float64Array(nodes * 4).fill(Infinity);
    const came = new Int32Array(nodes * 4).fill(-1);
    const queue = new Queue();
    const first = start * 4 + leaving;

    best[first] = 0;
    queue.push(first, 0);

    let reached = -1;
    let reachedCost = Infinity;

    while (queue.size) {
        const state = queue.pop();
        const node = state >> 2;
        const heading = state & 3;
        const cost = best[state];

        if (cost >= reachedCost) {
            break;
        }

        if (node === goal) {
            // Arriving any other way than into the end turns once more;
            // arriving backwards would fold the line onto its own stub
            if (heading !== (arriving + 2) % 4) {
                const total = cost + (heading === arriving ? 0 : BEND);

                if (total < reachedCost) {
                    reachedCost = total;
                    reached = state;
                }
            }

            continue;
        }

        const ix = node % across;
        const iy = (node - ix) / across;

        for (let turn = 0; turn < 4; turn++) {
            // Never straight back the way it came
            if (turn === (heading + 2) % 4) {
                continue;
            }

            const step = STEPS[turn];
            const nx = ix + step.x;
            const ny = iy + step.y;

            if (nx < 0 || ny < 0 || nx >= across || ny >= down) {
                continue;
            }

            const next = ny * across + nx;

            if (
                inside[next] ||
                (step.x === 1 && blockedRight[node]) ||
                (step.x === -1 && blockedRight[next]) ||
                (step.y === 1 && blockedDown[node]) ||
                (step.y === -1 && blockedDown[next])
            ) {
                continue;
            }

            const length =
                Math.abs(xs[nx] - xs[ix]) + Math.abs(ys[ny] - ys[iy]);
            const total = cost + length + (turn === heading ? 0 : BEND);
            const into = next * 4 + turn;

            if (total < best[into]) {
                best[into] = total;
                came[into] = state;
                queue.push(into, total);
            }
        }
    }

    if (reached < 0) {
        return null;
    }

    const path: Point[] = [];

    for (let state = reached; state >= 0; state = came[state]) {
        const node = state >> 2;
        const ix = node % across;

        path.unshift({ x: xs[ix], y: ys[(node - ix) / across] });
    }

    return path;
};
