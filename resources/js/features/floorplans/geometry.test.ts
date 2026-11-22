import { describe, expect, it } from 'vitest';
import { loadManifold } from '@/features/designs/engine/manifold';
import { area, storeyShape, wallOutlines } from './geometry';
import type { Point, Wall } from './model';
import { piecesOn } from './model';

let next = 0;

const wall = (a: Point, b: Point, thickness = 20): Wall => ({
    id: `w${++next}`,
    kind: 'wall',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    rotation: 0,
    text: '',
    plan: { storey: 'ground', a, b, thickness },
});

/** Four walls round a box, centre lines on its edges. */
const box = (x: number, y: number, w: number, h: number, t = 20): Wall[] => [
    wall({ x, y }, { x: x + w, y }, t),
    wall({ x: x + w, y }, { x: x + w, y: y + h }, t),
    wall({ x: x + w, y: y + h }, { x, y: y + h }, t),
    wall({ x, y: y + h }, { x, y }, t),
];

const room = (x: number, y: number, name: string) => ({
    id: `r${++next}`,
    kind: 'room',
    x: x - 10,
    y: y - 10,
    width: 20,
    height: 20,
    rotation: 0,
    text: name,
    plan: { storey: 'ground', floor: 'tile' as const },
});

describe('a storey made into shapes', () => {
    it('closes four walls into one room as big as between their faces', async () => {
        const wasm = await loadManifold();
        const shape = storeyShape(
            wasm,
            piecesOn(box(0, 0, 400, 300), 'ground'),
        );

        expect(shape.rooms).toHaveLength(1);
        // 4 × 3 m on centre lines, walls 20 cm: 3.8 × 2.8 m inside
        expect(shape.rooms[0].area).toBeCloseTo(380 * 280, 0);
        // ...and 4.2 × 3.2 m outside
        expect(shape.gross).toBeCloseTo(420 * 320, 0);
    });

    it('mitres a corner so its outside is square and whole', () => {
        const outlines = wallOutlines(box(0, 0, 400, 300));
        const top = outlines.get([...outlines.keys()][0])!;
        const xs = top.map((p) => p.x);
        const ys = top.map((p) => p.y);

        // The top wall reaches the outside corners at x = -10 and 410
        expect(Math.min(...xs)).toBeCloseTo(-10);
        expect(Math.max(...xs)).toBeCloseTo(410);
        expect(Math.min(...ys)).toBeCloseTo(-10);
    });

    it('leaves a block of walls standing free in a hall out of its floor', async () => {
        const wasm = await loadManifold();
        // A 10 × 8 m hall; in its middle a 2 × 2 m store, aisles all round it
        const items = [
            ...box(0, 0, 1000, 800),
            ...box(400, 300, 200, 200, 10),
            room(150, 150, 'Hall'),
            room(500, 400, 'Store'),
        ];
        const shape = storeyShape(wasm, piecesOn(items, 'ground'));
        const hall = shape.rooms.find((r) => r.room?.text === 'Hall')!;
        const store = shape.rooms.find((r) => r.room?.text === 'Store')!;

        // Each named in its own space, not the store's name in the hall's
        expect(hall.labels.map((r) => r.text)).toEqual(['Hall']);
        expect(store.labels.map((r) => r.text)).toEqual(['Store']);
        // The hall's floor: inside its walls (9.8 × 7.8 m) less the store's outside (2.1 × 2.1 m)
        expect(hall.islands).toHaveLength(1);
        expect(hall.area).toBeCloseTo(980 * 780 - 210 * 210, 0);
        expect(store.area).toBeCloseTo(190 * 190, 0);
        // The house's outside is the hall's walls alone
        expect(shape.footprint).toHaveLength(1);
        expect(shape.gross).toBeCloseTo(1020 * 820, 0);
    });

    it('splits a room in two with a wall that stops on the others in a T', async () => {
        const wasm = await loadManifold();
        const walls = [
            ...box(0, 0, 600, 400),
            wall({ x: 300, y: 0 }, { x: 300, y: 400 }, 10),
        ];
        const items = [
            ...walls,
            room(150, 200, 'Bedroom'),
            room(450, 200, 'Study'),
        ];
        const shape = storeyShape(wasm, piecesOn(items, 'ground'));

        expect(shape.rooms).toHaveLength(2);
        // Each: from the outside wall's face (10) to the inside wall's (295)
        const areas = shape.rooms.map((r) => r.area).sort((m, n) => m - n);
        expect(areas[0]).toBeCloseTo(285 * 380, 0);
        expect(areas[1]).toBeCloseTo(285 * 380, 0);
        expect(
            shape.rooms
                .map((r) => r.room?.text ?? '')
                .sort((m, n) => m.localeCompare(n)),
        ).toEqual(['Bedroom', 'Study']);
    });

    it('takes a wall drawn to the face of another as a T as well', async () => {
        const wasm = await loadManifold();
        // Stopping at y = 10, the inside face of the top wall
        const walls = [
            ...box(0, 0, 600, 400),
            wall({ x: 300, y: 10 }, { x: 300, y: 390 }, 10),
        ];
        const shape = storeyShape(wasm, piecesOn(walls, 'ground'));

        expect(shape.rooms).toHaveLength(2);
    });

    it('leaves a room open where its walls do not close', async () => {
        const wasm = await loadManifold();
        const walls = box(0, 0, 400, 300).slice(0, 3);
        const shape = storeyShape(wasm, piecesOn(walls, 'ground'));

        expect(shape.rooms).toHaveLength(0);
    });

    it('joins walls meeting at an angle that is not square', async () => {
        const wasm = await loadManifold();
        // A triangle of walls
        const walls = [
            wall({ x: 0, y: 0 }, { x: 600, y: 0 }),
            wall({ x: 600, y: 0 }, { x: 300, y: 500 }),
            wall({ x: 300, y: 500 }, { x: 0, y: 0 }),
        ];
        const shape = storeyShape(wasm, piecesOn(walls, 'ground'));

        expect(shape.rooms).toHaveLength(1);
        expect(shape.solid.length).toBe(2);
        expect(area(shape.rooms[0].outline)).toBeLessThan((600 * 500) / 2);
    });

    it('meets three walls at one point with no gap', async () => {
        const wasm = await loadManifold();
        // A + shape's three arms out of the middle
        const walls = [
            wall({ x: 0, y: 0 }, { x: 300, y: 0 }),
            wall({ x: 0, y: 0 }, { x: -300, y: 0 }),
            wall({ x: 0, y: 0 }, { x: 0, y: 300 }),
        ];
        const shape = storeyShape(wasm, piecesOn(walls, 'ground'));

        expect(shape.solid).toHaveLength(1);
        expect(shape.footprint).toHaveLength(1);
        // 6.2 m long (with its ends' halves... no: free ends are square at the
        // centre line's ends) by 20 cm, plus 3 m less 10 cm down by 20 cm
        expect(shape.gross).toBeCloseTo(600 * 20 + 290 * 20, -1);
    });
});

describe('columns cast in a wall', () => {
    it('are spaced evenly from end to end, hidden outside and proud inside', async () => {
        const { insideOf, piersOf } = await import('./geometry');
        // The front of a 30 × 50 m building, inside to the north (up: y < 0)
        const front = {
            storey: 'ground',
            a: { x: 0, y: 0 },
            b: { x: 3000, y: 0 },
            thickness: 20,
            piers: 6,
        };
        const room = [
            { x: 10, y: -10 },
            { x: 2990, y: -10 },
            { x: 2990, y: -4990 },
            { x: 10, y: -4990 },
        ];
        const side = insideOf(front, [room]);
        const piers = piersOf(front, side);
        const middles = piers.map((pier) => (pier[0].x + pier[1].x) / 2);

        expect(piers).toHaveLength(6);
        // The end ones kept inside the side walls, the rest evenly between
        expect(middles[0]).toBeCloseTo(10);
        expect(middles[5]).toBeCloseTo(2990);
        const gaps = middles.slice(1).map((x, i) => x - middles[i]);
        gaps.forEach((gap) => expect(gap).toBeCloseTo(596));

        const ys = piers[2].map((p) => p.y);
        // 5 cm in from the outside face (y 10), 10 cm proud of the inside (y -10)
        expect(Math.max(...ys)).toBeCloseTo(5);
        expect(Math.min(...ys)).toBeCloseTo(-20);
    });
});
