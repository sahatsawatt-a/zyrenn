import { describe, expect, it } from 'vitest';
import {
    boundsOf,
    boxMask,
    colourMask,
    combine,
    edgesOf,
    ellipseMask,
    featherMask,
    growMask,
    invert,
    isEmpty,
    polygonMask,
    wandMask,
} from './selection';
import type { Mask, Pixels } from './selection';

const count = (mask: Mask) => mask.data.filter((value) => value > 127).length;

/** A picture of two halves, red on the left and blue on the right, with a red dot in the blue. */
const halves = (): Pixels => {
    const width = 10;
    const height = 4;
    const data = new Uint8ClampedArray(width * height * 4);

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const red = x < 5 || (x === 8 && y === 1);
            data.set(
                red ? [250, 10, 10, 255] : [10, 10, 250, 255],
                (y * width + x) * 4,
            );
        }
    }

    return { width, height, data };
};

describe('what is chosen of a photo', () => {
    it('is a box, an ellipse or an outline, each pixel by its middle', () => {
        expect(count(boxMask(10, 10, { x: 8, y: 7 }, { x: 2, y: 3 }))).toBe(24);
        expect(
            count(ellipseMask(20, 20, { x: 0, y: 0 }, { x: 20, y: 20 })),
        ).toBeGreaterThan(300);
        expect(
            count(ellipseMask(20, 20, { x: 0, y: 0 }, { x: 20, y: 20 })),
        ).toBeLessThan(330);
        // A right triangle across half of a 10 by 10 box
        const triangle = polygonMask(10, 10, [
            { x: 0, y: 0 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
        ]);
        expect(count(triangle)).toBeGreaterThanOrEqual(45);
        expect(count(triangle)).toBeLessThanOrEqual(55);
    });

    it('is put with what was chosen: added, taken away, or where both are', () => {
        const left = boxMask(10, 1, { x: 0, y: 0 }, { x: 6, y: 1 });
        const right = boxMask(10, 1, { x: 4, y: 0 }, { x: 10, y: 1 });

        expect(count(combine(left, right, 'new'))).toBe(6);
        expect(count(combine(left, right, 'add'))).toBe(10);
        expect(count(combine(left, right, 'subtract'))).toBe(4);
        expect(count(combine(left, right, 'intersect'))).toBe(2);
        expect(count(invert(left))).toBe(4);
        expect(isEmpty(combine(left, left, 'subtract'))).toBe(true);
    });

    it('is what the magic wand touches, joined or anywhere', () => {
        const picture = halves();

        expect(count(wandMask(picture, 1, 1, 32))).toBe(20);
        // The red dot in the blue is like it, but not joined to it
        expect(count(wandMask(picture, 1, 1, 32, false))).toBe(21);
        expect(count(colourMask(picture, [10, 10, 250], 32))).toBe(19);
        expect(count(wandMask(picture, 1, 1, 255))).toBe(40);
    });

    it('is feathered, grown and shrunk at its edge', () => {
        const box = boxMask(60, 60, { x: 10, y: 10 }, { x: 50, y: 50 });
        const soft = featherMask(box, 6);

        // Soft at the edge, still whole in the middle
        expect(soft.data[30 * 60 + 30]).toBe(255);
        expect(soft.data[30 * 60 + 10]).toBeGreaterThan(60);
        expect(soft.data[30 * 60 + 10]).toBeLessThan(200);
        expect(count(growMask(box, 3))).toBeGreaterThan(count(box));
        expect(count(growMask(box, -3))).toBeLessThan(count(box));
        expect(count(growMask(box, -3))).toBeGreaterThan(0);
    });

    it('has a box round it and an edge for the marching ants', () => {
        const box = boxMask(10, 10, { x: 2, y: 3 }, { x: 6, y: 8 });

        expect(boundsOf(box)).toEqual({ x: 2, y: 3, width: 4, height: 5 });
        expect(
            boundsOf(boxMask(5, 5, { x: 0, y: 0 }, { x: 0, y: 0 })),
        ).toBeNull();
        // A 4 by 5 box: all but its 2 by 3 inside is edge
        expect(edgesOf(box).length).toBe(20 - 6);
    });
});
