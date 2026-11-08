// A design pulled apart (#156): each thing moves out from the design's
// middle the way it sits from it, and up by how high it is stacked -- a
// part on another goes up further than that one, a board on standoffs on a
// deck further still -- so each is seen and what it sits on is too. The
// offsets are for "all the way apart"; a slider takes a share of them.
import type { Box, Vec3 } from './steps';

export type Placed = { key: string; box: Box };

/** How far out it moves, as a share of how far it is from the middle. */
const OUT = 0.8;

/** How far up each level of stacking moves it, as a share of the design's size. */
const UP = 0.3;

const centre = (box: Box): Vec3 => [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
];

/** Whether `top` sits over `under`: above it, and over it seen from above. */
const over = (top: Box, under: Box, gap: number) => {
    if (under.max[2] > top.min[2] + gap) {
        return false;
    }

    // Seen from above they overlap by more than a sliver
    return [0, 1].every(
        (i) =>
            Math.min(top.max[i], under.max[i]) -
                Math.max(top.min[i], under.min[i]) >
            gap,
    );
};

/** How many things each sits on, one on another: 0 for one on nothing. */
export function stackLevels(items: Placed[], gap: number): Map<string, number> {
    const levels = new Map<string, number>();
    const byHeight = [...items].sort((a, b) => a.box.min[2] - b.box.min[2]);

    for (const item of byHeight) {
        let level = 0;

        for (const under of byHeight) {
            if (under === item || !levels.has(under.key)) {
                continue;
            }

            if (over(item.box, under.box, gap)) {
                level = Math.max(level, levels.get(under.key)! + 1);
            }
        }

        levels.set(item.key, level);
    }

    return levels;
}

/** Each thing's offset with the design all the way apart. */
export function explodeOffsets(items: Placed[]): Map<string, Vec3> {
    const offsets = new Map<string, Vec3>();

    if (!items.length) {
        return offsets;
    }

    const min = [0, 1, 2].map((i) =>
        Math.min(...items.map((item) => item.box.min[i])),
    );
    const max = [0, 1, 2].map((i) =>
        Math.max(...items.map((item) => item.box.max[i])),
    );
    const middle = [0, 1, 2].map((i) => (min[i] + max[i]) / 2);
    const size = Math.max(...[0, 1, 2].map((i) => max[i] - min[i]), 1e-6);
    const levels = stackLevels(items, size * 0.01);

    for (const item of items) {
        const at = centre(item.box);
        const level = levels.get(item.key) ?? 0;
        offsets.set(item.key, [
            (at[0] - middle[0]) * OUT,
            (at[1] - middle[1]) * OUT,
            // One on nothing moves out from the middle, up or down; one on
            // something goes up by how many it sits on
            level > 0 ? level * size * UP : (at[2] - middle[2]) * OUT * 0.5,
        ]);
    }

    return offsets;
}

/** An offset at a share of the way apart. */
export const scaled = (offset: Vec3, share: number): Vec3 => [
    // (+ 0 so a -0 reads as 0)
    offset[0] * share + 0,
    offset[1] * share + 0,
    offset[2] * share + 0,
];
