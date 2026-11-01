// Lines that would lie on top of each other, moved apart into lanes.
import type { Point } from './boxes';

/** How far apart lines running side by side are put. */
export const LANE = 12;

/**
 * One straight run of a routed line that may be moved sideways: not the
 * first or the last, which are fixed to the shapes at their ends.
 */
type Run = {
    line: number;
    // Its points are path[at] and path[at + 1]
    at: number;
    // Upright (moves in x) or lying (moves in y)
    upright: boolean;
    // Where it lies across, and the stretch it covers along
    across: number;
    low: number;
    high: number;
    // Which way the runs before and after it go: -1 towards less, 1 more
    before: number;
    after: number;
    // Where along it the runs before and after join it
    starts: number;
    ends: number;
    // How far it may move without its neighbours folding back
    least: number;
    most: number;
};

const runsOf = (paths: Point[][], heads: number[][]): Run[] =>
    paths.flatMap((path, line) =>
        path.slice(1, -2).flatMap((_, offset) => {
            const at = offset + 1;
            const a = path[at];
            const b = path[at + 1];
            const upright = Math.abs(a.x - b.x) < 0.01;

            if (!upright && Math.abs(a.y - b.y) > 0.01) {
                return [];
            }

            const across = upright ? a.x : a.y;
            const prior = path[at - 1];
            const next = path[at + 2];
            const sideOfRun = (point: Point) =>
                Math.sign((upright ? point.x : point.y) - across);

            // A neighbour that is the first or last run keeps its stub, and
            // room for the head at that end; any other keeps a sliver
            const room = (neighbour: Point, end: number) =>
                end >= 0 ? heads[line][end] : 2;
            const limits = [
                {
                    point: prior,
                    keep: room(prior, at - 1 === 0 ? 0 : -1),
                },
                {
                    point: next,
                    keep: room(next, at + 2 === path.length - 1 ? 1 : -1),
                },
            ];
            let least = -Infinity;
            let most = Infinity;

            for (const { point, keep } of limits) {
                const where = upright ? point.x : point.y;

                if (where < across) {
                    least = Math.max(least, where + keep);
                } else {
                    most = Math.min(most, where - keep);
                }
            }

            return [
                {
                    line,
                    at,
                    upright,
                    across,
                    low: Math.min(upright ? a.y : a.x, upright ? b.y : b.x),
                    high: Math.max(upright ? a.y : a.x, upright ? b.y : b.x),
                    before: sideOfRun(prior),
                    after: sideOfRun(next),
                    starts: upright ? a.y : a.x,
                    ends: upright ? b.y : b.x,
                    least,
                    most,
                },
            ];
        }),
    );

const within = (value: number, run: Run) =>
    value > run.low + 0.5 && value < run.high - 0.5;

/**
 * How many times two runs side by side cross the runs joining them when the
 * first is put on the lower side: a neighbour of the upper one reaching back
 * across the lower, or of the lower reaching across the upper.
 */
const crossings = (lower: Run, upper: Run) =>
    (upper.before < 0 && within(upper.starts, lower) ? 1 : 0) +
    (upper.after < 0 && within(upper.ends, lower) ? 1 : 0) +
    (lower.before > 0 && within(lower.starts, upper) ? 1 : 0) +
    (lower.after > 0 && within(lower.ends, upper) ? 1 : 0);

/**
 * Lines that would lie on top of each other, moved apart: runs of different
 * lines in the same direction, closer than a LANE and sharing a stretch, are
 * set a LANE apart about where they were, in the order that crosses least.
 * Upright runs first, then lying ones, each moving the corners it ends at.
 */
export const intoLanes = (paths: Point[][], heads: number[][]) => {
    for (const upright of [true, false]) {
        const runs = runsOf(paths, heads)
            .filter((run) => run.upright === upright)
            .sort((a, b) => a.across - b.across);

        // Runs in the way of each other, gathered into groups
        const group = runs.map((_, index) => index);
        const root = (index: number): number =>
            group[index] === index
                ? index
                : (group[index] = root(group[index]));

        for (let i = 0; i < runs.length; i++) {
            for (
                let j = i + 1;
                j < runs.length && runs[j].across - runs[i].across < LANE - 0.5;
                j++
            ) {
                if (
                    runs[i].line !== runs[j].line &&
                    runs[i].low < runs[j].high - 0.5 &&
                    runs[j].low < runs[i].high - 0.5
                ) {
                    group[root(j)] = root(i);
                }
            }
        }

        const groups = new Map<number, Run[]>();

        runs.forEach((run, index) =>
            groups.set(root(index), [...(groups.get(root(index)) ?? []), run]),
        );

        for (const members of groups.values()) {
            if (members.length < 2) {
                continue;
            }

            members.sort(
                (a, b) =>
                    crossings(a, b) - crossings(b, a) ||
                    a.across - b.across ||
                    a.line - b.line,
            );

            // As far apart as a LANE, or as the room they share allows
            const least = Math.max(...members.map((run) => run.least));
            const most = Math.min(...members.map((run) => run.most));
            const middle =
                members.reduce((sum, run) => sum + run.across, 0) /
                members.length;
            const count = members.length - 1;
            const gap =
                most > least ? Math.min(LANE, (most - least) / count) : LANE;
            const first = Math.min(
                Math.max(middle - (gap * count) / 2, least),
                most - gap * count,
            );

            members.forEach((run, index) => {
                const to = Math.min(
                    Math.max(
                        Number.isFinite(first)
                            ? first + gap * index
                            : run.across,
                        run.least,
                    ),
                    run.most,
                );
                const path = paths[run.line];

                for (const point of [path[run.at], path[run.at + 1]]) {
                    if (upright) {
                        point.x = to;
                    } else {
                        point.y = to;
                    }
                }
            });
        }
    }
};
