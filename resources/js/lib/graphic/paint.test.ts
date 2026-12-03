import { describe, expect, it } from 'vitest';
import {
    along,
    blankPixels,
    blurPixels,
    composite,
    dodged,
    falloff,
    gradientAt,
    healed,
    hexToRgba,
    redEyeFixed,
    rgbaToHex,
    seenAt,
    Stroke,
} from './paint';
import type { Rgba } from './paint';
import { boxMask } from './selection';
import type { Pixels } from './selection';

/** A picture all of one colour. */
const plain = (width: number, height: number, colour: Rgba): Pixels => {
    const pixels = blankPixels(width, height);

    for (let at = 0; at < width * height; at++) {
        pixels.data.set(colour, at * 4);
    }

    return pixels;
};

const pixel = (pixels: Pixels, x: number, y: number) =>
    Array.from(
        pixels.data.slice(
            (y * pixels.width + x) * 4,
            (y * pixels.width + x) * 4 + 4,
        ),
    );

describe('painting a photo', () => {
    it('says colours both ways, and softens a brush only past its hard part', () => {
        expect(hexToRgba('#7c3aed')).toEqual([124, 58, 237, 255]);
        expect(rgbaToHex([124, 58, 237, 255])).toBe('#7c3aed');
        expect(falloff(2, 10, 0.5)).toBe(1);
        expect(falloff(7.5, 10, 0.5)).toBeCloseTo(0.5, 5);
        expect(falloff(10, 10, 0.5)).toBe(0);
    });

    it('dabs along a line drawn, close enough to read as one', () => {
        const points = along({ x: 0, y: 0 }, { x: 10, y: 0 }, 2);

        expect(points).toHaveLength(5);
        expect(points.at(-1)).toEqual({ x: 10, y: 0 });
        expect(along({ x: 0, y: 0 }, { x: 0.2, y: 0 }, 2)).toEqual([]);
    });

    it('never paints more solid than its opacity, however often a place is gone over', () => {
        const stroke = new Stroke(blankPixels(20, 20), { opacity: 0.5 });
        const red: Rgba = [255, 0, 0, 255];

        for (let n = 0; n < 5; n++) {
            stroke.dab(10, 10, 4, 1, () => red);
        }

        expect(pixel(stroke.out, 10, 10)).toEqual([255, 0, 0, 128]);
        // Outside the brush nothing changed
        expect(pixel(stroke.out, 1, 1)).toEqual([0, 0, 0, 0]);
        expect(stroke.taken()).toEqual({ x0: 6, y0: 6, x1: 15, y1: 15 });
        expect(stroke.taken()).toBeNull();
    });

    it('paints only what is chosen, and erases by taking away how solid it is', () => {
        const within = boxMask(20, 20, { x: 0, y: 0 }, { x: 10, y: 20 });
        const stroke = new Stroke(blankPixels(20, 20), { opacity: 1, within });
        stroke.dab(10, 10, 6, 1, () => [0, 0, 255, 255]);

        expect(pixel(stroke.out, 8, 10)[3]).toBe(255);
        expect(pixel(stroke.out, 12, 10)[3]).toBe(0);

        const eraser = new Stroke(plain(20, 20, [0, 200, 0, 255]), {
            opacity: 1,
            erase: true,
        });
        eraser.dab(10, 10, 3, 1, () => null);

        expect(pixel(eraser.out, 10, 10)).toEqual([0, 200, 0, 0]);
        expect(pixel(eraser.out, 0, 0)).toEqual([0, 200, 0, 255]);
    });

    it('brushes back what a mask hides, as far as the brush is solid', () => {
        // White seen through half way, as at the edge of something cut out
        const mask = new Stroke(plain(20, 20, [255, 255, 255, 100]), {
            opacity: 1,
        });
        mask.dab(10, 10, 3, 1, () => [255, 255, 255, 255]);

        expect(pixel(mask.out, 10, 10)).toEqual([255, 255, 255, 255]);
        expect(pixel(mask.out, 0, 0)).toEqual([255, 255, 255, 100]);
    });

    it('sees a layer over what is under it', () => {
        const under = plain(4, 4, [0, 0, 255, 255]);
        const layer = blankPixels(4, 4);
        layer.data.set([255, 0, 0, 128], 0);
        const seen = composite(under, layer);

        expect(pixel(seen, 0, 0)).toEqual([128, 0, 127, 255]);
        expect(pixel(seen, 1, 1)).toEqual([0, 0, 255, 255]);
        expect(seenAt(layer, under, 0, 0)).toEqual([128, 0, 127, 255]);
    });

    it('fills a gradient from one colour to the other', () => {
        const at = gradientAt(
            'linear',
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            [0, 0, 0, 255],
            [200, 100, 0, 255],
        );

        expect(at(-0.5, 3)).toEqual([0, 0, 0, 255]);
        expect(at(4.5, 3)).toEqual([100, 50, 0, 255]);
        expect(at(20, 3)).toEqual([200, 100, 0, 255]);
    });

    it('smudges what is seen along where it is dragged', () => {
        const under = plain(30, 10, [255, 255, 255, 255]);
        // A black bar down the left
        for (let y = 0; y < 10; y++) {
            for (let x = 0; x < 6; x++) {
                under.data.set([0, 0, 0, 255], (y * 30 + x) * 4);
            }
        }

        const stroke = new Stroke(blankPixels(30, 10), { opacity: 1 });
        stroke.smudge({ x: 3, y: 5 }, { x: 9, y: 5 }, 4, 1, 1, under);

        expect(pixel(stroke.out, 9, 5)).toEqual([0, 0, 0, 255]);
        expect(pixel(stroke.out, 20, 5)[3]).toBe(0);
    });
});

describe('retouching a photo', () => {
    it('lightens and darkens most in the tones asked for', () => {
        const grey: Rgba = [128, 128, 128, 255];
        const lighter = dodged(grey, 0.5, 'midtones', false);
        const darker = dodged(grey, 0.5, 'midtones', true);

        expect(lighter[0]).toBeGreaterThan(180);
        expect(darker[0]).toBeLessThan(70);
        // Shadows changed little when highlights are asked for
        expect(
            dodged([20, 20, 20, 255], 0.5, 'highlights', false)[0],
        ).toBeLessThan(22);
    });

    it('takes the red out of a red eye, and leaves other colours be', () => {
        expect(redEyeFixed([220, 40, 50, 255])).toEqual([36, 32, 40, 255]);
        expect(redEyeFixed([120, 110, 100, 255])).toBeNull();
    });

    it('blurs without changing a plain picture, and softens an edge', () => {
        const flat = blurPixels(plain(10, 10, [90, 90, 90, 255]), 2);

        expect(pixel(flat, 5, 5)).toEqual([90, 90, 90, 255]);

        const edge = plain(20, 4, [0, 0, 0, 255]);
        for (let y = 0; y < 4; y++) {
            for (let x = 10; x < 20; x++) {
                edge.data.set([255, 255, 255, 255], (y * 20 + x) * 4);
            }
        }
        const soft = blurPixels(edge, 2);

        expect(pixel(soft, 9, 2)[0]).toBeGreaterThan(40);
        expect(pixel(soft, 9, 2)[0]).toBeLessThan(215);
    });

    it('heals a spot from round it, with no seam', () => {
        // A smooth grey slope with a dark spot in it
        const seen = blankPixels(80, 80);

        for (let y = 0; y < 80; y++) {
            for (let x = 0; x < 80; x++) {
                const value = 80 + x;
                const spot = Math.hypot(x - 40, y - 40) < 4;
                seen.data.set(
                    spot ? [0, 0, 0, 255] : [value, value, value, 255],
                    (y * 80 + x) * 4,
                );
            }
        }

        const fix = healed(seen, (x, y) => Math.hypot(x - 40, y - 40) < 6, {
            x0: 34,
            y0: 34,
            x1: 47,
            y1: 47,
        });

        expect(fix).not.toBeNull();
        const middle = fix!(40, 40);
        // As the slope would be there: 80 + 40
        expect(Math.abs(middle[0] - 120)).toBeLessThan(6);
        expect(Math.abs(fix!(45, 40)[0] - 125)).toBeLessThan(6);
    });
});
