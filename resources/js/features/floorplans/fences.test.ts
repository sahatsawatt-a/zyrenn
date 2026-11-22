import { describe, expect, it } from 'vitest';
import { moveEnd, openingAt } from './edits';
import type { Fence, Gate, Wall } from './model';
import { builtBy, fenceRuns, phaseOf, piecesOn } from './model';

const fence = (
    id: string,
    a: [number, number],
    b: [number, number],
    style?: 'hedge',
): Fence => ({
    id,
    kind: 'fence',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    text: '',
    plan: {
        storey: 'ground',
        a: { x: a[0], y: a[1] },
        b: { x: b[0], y: b[1] },
        thickness: style === 'hedge' ? 60 : 10,
        ...(style ? { style } : {}),
    },
});

const gate = (
    id: string,
    on: string,
    at: number,
    width: number,
    style: 'sliding' | 'swing' = 'sliding',
): Gate => ({
    id,
    kind: 'gate',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    text: '',
    plan: {
        storey: 'ground',
        wall: on,
        at,
        width,
        height: 200,
        sill: 0,
        style,
        hinge: 'b',
        side: 'left',
    },
});

describe('a fence', () => {
    it('is built as runs between its gates, and its gates across the gaps', () => {
        const runs = fenceRuns(
            [fence('e1', [0, 0], [3000, 0])],
            [gate('g1', 'e1', 1000, 600)],
        );

        expect(
            runs.map((one) => [one.id, one.plan.piece, Math.round(one.width)]),
        ).toEqual([
            ['e1~0', 'fence', 700],
            // A sliding gate's frame across its 6 m gap, its motor past it
            ['g1', 'sliding-gate', 650],
            ['e1~1', 'fence', 1700],
        ]);
        // Its middle on the fence's line, as the board turns a box about its corner
        expect(runs[0].y).toBeCloseTo(-5);
    });

    it('as a hedge is built as a hedge, as tall as hedges are', () => {
        const [run] = fenceRuns([fence('e1', [0, 0], [0, 500], 'hedge')], []);

        expect(run.plan).toMatchObject({ piece: 'hedge', height: 120 });
        expect(run.rotation).toBe(90);
    });

    it('keeps its gates; a gate with no fence is gone', () => {
        const pieces = piecesOn(
            [
                fence('e1', [0, 0], [1000, 0]),
                gate('g1', 'e1', 500, 400),
                gate('g2', 'gone', 500, 400),
            ],
            'ground',
        );

        expect(pieces.gates.map((one) => one.id)).toEqual(['g1']);
        // ...and closes no room: it is not a wall
        expect(pieces.walls).toEqual([]);
    });

    it('stays joined: an end dragged takes the fence it meets with it', () => {
        const fences = [
            fence('e1', [0, 0], [1000, 0]),
            fence('e2', [1000, 0], [1000, 800]),
        ] as unknown as Wall[];
        const changed = moveEnd(fences, 'e1', 'b', { x: 1200, y: 0 });

        expect(changed.get('e1')?.b).toEqual({ x: 1200, y: 0 });
        expect(changed.get('e2')?.a).toEqual({ x: 1200, y: 0 });
    });

    it('takes a gate dropped near it', () => {
        const fences = [fence('e1', [0, 0], [1000, 0])] as unknown as Wall[];

        expect(openingAt({ x: 400, y: 30 }, fences, 60)?.wall.id).toBe('e1');
        expect(openingAt({ x: 400, y: 300 }, fences, 60)).toBeNull();
    });
});

describe('a plan built in phases', () => {
    it('stands as built by a phase: what comes later left out', () => {
        const items = [
            fence('e1', [0, 0], [1000, 0]),
            {
                ...fence('e2', [1000, 0], [1000, 800]),
                plan: { ...fence('e2', [1000, 0], [1000, 800]).plan, phase: 2 },
            },
            {
                ...gate('g1', 'e1', 500, 400),
                plan: { ...gate('g1', 'e1', 500, 400).plan, phase: 3 },
            },
        ];

        expect(items.map(phaseOf)).toEqual([1, 2, 3]);
        expect(builtBy(items, 1).map((one) => one.id)).toEqual(['e1']);
        expect(builtBy(items, 2).map((one) => one.id)).toEqual(['e1', 'e2']);
        expect(builtBy(items, null)).toHaveLength(3);
    });
});
