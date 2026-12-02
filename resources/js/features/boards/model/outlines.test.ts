import { describe, expect, it } from 'vitest';
import { parsePath, pathBounds } from '../pen/pathData';
import { hydrate } from './items';
import type { Item } from './items';
import {
    fadeSlice,
    itemOutline,
    outlinable,
    piecesOf,
    placementOf,
    shapeOpsFor,
} from './outlines';

const item = (kind: Item['kind'], more: Partial<Item> = {}) =>
    hydrate({
        id: 'a',
        kind,
        x: 100,
        y: 50,
        width: 200,
        height: 100,
        ...more,
    } as Item);

describe('itemOutline', () => {
    it('draws a rectangle where it is, as big as it is', () => {
        const box = pathBounds(itemOutline(item('rect'))!);

        expect(box).toMatchObject({ x: 100, y: 50, width: 200, height: 100 });
    });

    it('gives an ellipse, a star and a triangle their own shapes in the box', () => {
        for (const kind of [
            'ellipse',
            'triangle',
            'diamond',
            'hexagon',
        ] as const) {
            const box = pathBounds(itemOutline(item(kind))!);

            expect(box.x).toBeCloseTo(100, 0);
            expect(box.width).toBeCloseTo(200, 0);
            expect(box.height).toBeCloseTo(100, 0);
        }

        // A star stays round, in the middle of a wide box
        const star = pathBounds(itemOutline(item('star'))!);

        expect(star.width).toBeLessThan(110);
        expect(star.x + star.width / 2).toBeCloseTo(200, 0);
    });

    it('scales a path from its own box to the item', () => {
        const path = item('path', {
            d: 'M0 0 L10 0 L10 10 Z',
            viewWidth: 10,
            viewHeight: 10,
        });

        expect(pathBounds(itemOutline(path)!)).toMatchObject({
            x: 100,
            y: 50,
            width: 200,
            height: 100,
        });
    });

    it('turns about the corner, as Konva does', () => {
        // A quarter turn clockwise: the box hangs down-left of its corner
        const box = pathBounds(
            itemOutline(item('rect', { rotation: 90, radius: 0 }))!,
        );

        expect(box.x).toBeCloseTo(0, 0);
        expect(box.y).toBeCloseTo(50, 0);
        expect(box.width).toBeCloseTo(100, 0);
        expect(box.height).toBeCloseTo(200, 0);
    });

    it('leans about its middle, as a slanted item is drawn', () => {
        const [, , c, , e] = placementOf(item('rect', { slant: 45 }));

        // The top moves right by half the height, the foot left
        expect(c).toBeCloseTo(-1);
        expect(e).toBeCloseTo(150);

        const box = pathBounds(
            itemOutline(item('rect', { slant: 45, radius: 0 }))!,
        );

        expect(box.x).toBeCloseTo(50, 0);
        expect(box.width).toBeCloseTo(300, 0);
    });

    it('has nothing to give for pictures, slides and lines', () => {
        for (const kind of [
            'image',
            'frame',
            'arrow',
            'text',
            'draw',
        ] as const) {
            expect(outlinable(item(kind))).toBe(false);
            expect(itemOutline(item(kind))).toBeNull();
        }

        expect(outlinable(item('cloud'))).toBe(true);
    });
});

describe('piecesOf', () => {
    const square = (x: number, y: number, size: number, back = false) =>
        back
            ? `M${x} ${y} L${x} ${y + size} L${x + size} ${y + size} L${x + size} ${y} Z`
            : `M${x} ${y} L${x + size} ${y} L${x + size} ${y + size} L${x} ${y + size} Z`;

    it('gives each separate outline as a piece of its own', () => {
        const pieces = piecesOf(
            parsePath(
                `${square(0, 0, 10)} ${square(20, 0, 10)} ${square(40, 0, 10)}`,
            ),
        );

        expect(pieces).toHaveLength(3);
        expect(pathBounds(pieces[1])).toMatchObject({ x: 20, width: 10 });
    });

    it('keeps a hole with the shape it is cut in, and an island in it apart', () => {
        // An O, with a dot in its middle, and a box beside it
        const pieces = piecesOf(
            parsePath(
                `${square(0, 0, 30)} ${square(5, 5, 20, true)} ${square(12, 12, 6)} ${square(40, 0, 10)}`,
            ),
        );

        expect(pieces).toHaveLength(3);
        expect(pieces[0].filter((s) => s.type === 'M')).toHaveLength(2);
    });

    it('offers breaking apart only for a path of more than one piece', () => {
        const path = (d: string) =>
            item('path', { d, viewWidth: 50, viewHeight: 10 });

        expect(
            shapeOpsFor([path(`${square(0, 0, 10)} ${square(20, 0, 10)}`)])
                .splittable,
        ).toBe(true);
        expect(
            shapeOpsFor([path(`${square(0, 0, 30)} ${square(5, 5, 20, true)}`)])
                .splittable,
        ).toBe(false);
        expect(shapeOpsFor([item('rect')]).splittable).toBe(false);
    });
});

describe('fadeSlice', () => {
    const stops = [
        { at: 0, color: '#000000' },
        { at: 1, color: '#ffffff' },
    ];
    const whole = { x: 0, y: 0, width: 100, height: 100 };

    it('gives a piece the part of a top-to-bottom fade it lies across', () => {
        const top = fadeSlice(stops, 180, whole, {
            x: 0,
            y: 0,
            width: 40,
            height: 50,
        });
        const bottom = fadeSlice(stops, 180, whole, {
            x: 60,
            y: 50,
            width: 40,
            height: 50,
        });

        expect(top).toEqual([
            { at: 0, color: '#000000' },
            { at: 1, color: '#808080' },
        ]);
        expect(bottom[0].color).toBe('#808080');
        expect(bottom[bottom.length - 1].color).toBe('#ffffff');
    });

    it('keeps the stops that fall inside the piece, measured along it', () => {
        const slice = fadeSlice(
            [...stops, { at: 0.5, color: '#ff0000' }],
            90,
            whole,
            { x: 25, y: 0, width: 50, height: 10 },
        );

        expect(slice).toContainEqual({ at: 0.5, color: '#ff0000' });
        expect(slice[0].color).toBe('#800000');
    });
});
