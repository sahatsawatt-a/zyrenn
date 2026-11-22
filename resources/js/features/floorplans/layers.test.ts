import { describe, expect, it } from 'vitest';
import type { Item } from '@/features/boards/model/items';
import { loadManifold } from '@/features/designs/engine/manifold';
import type { PlanShape } from './context';
import { lookOf, parkingLines } from './furniture';
import { storeyShape, wallsRound } from './geometry';
import { planLayers, planName } from './layers';
import type { Point, Wall } from './model';
import { piecesOn } from './model';

let next = 0;

const wall = (a: Point, b: Point, exterior = false): Wall => ({
    id: `w${++next}`,
    kind: 'wall',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    text: '',
    plan: {
        storey: 'ground',
        a,
        b,
        thickness: 20,
        ...(exterior ? { exterior: true } : {}),
    },
});

const label = (x: number, y: number, name: string) =>
    ({
        id: `r${++next}`,
        kind: 'room',
        x: x - 10,
        y: y - 10,
        width: 20,
        height: 20,
        rotation: 0,
        text: name,
        plan: { storey: 'ground', floor: 'tile' },
    }) as unknown as Item;

const piece = (
    id: string,
    x: number,
    y: number,
    width = 100,
    height = 100,
    text = '',
) =>
    ({
        id: `f${++next}`,
        kind: 'furniture',
        x,
        y,
        width,
        height,
        rotation: 0,
        text,
        plan: { storey: 'ground', piece: id, height: 100 },
    }) as unknown as Item;

/**
 * A 30 × 20 m warehouse with an office boxed into its corner by two inside
 * walls -- as gel0ziqchz has its offices along one side.
 */
const warehouse = () => {
    const shell = [
        wall({ x: 0, y: 0 }, { x: 3000, y: 0 }, true),
        wall({ x: 3000, y: 0 }, { x: 3000, y: 2000 }, true),
        wall({ x: 3000, y: 2000 }, { x: 0, y: 2000 }, true),
        wall({ x: 0, y: 2000 }, { x: 0, y: 0 }, true),
    ];
    const partitions = [
        wall({ x: 2400, y: 0 }, { x: 2400, y: 1000 }),
        wall({ x: 2400, y: 1000 }, { x: 3000, y: 1000 }),
    ];
    const hall = label(1000, 1000, 'Warehouse');
    const office = label(2700, 500, 'Office');

    return { shell, partitions, hall, office };
};

const shapeOf = async (items: Item[]) =>
    storeyShape(
        await loadManifold(),
        piecesOn(items as never, 'ground'),
    ) as unknown as PlanShape;

describe("a room's height", () => {
    it('takes the inside walls round it, not the building’s shell', async () => {
        const { shell, partitions, hall, office } = warehouse();
        const shape = await shapeOf([
            ...shell,
            ...partitions,
            hall,
            office,
        ] as unknown as Item[]);
        const room = shape.rooms.find((one) => one.room?.text === 'Office')!;
        const round = wallsRound(room, [...shell, ...partitions], shape.rooms);

        expect(round.map((one) => one.wall.id).sort()).toEqual(
            partitions.map((one) => one.id).sort(),
        );
        // ...each with the warehouse past it
        expect(round[0].past.map((one) => one.room?.text)).toEqual([
            'Warehouse',
        ]);
    });
});

describe("a floor plan's layers", () => {
    it('groups by zone, then room, with the walls on their own', async () => {
        const { shell, partitions, hall, office } = warehouse();
        const desk = piece('desk', 2600, 300, 140, 70);
        const rack = piece('stock-rack', 500, 500, 300, 60);
        const yard = piece('zone', -1000, 2100, 4000, 1200, 'Car park');
        const lot = piece('parking-lot', 0, 2300, 1000, 500);
        const tree = piece('tree', -800, -600, 400, 400);
        const block = piece('zone', 2300, -100, 800, 1200, 'Office block');
        const items = [
            ...shell,
            ...partitions,
            hall,
            office,
            desk,
            rack,
            yard,
            lot,
            tree,
            block,
        ] as unknown as Item[];
        const groups = planLayers(items, 'ground', await shapeOf(items));
        const titled = (title: string) =>
            groups.find((one) => one.title === title)!;

        expect(groups.map((one) => [one.title, one.depth])).toEqual([
            ['Car park', 0],
            ['Office block', 0],
            ['Office', 1],
            ['Warehouse', 0],
            ['Outside the rooms', 0],
            ['Walls, doors and windows', 0],
        ]);
        expect(titled('Office').items).toEqual([desk]);
        expect(titled('Office').pick).toBe(office.id);
        expect(titled('Warehouse').items).toEqual([rack]);
        expect(titled('Car park').items).toEqual([lot]);
        expect(titled('Outside the rooms').items).toEqual([tree]);
        expect(titled('Walls, doors and windows').items).toHaveLength(6);
    });

    it('names pieces by what they are and how big', () => {
        expect(
            planName(wall({ x: 0, y: 0 }, { x: 600, y: 0 }, true) as never),
        ).toBe('Outside wall 6.00 m');
        expect(planName(piece('parking-lot', 0, 0))).toBe('Parking lot');
        expect(planName(piece('zone', 0, 0, 10, 10, 'Yard'))).toBe(
            'Zone: Yard',
        );
    });
});

describe('a parking lot', () => {
    it('fits as many bays as its long side takes, one row or two', () => {
        // 10 × 5 m: three lines between four bays, and their ends
        const one = parkingLines(1000, 500);
        expect(one).toHaveLength(4);
        expect(one[0]).toEqual([250, 0, 250, 500]);
        // Deep enough for an aisle: a second row facing the first, six bays
        // each along 16 m
        expect(parkingLines(1600, 1300)).toHaveLength(12);
        expect(parkingLines(1600, 1200)).toHaveLength(6);
        // Taller than wide: the bays run down its long side
        expect(parkingLines(500, 1000)[0]).toEqual([0, 250, 500, 250]);
        // Its plan: the box and its lines
        expect(lookOf('parking-lot', 1000, 500)).toHaveLength(5);
    });

    it('leaves a zone out of what is built', () => {
        const items = [
            piece('zone', 0, 0, 1000, 1000),
            piece('tree', 100, 100),
        ];

        expect(
            piecesOn(items as never, 'ground').furniture.map(
                (one) => one.plan.piece,
            ),
        ).toEqual(['tree']);
    });
});
