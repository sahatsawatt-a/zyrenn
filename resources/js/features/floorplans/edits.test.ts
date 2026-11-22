import { describe, expect, it } from 'vitest';
import {
    boxWalls,
    followersOf,
    moveEnd,
    moveWalls,
    openingAt,
    snapPoint,
    typedLength,
} from './edits';
import type { Point, Wall, WallPart } from './model';
import { leftOf } from './model';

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

describe('snapping a point', () => {
    const walls = [
        wall({ x: 0, y: 0 }, { x: 400, y: 0 }),
        wall({ x: 400, y: 0 }, { x: 400, y: 300 }),
    ];

    it('catches the end of a wall first', () => {
        expect(snapPoint({ x: 404, y: 3 }, walls, { reach: 10 })).toMatchObject(
            { point: { x: 400, y: 0 }, snap: 'end' },
        );
    });

    it('lands on a wall partway along, to the grid', () => {
        const snapped = snapPoint({ x: 212, y: 6 }, walls, { reach: 10 });
        expect(snapped.snap).toBe('wall');
        expect(snapped.point).toEqual({ x: 210, y: 0 });
    });

    it('keeps a line drawn on to the nearest 15° and its length to the grid', () => {
        const snapped = snapPoint({ x: 1003, y: 504 }, walls, {
            reach: 10,
            from: { x: 1000, y: 200 },
        });
        expect(snapped.snap).toBe('angle');
        expect(snapped.point.x).toBeCloseTo(1000);
        expect(snapped.point.y).toBeCloseTo(505);
    });

    it('lets go of everything when free', () => {
        expect(
            snapPoint({ x: 1003.3, y: 504.2 }, walls, { reach: 10, free: true })
                .point,
        ).toEqual({ x: 1003.3, y: 504.2 });
    });
});

describe('a typed length', () => {
    it('reads metres and centimetres', () => {
        expect(typedLength('3.2')).toBe(320);
        expect(typedLength('3,25m')).toBe(325);
        expect(typedLength('320')).toBe(320);
        expect(typedLength('45cm')).toBe(45);
        expect(typedLength('2400mm')).toBe(240);
        expect(typedLength('abc')).toBeNull();
    });
});

describe('moving walls', () => {
    it('stretches the walls joined to one that moves, and slides a T across with it', () => {
        const top = wall({ x: 0, y: 0 }, { x: 400, y: 0 });
        const right = wall({ x: 400, y: 0 }, { x: 400, y: 300 });
        const left = wall({ x: 0, y: 300 }, { x: 0, y: 0 });
        const tee = wall({ x: 200, y: 0 }, { x: 200, y: 300 }, 10);
        const walls = [top, right, left, tee];
        const moving = new Set([top.id]);
        const followers = followersOf(walls, moving);
        const start = new Map<string, WallPart>(
            walls.map((w) => [w.id, w.plan]),
        );
        // Moved down 50 and along 30: the T keeps only the 50
        const moved = moveWalls(start, moving, followers, 30, 50);

        expect(moved.get(top.id)).toMatchObject({
            a: { x: 30, y: 50 },
            b: { x: 430, y: 50 },
        });
        expect(moved.get(right.id)).toMatchObject({
            a: { x: 430, y: 50 },
            b: { x: 400, y: 300 },
        });
        expect(moved.get(left.id)).toMatchObject({
            a: { x: 0, y: 300 },
            b: { x: 30, y: 50 },
        });
        expect(moved.get(tee.id)).toMatchObject({
            a: { x: 200, y: 50 },
            b: { x: 200, y: 300 },
        });
    });

    it('moves a corner with every end that meets there', () => {
        const top = wall({ x: 0, y: 0 }, { x: 400, y: 0 });
        const right = wall({ x: 400, y: 0 }, { x: 400, y: 300 });
        const moved = moveEnd([top, right], top.id, 'b', { x: 500, y: 0 });

        expect(moved.get(top.id)?.b).toEqual({ x: 500, y: 0 });
        expect(moved.get(right.id)?.a).toEqual({ x: 500, y: 0 });
    });
});

describe('a room drawn as a box', () => {
    it('shares a wall already there instead of doubling it', () => {
        const shared = wall({ x: 400, y: 0 }, { x: 400, y: 300 });
        const sides = boxWalls({ x: 400, y: 0 }, { x: 700, y: 300 }, [shared]);

        expect(sides).toHaveLength(3);
    });
});

describe('a door put on a wall', () => {
    it('opens to the side it was put from, hinged at the nearer end', () => {
        const w = wall({ x: 0, y: 0 }, { x: 400, y: 0 });
        const n = leftOf(w.plan);
        const found = openingAt({ x: 100 + n.x * 30, y: n.y * 30 }, [w], 30);

        expect(found).toMatchObject({ at: 100, side: 'left', hinge: 'a' });
        expect(openingAt({ x: 100, y: 200 }, [w], 30)).toBeNull();
    });
});
