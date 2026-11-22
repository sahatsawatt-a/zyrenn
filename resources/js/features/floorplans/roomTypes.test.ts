import { describe, expect, it } from 'vitest';
import { loadManifold } from '@/features/designs/engine/manifold';
import { storeyShape } from './geometry';
import type { OpeningPart, PlanItem, Point, WallPart } from './model';
import { piecesOn } from './model';
import type { RoomType, TypeItem } from './roomTypes';
import {
    changedHere,
    placedRooms,
    placeRoomType,
    replaced,
    roomTypeOf,
    shapeOf,
    tagOf,
    transformItems,
    untransformItems,
} from './roomTypes';

let next = 0;
const newId = () => `n${++next}`;

const wall = (a: Point, b: Point, thickness = 10, id = newId()): PlanItem => ({
    id,
    kind: 'wall',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    text: '',
    plan: { storey: 'ground', a, b, thickness } as WallPart,
});

const box = (x: number, y: number, w: number, h: number, t = 10) => [
    wall({ x, y }, { x: x + w, y }, t),
    wall({ x: x + w, y }, { x: x + w, y: y + h }, t),
    wall({ x: x + w, y: y + h }, { x, y: y + h }, t),
    wall({ x, y: y + h }, { x, y }, t),
];

const door = (on: string, at: number): PlanItem => ({
    id: newId(),
    kind: 'door',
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
        width: 80,
        height: 200,
        sill: 0,
        style: 'single',
        hinge: 'a',
        side: 'left',
    } as OpeningPart,
});

const label = (x: number, y: number, text: string): PlanItem => ({
    id: newId(),
    kind: 'room',
    x: x - 60,
    y: y - 20,
    width: 120,
    height: 40,
    rotation: 0,
    text,
    plan: {
        storey: 'ground',
        floor: 'wood',
        use: 'bedroom',
        ceiling: 260,
    } as never,
});

const bed = (x: number, y: number): PlanItem => ({
    id: newId(),
    kind: 'furniture',
    x,
    y,
    width: 152,
    height: 198,
    rotation: 0,
    text: '',
    plan: { storey: 'ground', piece: 'bed-queen', height: 55 } as never,
});

/** A bedroom 4 × 3 m on its walls' centre lines, a door in its south wall, a bed. */
const bedroom = () => {
    const walls = box(0, 0, 400, 300);

    return [
        ...walls,
        door(walls[2].id, 200),
        label(200, 150, 'Bedroom'),
        bed(40, 40),
    ];
};

const shapes = async (items: PlanItem[]) =>
    storeyShape(await loadManifold(), piecesOn(items, 'ground')).rooms;

async function typeOf(items: PlanItem[], name = 'Bedroom'): Promise<RoomType> {
    const rooms = await shapes(items);
    const shape = rooms.find((room) => room.room?.text === name)!;
    const made = roomTypeOf(shape, items, 'ground')!;

    return {
        ref_id: 'bed1',
        name,
        revision: 1,
        preview: null,
        shared: false,
        can_change: true,
        ...made,
    };
}

const kinds = (items: { kind: string }[]) =>
    items
        .map((item) => item.kind)
        .sort()
        .join(',');

describe('room types', () => {
    it('keeps a room as its walls cut to it, its door, its bed and its name, at 0,0', async () => {
        const type = await typeOf(bedroom());

        expect(type.width).toBe(400);
        expect(type.height).toBe(300);
        expect(kinds(type.items)).toBe(
            'door,furniture,room,wall,wall,wall,wall',
        );

        const walls = type.items.filter((item) => item.kind === 'wall');
        const ends = walls.flatMap(
            (one) => [one.plan.a, one.plan.b] as Point[],
        );
        expect(ends).toContainEqual({ x: 0, y: 0 });
        expect(ends).toContainEqual({ x: 400, y: 300 });
        expect(
            walls.every(
                (one) => one.plan.thickness === 10 && !('storey' in one.plan),
            ),
        ).toBe(true);

        // The door in the south wall's part, 2 m along from x 0
        const gap = type.items.find((item) => item.kind === 'door')!;
        const host = walls.find((one) => one.id === gap.plan.wall)!
            .plan as unknown as WallPart;
        const fromA = gap.plan.at as number;
        const x = host.a.x + ((host.b.x - host.a.x) / 400) * fromA;
        expect(host.a.y).toBe(300);
        expect(x).toBeCloseTo(200);

        const name = type.items.find((item) => item.kind === 'room')!;
        expect(name.text).toBe('Bedroom');
        expect(name.plan).toEqual({
            floor: 'wood',
            use: 'bedroom',
            ceiling: 260,
        });
    });

    it('cuts a wall it shares with the next room to its own length, at its thickness', async () => {
        // A hall's outside wall runs along the bedroom's north side and on past it
        const items = [
            ...bedroom(),
            wall({ x: 400, y: 0 }, { x: 900, y: 0 }, 10),
            wall({ x: 900, y: 0 }, { x: 900, y: 300 }, 10),
            wall({ x: 900, y: 300 }, { x: 400, y: 300 }, 10),
        ];
        const type = await typeOf(items);

        expect(type.width).toBe(400);
        expect(type.items.filter((item) => item.kind === 'wall')).toHaveLength(
            4,
        );
    });

    it('turns and flips a type, and back', async () => {
        const type = await typeOf(bedroom());
        const turned = transformItems(type.items, 400, 300, 90, true);

        expect([turned.width, turned.height]).toEqual([300, 400]);

        // The bed: flipped, it is drawn from its far corner, turned
        const bedNow = turned.items.find((item) => item.kind === 'furniture')!;
        expect(bedNow.rotation).toBe(90);

        const back = untransformItems(turned.items, 300, 400, 90, true);
        const strip = (items: TypeItem[]) =>
            items.map((item) => ({
                ...item,
                x: Math.round(item.x),
                y: Math.round(item.y),
                rotation: Math.round(item.rotation) % 360,
            }));
        expect(strip(back.items)).toEqual(strip(type.items));
    });

    it('puts a type down beside a room, sharing the wall between them', async () => {
        const type = await typeOf(bedroom());
        const hall = box(400, 0, 500, 300);
        const placed = placeRoomType(
            type,
            {
                at: { x: 900, y: 0 },
                turn: 0,
                flip: false,
                follow: true,
                storey: 'ground',
                of: 'room1',
            },
            hall.map((one) => ({ id: one.id, plan: one.plan as WallPart })),
            newId,
        );

        // Its west wall is the hall's east one: three walls of its own
        expect(placed.filter((item) => item.kind === 'wall')).toHaveLength(3);
        expect(
            placed.every(
                (item) => tagOf(item)?.of === 'room1' && tagOf(item)?.follow,
            ),
        ).toBe(true);
        expect(
            placed.every(
                (item) => (item.plan as { storey: string }).storey === 'ground',
            ),
        ).toBe(true);

        const shape = (await shapes([...hall, ...placed])).find(
            (room) => room.room?.text === 'Bedroom',
        );
        expect(shape?.area).toBeCloseTo(390 * 290);
    });

    it('a door in a shared wall goes into the wall kept', async () => {
        const type = await typeOf(bedroom());
        // Turned half round, its door's wall is the north one, on the hall's south wall
        const hall = box(0, -300, 400, 300);
        const placed = placeRoomType(
            type,
            {
                at: { x: 0, y: 0 },
                turn: 180,
                flip: false,
                follow: true,
                storey: 'ground',
                of: 'room2',
            },
            hall.map((one) => ({ id: one.id, plan: one.plan as WallPart })),
            newId,
        );
        const gap = placed.find((item) => item.kind === 'door')!;

        expect((gap.plan as OpeningPart).wall).toBe(hall[2].id);
        expect((gap.plan as OpeningPart).at).toBeCloseTo(200);
    });

    it('puts a following room down again where it has been moved, and says when it was changed by hand', async () => {
        const type = await typeOf(bedroom());
        const first = placeRoomType(
            type,
            {
                at: { x: 1000, y: 0 },
                turn: 0,
                flip: false,
                follow: true,
                storey: 'ground',
                of: 'room3',
            },
            [],
            newId,
        );
        const rooms = await shapes(first);
        const placed = placedRooms(first).get('room3')!;

        expect(changedHere(first, 'room3', type, shapeOf(rooms, placed))).toBe(
            false,
        );

        // Moved half a metre east, all of it
        const moved = first.map((item) =>
            item.kind === 'wall'
                ? {
                      ...item,
                      plan: {
                          ...(item.plan as WallPart),
                          a: {
                              x: (item.plan as WallPart).a.x + 50,
                              y: (item.plan as WallPart).a.y,
                          },
                          b: {
                              x: (item.plan as WallPart).b.x + 50,
                              y: (item.plan as WallPart).b.y,
                          },
                      },
                  }
                : { ...item, x: item.x + 50 },
        );
        expect(changedHere(moved, 'room3', type, null)).toBe(false);

        // The type updated: a wardrobe added. It goes in where the room is now
        const updated: RoomType = {
            ...type,
            revision: 2,
            items: [
                ...type.items,
                {
                    id: 'p9',
                    kind: 'furniture',
                    x: 300,
                    y: 20,
                    width: 60,
                    height: 120,
                    rotation: 0,
                    text: '',
                    plan: { piece: 'wardrobe', height: 200 },
                },
            ],
        };
        const again = replaced(moved, 'room3', updated, {}, newId)!;
        const wardrobe = again.add.find(
            (item) => (item.plan as { piece?: string }).piece === 'wardrobe',
        )!;

        expect(again.remove).toHaveLength(first.length);
        expect([wardrobe.x, wardrobe.y]).toEqual([1350, 20]);
        expect(again.add.every((item) => tagOf(item)?.rev === 2)).toBe(true);

        // The bed pushed aside by hand: changed here
        const pushed = moved.map((item) =>
            item.kind === 'furniture' ? { ...item, x: item.x + 80 } : item,
        );
        expect(changedHere(pushed, 'room3', type, null)).toBe(true);
    });

    it('turns a room about its middle, and makes a copy of one following its type', async () => {
        const type = await typeOf(bedroom());
        const first = placeRoomType(
            type,
            {
                at: { x: 0, y: 0 },
                turn: 0,
                flip: false,
                follow: true,
                storey: 'ground',
                of: 'room4',
            },
            [],
            newId,
        );
        const turned = replaced(
            first,
            'room4',
            type,
            { turn: 90, follow: false },
            newId,
        )!;
        const tag = tagOf(turned.add[0])!;

        expect(tag).toMatchObject({
            turn: 90,
            follow: false,
            at: { x: 50, y: -50 },
        });
    });

    it('a following room put down again takes back the doors of rooms that shared its walls', async () => {
        const type = await typeOf(bedroom());
        const mine = placeRoomType(
            type,
            {
                at: { x: 0, y: 0 },
                turn: 0,
                flip: false,
                follow: true,
                storey: 'ground',
                of: 'room5',
            },
            [],
            newId,
        );
        const east = mine.find(
            (item) =>
                item.kind === 'wall' &&
                (item.plan as WallPart).a.x === 400 &&
                (item.plan as WallPart).b.x === 400,
        )!;
        // A neighbour's door, put into my east wall when it was drawn
        const theirs = door(east.id, 150);
        const items = [...mine, ...box(400, 0, 300, 300).slice(0, 3), theirs];
        const again = replaced(items, 'room5', type, {}, newId)!;
        const moved = again.openings.get(theirs.id)!;
        const host = again.add.find((item) => item.id === moved.wall)!;

        expect(host).toBeDefined();
        expect((host.plan as WallPart).a.x).toBe(400);
        expect(moved.at).toBeCloseTo(150);
    });
});

// The same cases the server's RoomTypes is held to (FloorPlanRoomTypesTest)
describe('room types put down, as the server puts them', () => {
    it('agrees with the shared cases', async () => {
        const { cases } = (
            await import('../../../../tests/fixtures/room-type-placements.json')
        ).default as unknown as {
            cases: {
                name: string;
                type: RoomType;
                walls?: Record<string, WallPart>;
                place?: never;
                items?: PlanItem[];
                replace?: { of: string; change: never };
                expected: unknown;
            }[];
        };

        for (const one of cases) {
            let n = 0;
            const ids = () => `n${++n}`;
            const got = one.place
                ? placeRoomType(
                      one.type,
                      one.place,
                      Object.entries(one.walls ?? {}).map(([id, plan]) => ({
                          id,
                          plan,
                      })),
                      ids,
                  )
                : replaced(
                      one.items!,
                      one.replace!.of,
                      one.type,
                      one.replace!.change,
                      ids,
                  );
            const plain = JSON.parse(
                JSON.stringify(got, (_k, v) =>
                    v instanceof Map ? Object.fromEntries(v) : v,
                ),
            );

            expect(plain, one.name).toEqual(one.expected);
        }
    });
});
