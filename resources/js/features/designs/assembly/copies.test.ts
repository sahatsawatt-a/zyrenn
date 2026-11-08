import { describe, expect, it } from 'vitest';
import type { MeshData } from '../engine/build';
import { boxOf, copyBoxes, joinedRuns, splitCopies } from './copies';
import type { Box } from './steps';

/** A unit cube's triangles at a place, its corners numbered from `first`. */
const cube = (at: [number, number, number], first = 0) => {
    const positions: number[] = [];

    for (let i = 0; i < 8; i++) {
        positions.push(
            at[0] + (i & 1),
            at[1] + ((i >> 1) & 1),
            at[2] + ((i >> 2) & 1),
        );
    }

    const faces = [
        [0, 2, 1],
        [1, 2, 3],
        [4, 5, 6],
        [5, 7, 6],
        [0, 1, 4],
        [1, 5, 4],
        [2, 6, 3],
        [3, 6, 7],
        [0, 4, 2],
        [2, 4, 6],
        [1, 3, 5],
        [3, 7, 5],
    ];

    return { positions, index: faces.flat().map((v) => v + first) };
};

const joined = (...cubes: [number, number, number][]): MeshData => {
    const made = cubes.map((at, i) => cube(at, i * 8));

    return {
        positions: new Float32Array(made.flatMap((c) => c.positions)),
        index: new Uint32Array(made.flatMap((c) => c.index)),
    };
};

describe('a part’s copies told apart', () => {
    it('places copies as build does: repeats about the part, then mirrors', () => {
        const one: Box = { min: [9, 1, 0], max: [11, 3, 2] };
        const boxes = copyBoxes(one, {
            repeat: [{ count: 2, every: 10, along: 'x' }],
            mirror: ['y'],
        });

        expect(boxes.map((b) => b.min)).toEqual([
            [4, 1, 0],
            [14, 1, 0],
            [4, -3, 0],
            [14, -3, 0],
        ]);
    });

    it('finds the runs of joined triangles', () => {
        expect(joinedRuns(joined([0, 0, 0], [5, 0, 0]).index)).toHaveLength(2);
    });

    it('gives each run to the copy it is in', () => {
        const mesh = joined([5, 0, 0], [-6, 0, 0]);
        const [right, left] = splitCopies(mesh, [
            { min: [5, 0, 0], max: [6, 1, 1] },
            { min: [-6, 0, 0], max: [-5, 1, 1] },
        ]);

        expect(boxOf(right)!.min[0]).toBe(5);
        expect(boxOf(left)!.min[0]).toBe(-6);
        expect(right.index.length).toBe(36);
    });

    it('keeps one copy whole', () => {
        const mesh = joined([0, 0, 0]);

        expect(splitCopies(mesh, [{ min: [0, 0, 0], max: [1, 1, 1] }])).toEqual(
            [mesh],
        );
    });
});
