// A part's copies told apart (#156): a line that repeats or mirrors is built
// as one solid, all its copies in it. Where each copy is comes from where
// one is and how the line copies it -- repeats first, each centred on the
// part, then mirrors through the design's middle, as engine/build does --
// and each run of joined triangles goes with the copy it is nearest.
import type { MeshData } from '../engine/build';
import type { Part } from '../lang/evaluate';
import type { Box, Vec3 } from './steps';

/** Where each copy is, from where one is, in build's order. */
export function copyBoxes(
    one: Box,
    { repeat, mirror }: Pick<Part, 'repeat' | 'mirror'>,
): Box[] {
    let boxes: Box[] = [one];

    for (const { count, every, along } of repeat) {
        const axis = 'xyz'.indexOf(along);
        boxes = boxes.flatMap((box) =>
            Array.from({ length: count }, (_, i) => {
                const by = (i - (count - 1) / 2) * every;
                const moved: Box = { min: [...box.min], max: [...box.max] };
                moved.min[axis] += by;
                moved.max[axis] += by;

                return moved;
            }),
        );
    }

    for (const along of mirror) {
        const axis = 'xyz'.indexOf(along);
        boxes = [
            ...boxes,
            ...boxes.map((box) => {
                const flipped: Box = { min: [...box.min], max: [...box.max] };
                flipped.min[axis] = -box.max[axis];
                flipped.max[axis] = -box.min[axis];

                return flipped;
            }),
        ];
    }

    return boxes;
}

/** The box round the points a mesh's triangles use. */
export function boxOf(mesh: MeshData): Box | null {
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    const p = mesh.positions;

    for (const vertex of mesh.index) {
        for (let k = 0; k < 3; k++) {
            const value = p[vertex * 3 + k];
            min[k] = Math.min(min[k], value);
            max[k] = Math.max(max[k], value);
        }
    }

    return min[0] === Infinity ? null : { min, max };
}

/** Each run of a mesh's triangles that share corners, as a list of its triangles. */
export function joinedRuns(index: Uint32Array): number[][] {
    const parent = new Map<number, number>();
    const find = (v: number): number => {
        let root = v;

        while (parent.has(root) && parent.get(root) !== root) {
            root = parent.get(root)!;
        }

        // Shortened on the way, so the next find is quick
        let at = v;

        while (at !== root) {
            const next = parent.get(at)!;
            parent.set(at, root);
            at = next;
        }

        return root;
    };
    const join = (a: number, b: number) => {
        const [ra, rb] = [find(a), find(b)];

        if (ra !== rb) {
            parent.set(ra, rb);
        }
    };

    for (let t = 0; t < index.length; t += 3) {
        for (let k = 0; k < 3; k++) {
            if (!parent.has(index[t + k])) {
                parent.set(index[t + k], index[t + k]);
            }
        }

        join(index[t], index[t + 1]);
        join(index[t], index[t + 2]);
    }

    const runs = new Map<number, number[]>();

    for (let t = 0; t < index.length; t += 3) {
        const root = find(index[t]);
        const run = runs.get(root) ?? [];
        run.push(t / 3);
        runs.set(root, run);
    }

    return [...runs.values()];
}

const middleOf = (box: Box): Vec3 => [
    (box.min[0] + box.max[0]) / 2,
    (box.min[1] + box.max[1]) / 2,
    (box.min[2] + box.max[2]) / 2,
];

/**
 * A mesh split into one for each copy: each run of joined triangles goes
 * with the copy whose box it is in -- of those, the one whose middle is
 * nearest its own. A copy no run went with comes back empty (its triangles
 * joined to another's: copies that touch).
 */
export function splitCopies(mesh: MeshData, copies: Box[]): MeshData[] {
    if (copies.length <= 1) {
        return [mesh];
    }

    const centres = copies.map(middleOf);
    const size = Math.max(
        ...copies[0].max.map((high, k) => high - copies[0].min[k]),
    );
    const slack = size * 0.02;
    const inside = (at: number[], box: Box) =>
        at.every(
            (value, k) =>
                value >= box.min[k] - slack && value <= box.max[k] + slack,
        );
    const into: number[][] = copies.map(() => []);
    const p = mesh.positions;

    for (const run of joinedRuns(mesh.index)) {
        const min: Vec3 = [Infinity, Infinity, Infinity];
        const max: Vec3 = [-Infinity, -Infinity, -Infinity];

        for (const t of run) {
            for (let c = 0; c < 3; c++) {
                const v = mesh.index[t * 3 + c] * 3;

                for (let k = 0; k < 3; k++) {
                    min[k] = Math.min(min[k], p[v + k]);
                    max[k] = Math.max(max[k], p[v + k]);
                }
            }
        }

        const middle = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
        let nearest = 0;
        let best = Infinity;

        centres.forEach((at, i) => {
            // In its box first: a far part of a copy is still that copy's
            const far =
                (inside(middle, copies[i]) ? 0 : 1e12) +
                Math.hypot(
                    at[0] - middle[0],
                    at[1] - middle[1],
                    at[2] - middle[2],
                );

            if (far < best) {
                best = far;
                nearest = i;
            }
        });

        for (const t of run) {
            into[nearest].push(
                mesh.index[t * 3],
                mesh.index[t * 3 + 1],
                mesh.index[t * 3 + 2],
            );
        }
    }

    return into.map((index) => ({
        positions: mesh.positions,
        index: new Uint32Array(index),
    }));
}
