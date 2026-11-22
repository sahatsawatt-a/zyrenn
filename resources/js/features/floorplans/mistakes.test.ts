import { describe, expect, it } from 'vitest';
import { findMistakes } from './mistakes';
import type { PlanItem, PlanSettings, Point } from './model';
import { PLAN_DEFAULTS } from './model';

const base = { x: 0, y: 0, width: 0, height: 0, rotation: 0, text: '' };
let next = 0;

const wall = (
    a: Point,
    b: Point,
    thickness = 20,
    storey = 'ground',
): PlanItem => ({
    ...base,
    id: `w${++next}`,
    kind: 'wall',
    plan: { storey, a, b, thickness, exterior: thickness >= 20 },
});

const door = (
    on: PlanItem,
    at: number,
    width: number,
    extra: Record<string, unknown> = {},
): PlanItem => ({
    ...base,
    id: `d${++next}`,
    kind: 'door',
    plan: {
        storey: 'ground',
        wall: on.id,
        at,
        width,
        height: 205,
        sill: 0,
        style: 'single',
        hinge: 'a',
        side: 'left',
        ...extra,
    },
});

/** A 10 × 6 m box, centre lines on its edges. */
const box = (storey = 'ground'): PlanItem[] => [
    wall({ x: 0, y: 0 }, { x: 1000, y: 0 }, 20, storey),
    wall({ x: 1000, y: 0 }, { x: 1000, y: 600 }, 20, storey),
    wall({ x: 1000, y: 600 }, { x: 0, y: 600 }, 20, storey),
    wall({ x: 0, y: 600 }, { x: 0, y: 0 }, 20, storey),
];

const SETTINGS: PlanSettings = {
    ...PLAN_DEFAULTS,
    storeys: [
        { id: 'ground', name: 'Ground floor', elevation: 0, height: 300 },
        { id: 'upper', name: 'Upper floor', elevation: 300, height: 300 },
    ],
};

const texts = (items: PlanItem[]) =>
    findMistakes(items, SETTINGS, 'ground').map((one) => one.text);

describe('mistakes in a drawing', () => {
    it('finds none in a box with a door and a wall meeting beside it', () => {
        const walls = box();
        // An inside wall meeting the front wall 10 cm clear of the door
        const inner = wall({ x: 500, y: 0 }, { x: 500, y: 600 }, 10);

        expect(
            texts([
                ...walls,
                inner,
                door(walls[0], 300, 90),
                door(inner, 300, 80),
            ]),
        ).toEqual([]);
    });

    it('finds two walls on each other, and the gate one of them stands in', () => {
        const walls = box();
        // The front drawn again, a little askew, as a copied warehouse had it:
        // on the first wall from where they come within their thicknesses
        const askew = wall({ x: 25, y: -20 }, { x: 995, y: 0 }, 10);
        const gate = door(walls[0], 500, 400, { style: 'roller', height: 280 });
        const found = findMistakes([...walls, askew, gate], SETTINGS, 'ground');

        expect(found.map((one) => one.text)).toEqual([
            'Two walls lie on each other for 6.31 m: merge them into one.',
            'The 4.00 m roller shutter has a wall standing in it.',
        ]);
        // The one to take away is the one holding nothing
        expect(found[0].id).toBe(askew.id);
        expect(found[1].id).toBe(gate.id);
    });

    it('finds doors over each other, and a door taller than its wall', () => {
        const walls = box();

        expect(
            texts([
                ...walls,
                door(walls[0], 300, 90),
                door(walls[0], 350, 90),
                door(walls[1], 300, 200, { height: 380, style: 'roller' }),
            ]),
        ).toEqual([
            'The 90 cm door and the 90 cm door overlap in one wall.',
            'The 2.00 m roller shutter reaches 3.80 m up, its wall only 3.00 m: make it lower or the storey taller.',
        ]);
        // A window over a door, not overlapping up the wall, is fine
        expect(
            texts([
                ...walls,
                door(walls[0], 300, 90),
                {
                    ...base,
                    id: 'high',
                    kind: 'window',
                    plan: {
                        storey: 'ground',
                        wall: walls[0].id,
                        at: 300,
                        width: 90,
                        height: 40,
                        sill: 220,
                        style: 'fixed',
                        hinge: 'a',
                        side: 'left',
                    },
                },
            ]),
        ).toEqual([]);
    });

    it('finds a door kept past the end of its wall', () => {
        const walls = box();

        expect(texts([...walls, door(walls[0], -300, 90)])).toEqual([
            "The 90 cm door is placed past its wall's end: move it along, or take it away.",
        ]);
    });

    it('finds furniture through a column cast in a wall, or pushed into a wall', () => {
        const walls = box();
        // Three columns along the front: at 0, 5 and 10 m
        const front = {
            ...walls[0],
            plan: { ...(walls[0].plan as object), piers: 3 },
        } as PlanItem;
        const desk = (x: number, y: number): PlanItem => ({
            ...base,
            id: `f${++next}`,
            kind: 'furniture',
            x,
            y,
            width: 200,
            height: 60,
            plan: { storey: 'ground', piece: 'monitor-wall', height: 190 },
        });

        // Against the wall's inside face, over the middle column
        expect(texts([front, ...walls.slice(1), desk(400, 10)])).toEqual([
            'The monitor wall stands where a column is cast in the wall: move it along.',
        ]);
        // Clear of the columns, against the face: fine
        expect(texts([front, ...walls.slice(1), desk(150, 10)])).toEqual([]);
        // 20 cm into the side wall
        expect(texts([...walls, desk(800, 300)])).toEqual([
            'The monitor wall is pushed into a wall.',
        ]);
    });

    it('finds a stair running into a lift, and one coming up into a wall', () => {
        const walls = box();
        // 4.6 m long, 1.2 m wide, climbing east from x 1 m along the front
        const stair: PlanItem = {
            ...base,
            id: 'stair',
            kind: 'stair',
            x: 100,
            y: 20,
            width: 460,
            height: 120,
            plan: { storey: 'ground', to: 'upper' },
        };
        const lift: PlanItem = {
            ...base,
            id: 'lift',
            kind: 'furniture',
            x: 520,
            y: 20,
            width: 300,
            height: 300,
            plan: { storey: 'ground', piece: 'goods-lift', height: 400 },
        };
        const upstairs = wall(
            { x: 580, y: 0 },
            { x: 580, y: 600 },
            10,
            'upper',
        );

        expect(texts([...walls, stair])).toEqual([]);
        expect(texts([...walls, stair, lift])).toEqual([
            'The stair runs into the goods lift.',
        ]);
        expect(texts([...walls, stair, upstairs])).toEqual([
            'The stair comes up into a wall on the floor above: turn it, or move it.',
        ]);
        const upperStair: PlanItem = {
            ...stair,
            id: 'stair-upper',
            plan: { storey: 'upper', to: 'roof' },
        };
        expect(texts([...walls, stair, upperStair])).toEqual([
            'The stair sits directly under the stair on the floor above: offset them into a switchback core so users can walk between floors.',
        ]);
        // A mark painted on the floor is not in its way
        expect(
            texts([
                ...walls,
                stair,
                {
                    ...lift,
                    plan: { storey: 'ground', piece: 'floor-zone', height: 1 },
                },
            ]),
        ).toEqual([]);
    });

    it('finds furniture overlapping furniture and furniture in doorways', () => {
        const walls = box();
        const mainDoor = door(walls[0], 500, 100);
        const car1 = {
            ...base,
            id: 'c1',
            kind: 'furniture',
            x: 200,
            y: 200,
            width: 180,
            height: 460,
            plan: { storey: 'ground', piece: 'car' },
        };
        const car2 = {
            ...base,
            id: 'c2',
            kind: 'furniture',
            x: 220,
            y: 220,
            width: 180,
            height: 460,
            plan: { storey: 'ground', piece: 'car' },
        };
        const blockingShoeCabinet = {
            ...base,
            id: 'sc1',
            kind: 'furniture',
            x: 460,
            y: 5,
            width: 80,
            height: 35,
            plan: { storey: 'ground', piece: 'shoe-cabinet' },
        };

        expect(texts([...walls, mainDoor, car1, car2])).toEqual([
            'The car and the car overlap.',
        ]);
        expect(texts([...walls, mainDoor, blockingShoeCabinet])).toEqual([
            'The shoe cabinet stands in a doorway.',
        ]);
    });

    it('validates bar stool orientation at bar counter and new catalogue assets', () => {
        const counter = {
            ...base,
            id: 'bar1',
            kind: 'furniture',
            x: 400,
            y: 400,
            width: 200,
            height: 60,
            rotation: 0,
            plan: { storey: 'ground', piece: 'bar-counter' },
        };
        const stoolFacingCounter = {
            ...base,
            id: 'stool1',
            kind: 'furniture',
            x: 477,
            y: 490,
            width: 45,
            height: 45,
            rotation: 180,
            plan: { storey: 'ground', piece: 'bar-stool' },
        };
        const stoolFacingAway = {
            ...base,
            id: 'stool2',
            kind: 'furniture',
            x: 477,
            y: 490,
            width: 45,
            height: 45,
            rotation: 0,
            plan: { storey: 'ground', piece: 'bar-stool' },
        };

        expect(texts([counter, stoolFacingCounter])).toEqual([]);
        expect(texts([counter, stoolFacingAway])).toEqual([
            'The bar stool faces away from the bar counter: turn it round.',
        ]);

        // A tall wardrobe blocking a window
        const walls = box();
        const win = {
            ...base,
            id: 'win1',
            kind: 'window',
            plan: {
                storey: 'ground',
                wall: walls[0].id,
                at: 500,
                width: 120,
                height: 120,
                sill: 90,
            },
        };
        const blockingWardrobe = {
            ...base,
            id: 'ward1',
            kind: 'furniture',
            x: 440,
            y: 5,
            width: 120,
            height: 60,
            plan: { storey: 'ground', piece: 'wardrobe', height: 200 },
        };
        expect(texts([...walls, win, blockingWardrobe])).toEqual([
            'The wardrobe blocks a window.',
        ]);
    });
});
