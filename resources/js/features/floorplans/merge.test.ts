import { describe, expect, it } from 'vitest';
import { alongside, mergeWalls, overlapping } from './merge';
import type { MergeOpening, MergeWall } from './merge';
import type { OpeningPart, Point } from './model';

const wall = (
    id: string,
    a: Point,
    b: Point,
    thickness = 10,
    exterior = false,
): MergeWall => ({
    id,
    plan: {
        storey: 'ground',
        a,
        b,
        thickness,
        ...(exterior ? { exterior: true } : {}),
    },
});

const door = (id: string, on: string, at: number): MergeOpening => ({
    id,
    plan: {
        storey: 'ground',
        wall: on,
        at,
        width: 80,
        height: 200,
        sill: 0,
        style: 'single',
        hinge: 'a',
        side: 'left',
    } as OpeningPart,
});

let n = 0;
const newId = () => `new${++n}`;

// A warehouse 20 m × 10 m, outside walls 20 cm on centre lines; an office in
// its corner whose own walls were drawn along the warehouse's
const warehouse = [
    wall('north', { x: 0, y: 0 }, { x: 2000, y: 0 }, 20, true),
    wall('east', { x: 2000, y: 0 }, { x: 2000, y: 1000 }, 20, true),
    wall('south', { x: 2000, y: 1000 }, { x: 0, y: 1000 }, 20, true),
    wall('west', { x: 0, y: 1000 }, { x: 0, y: 0 }, 20, true),
];
const office = [
    wall('o-top', { x: 0, y: 0 }, { x: 400, y: 0 }),
    wall('o-right', { x: 400, y: 0 }, { x: 400, y: 300 }),
    wall('o-bottom', { x: 400, y: 300 }, { x: 0, y: 300 }),
    wall('o-left', { x: 0, y: 300 }, { x: 0, y: 0 }),
];

describe('walls lying on each other', () => {
    it('finds where one lies along another, and not two that only meet', () => {
        expect(alongside(office[0].plan, warehouse[0].plan)).toEqual({
            from: 0,
            to: 400,
        });
        expect(alongside(office[0].plan, office[1].plan)).toBeNull();
        // End to end along one line: they touch, nothing more
        expect(
            overlapping([
                wall('a', { x: 0, y: 0 }, { x: 100, y: 0 }),
                wall('b', { x: 100, y: 0 }, { x: 200, y: 0 }),
            ]),
        ).toBe(0);
        expect(overlapping([...warehouse, ...office])).toBe(2);
    });

    it('a room in a warehouse keeps the warehouse’s walls, and its doors go into them', () => {
        const merged = mergeWalls(
            [...warehouse, ...office],
            [door('d1', 'o-top', 200)],
            { newId },
        );

        expect([...merged.removed].sort()).toEqual(['o-left', 'o-top']);
        expect(merged.changed.size).toBe(0);
        // The door now in the warehouse's north wall, at the same place
        expect(merged.openings.get('d1')).toMatchObject({
            wall: 'north',
            at: 200,
            hinge: 'a',
            side: 'left',
        });
        expect(merged.merges).toBe(2);
    });

    it('carries the walls that met a wall taken away onto the kept one’s line', () => {
        // Drawn inside the warehouse's face, its top 15 cm in: the bodies overlap
        const inset = [
            wall('i-top', { x: 300, y: 12 }, { x: 700, y: 12 }),
            wall('i-right', { x: 700, y: 12 }, { x: 700, y: 312 }),
            wall('i-left', { x: 300, y: 312 }, { x: 300, y: 12 }),
        ];
        const merged = mergeWalls(
            [warehouse[0], ...inset],
            [door('d2', 'i-right', 100)],
            { newId },
        );

        expect(merged.removed.has('i-top')).toBe(true);
        expect(merged.changed.get('i-right')!.a).toEqual({ x: 700, y: 0 });
        expect(merged.changed.get('i-left')!.b).toEqual({ x: 300, y: 0 });
        // A door in a wall whose end moved stays where it was
        expect(merged.openings.get('d2')!.at).toBeCloseTo(112);
    });

    it('cuts a wall lying partly on another back to the rest, or in two', () => {
        const long = wall('long', { x: 0, y: 0 }, { x: 1000, y: 0 }, 20, true);
        const part = mergeWalls(
            [long, wall('part', { x: 600, y: 0 }, { x: 1400, y: 0 })],
            [door('d3', 'part', 600)],
            { newId },
        );

        expect(part.changed.get('part')).toMatchObject({
            a: { x: 1000, y: 0 },
            b: { x: 1400, y: 0 },
        });
        expect(part.openings.get('d3')).toMatchObject({
            wall: 'part',
            at: 200,
        });

        const middle = mergeWalls(
            [
                wall('short', { x: 400, y: 0 }, { x: 600, y: 0 }, 20, true),
                wall('through', { x: 0, y: 0 }, { x: 1000, y: 0 }),
            ],
            [door('d4', 'through', 800)],
            { newId: () => 'tail' },
        );

        expect(middle.changed.get('through')).toMatchObject({
            a: { x: 0, y: 0 },
            b: { x: 400, y: 0 },
        });
        expect(middle.added).toHaveLength(1);
        expect(middle.added[0]).toMatchObject({
            id: 'tail',
            plan: { a: { x: 600, y: 0 }, b: { x: 1000, y: 0 } },
        });
        expect(middle.openings.get('d4')).toMatchObject({
            wall: 'tail',
            at: 200,
        });
    });

    it('turns a door round when the wall kept runs the other way', () => {
        const merged = mergeWalls(
            [
                warehouse[2],
                wall('back', { x: 0, y: 1000 }, { x: 500, y: 1000 }),
            ],
            [door('d5', 'back', 100)],
            { newId },
        );

        // south runs from x 2000 to 0: the door at x 100 is 1900 along it
        expect(merged.openings.get('d5')).toMatchObject({
            wall: 'south',
            at: 1900,
            hinge: 'b',
            side: 'right',
        });
    });

    it('merges only the walls asked, or all of them', () => {
        const second = [
            wall('s-top', { x: 1000, y: 0 }, { x: 1400, y: 0 }),
            wall('s-bottom', { x: 1400, y: 1000 }, { x: 1000, y: 1000 }),
        ];
        const all = [...warehouse, ...office, ...second];

        expect(
            mergeWalls(all, [], { newId, among: new Set(['o-top']) }).removed,
        ).toEqual(new Set(['o-top']));
        // The warehouse's wall picked: whatever lies on it goes into it
        expect(
            [
                ...mergeWalls(all, [], { newId, among: new Set(['north']) })
                    .removed,
            ].sort(),
        ).toEqual(['o-top', 's-top']);
        expect(mergeWalls(all, [], { newId }).removed.size).toBe(4);
    });

    it('keeps walls already there over stronger ones put down', () => {
        const merged = mergeWalls(
            [
                wall('there', { x: 0, y: 0 }, { x: 400, y: 0 }, 10),
                wall('put', { x: 0, y: 0 }, { x: 400, y: 0 }, 20, true),
            ],
            [],
            { newId, prefer: new Set(['there']) },
        );

        expect(merged.removed).toEqual(new Set(['put']));
    });

    it('leaves the walls it may not move where they are', () => {
        const inset = [
            wall('i-top', { x: 300, y: 12 }, { x: 700, y: 12 }),
            wall('i-right', { x: 700, y: 12 }, { x: 700, y: 312 }),
        ];
        const merged = mergeWalls([warehouse[0], ...inset], [], {
            newId,
            movable: new Set(['i-top']),
        });

        expect(merged.removed.has('i-top')).toBe(true);
        expect(merged.changed.has('i-right')).toBe(false);
    });
});
