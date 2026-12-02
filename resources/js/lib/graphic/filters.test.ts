import { describe, expect, it } from 'vitest';
import { applyFilter, applyFilters, cleanFilters, newFilter } from './filters';
import { cleanLayers } from './layers';
import { blankPixels } from './paint';
import type { Rgba } from './paint';
import type { Pixels } from './selection';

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

/** Black on the left, white on the right. */
const halves = () => {
    const pixels = plain(20, 6, [0, 0, 0, 255]);

    for (let y = 0; y < 6; y++) {
        for (let x = 10; x < 20; x++) {
            pixels.data.set([255, 255, 255, 255], (y * 20 + x) * 4);
        }
    }

    return pixels;
};

describe('filters', () => {
    it('blur an edge, and leave a plain picture as it is', () => {
        const soft = applyFilter(halves(), newFilter('blur', { size: 4 }));

        expect(pixel(soft, 9, 3)[0]).toBeGreaterThan(30);
        expect(pixel(soft, 9, 3)[0]).toBeLessThan(225);
        expect(
            pixel(
                applyFilter(plain(8, 8, [90, 90, 90, 255]), newFilter('blur')),
                4,
                4,
            ),
        ).toEqual([90, 90, 90, 255]);
    });

    it('blur by the photo’s pixels: half as far on a picture shown at half its size', () => {
        const near = applyFilter(halves(), newFilter('blur', { size: 4 }), 0.5);
        const far = applyFilter(halves(), newFilter('blur', { size: 4 }), 1);

        expect(pixel(near, 7, 3)[0]).toBeLessThan(pixel(far, 7, 3)[0]);
    });

    it('do not darken the edge of a picture with see-through round it', () => {
        const dot = blankPixels(9, 9);
        for (let y = 3; y < 6; y++) {
            for (let x = 3; x < 6; x++) {
                dot.data.set([255, 255, 255, 255], (y * 9 + x) * 4);
            }
        }
        const soft = applyFilter(dot, newFilter('blur', { size: 3 }));
        const edge = pixel(soft, 2, 4);

        expect(edge[3]).toBeGreaterThan(0);
        expect(edge[0]).toBeGreaterThan(250);
    });

    it('smear along a line for a motion blur, across but not down', () => {
        const across = applyFilter(
            halves(),
            newFilter('motion', { size: 8, angle: 0 }),
        );
        const down = applyFilter(
            halves(),
            newFilter('motion', { size: 8, angle: 90 }),
        );

        expect(pixel(across, 9, 3)[0]).toBeGreaterThan(40);
        expect(pixel(down, 9, 3)[0]).toBe(0);
    });

    it('pixelate into blocks of one colour', () => {
        const blocky = applyFilter(
            halves(),
            newFilter('pixelate', { size: 20 }),
        );

        expect(pixel(blocky, 0, 0)).toEqual(pixel(blocky, 19, 5));
        expect(pixel(blocky, 0, 0)[0]).toBeGreaterThan(100);
    });

    it('darken the corners for a vignette, and leave the middle', () => {
        const done = applyFilter(
            plain(21, 21, [200, 200, 200, 255]),
            newFilter('vignette', { amount: -80, size: 30 }),
        );

        expect(pixel(done, 10, 10)[0]).toBe(200);
        expect(pixel(done, 0, 0)[0]).toBeLessThan(80);
    });

    it('make every colour one of two for a duotone, by how light it is', () => {
        const done = applyFilter(
            halves(),
            newFilter('duotone', {
                dark: '#102030',
                light: '#f0e0d0',
                amount: 100,
            }),
        );

        expect(pixel(done, 0, 0)).toEqual([16, 32, 48, 255]);
        expect(pixel(done, 19, 0)).toEqual([240, 224, 208, 255]);
    });

    it('give the same noise each time it is drawn, and posterize to levels', () => {
        const grey = plain(6, 6, [128, 128, 128, 255]);
        const once = applyFilter(grey, newFilter('noise', { amount: 50 }));
        const twice = applyFilter(grey, newFilter('noise', { amount: 50 }));

        expect(Array.from(once.data)).toEqual(Array.from(twice.data));
        expect(
            once.data.some((value, at) => at % 4 !== 3 && value !== 128),
        ).toBe(true);
        expect(
            pixel(
                applyFilter(
                    plain(2, 2, [100, 140, 200, 255]),
                    newFilter('posterize', { amount: 2 }),
                ),
                0,
                0,
            ),
        ).toEqual([0, 255, 255, 255]);
    });

    it('leave out a hidden one, and draw the rest in order', () => {
        const hidden = newFilter('duotone', { hidden: true });

        expect(Array.from(applyFilters(halves(), [hidden]).data)).toEqual(
            Array.from(halves().data),
        );
    });

    it('are kept as they were sent, and anything else left out', () => {
        expect(
            cleanFilters({
                0: { kind: 'blur', size: '12', id: 'a' },
                1: { kind: 'glow' },
                2: {
                    kind: 'duotone',
                    dark: 'RED',
                    light: '#ABCDEF',
                    hidden: '1',
                },
            }),
        ).toEqual([
            expect.objectContaining({ id: 'a', kind: 'blur', size: 12 }),
            expect.objectContaining({
                kind: 'duotone',
                dark: '#1e1b4b',
                light: '#abcdef',
                hidden: true,
            }),
        ]);
        expect(cleanFilters([])).toBeUndefined();
    });

    it('on the photo alone are layers to keep, with styles and words’ settings on layers', () => {
        const kept = cleanLayers({
            size: { width: '100', height: '50' },
            photoFilters: [{ kind: 'noise', amount: '30' }],
            items: [
                {
                    id: 'w',
                    kind: 'text',
                    text: 'Hi',
                    x: '1',
                    y: '1',
                    spacing: '120',
                    underline: '1',
                    highlight: '#FDE047',
                    style: {
                        glow: { colour: '#e879f9', size: '20' },
                        shadow: 'no',
                    },
                },
            ],
        });

        expect(kept?.photoFilters?.[0]).toMatchObject({
            kind: 'noise',
            amount: 30,
        });
        expect(kept?.items[0]).toMatchObject({
            spacing: 120,
            underline: true,
            highlight: '#fde047',
            style: { glow: { colour: '#e879f9', size: 20, opacity: 0.85 } },
        });
        expect(kept?.items[0].style?.shadow).toBeUndefined();
    });
});
