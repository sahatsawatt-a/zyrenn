import { describe, expect, it } from 'vitest';
import {
    copyPage,
    newPage,
    newSticker,
    pdfPageSize,
    resizePages,
    SIZES,
    TEMPLATES,
} from './designs';
import { cleanLayers, newShape, newText } from './layers';
import { pdfOfJpegs } from './pdf';

describe('designs', () => {
    it('are made again at another size: each layer where it was, scaled the lesser way', () => {
        const page = newPage({ width: 1000, height: 1000 });
        page.layers.items = [
            {
                ...newText(page.layers.size, 'Hi'),
                x: 250,
                y: 500,
                size: 100,
                width: 800,
            },
            {
                ...newShape(page.layers.size, 'rect'),
                x: 500,
                y: 900,
                scaleX: 2,
                scaleY: 2,
            },
        ];
        const [story] = resizePages([page], { width: 1000, height: 2000 });
        const [words, box] = story.layers.items;

        expect(story.layers.size).toEqual({ width: 1000, height: 2000 });
        expect(words).toMatchObject({ x: 250, y: 1000, size: 100, width: 800 });
        expect(box).toMatchObject({ x: 500, y: 1800, scaleX: 2, scaleY: 2 });
        // Copies, under ids of their own
        expect(story.id).not.toBe(page.id);
        expect(words.id).not.toBe(page.layers.items[0].id);

        const [wide] = resizePages([page], { width: 2000, height: 500 });
        expect(wide.layers.items[0]).toMatchObject({
            x: 500,
            y: 250,
            size: 50,
        });
    });

    it('copy a page with new ids for it and its layers', () => {
        const page = newPage({ width: 10, height: 10 });
        page.layers.items = [newText(page.layers.size)];
        const copy = copyPage(page);

        expect(copy.id).not.toBe(page.id);
        expect(copy.layers.items[0].id).not.toBe(page.layers.items[0].id);
        expect(copy.layers.items[0]).toMatchObject({ text: 'Your words' });
    });

    it('come from templates that fit every size and are layers the server keeps', () => {
        for (const template of TEMPLATES) {
            for (const size of SIZES) {
                const page = template.make(size);
                const kept = cleanLayers(
                    JSON.parse(JSON.stringify(page.layers)),
                );

                expect(kept?.items.length, `${template.id} at ${size.id}`).toBe(
                    page.layers.items.length,
                );

                for (const layer of page.layers.items) {
                    expect(layer.x).toBeGreaterThanOrEqual(0);
                    expect(layer.x).toBeLessThanOrEqual(size.width);
                    expect(layer.y).toBeLessThanOrEqual(size.height);
                }
            }
        }
    });

    it('lay a sticker on as words, and fit a page to A4 in points', () => {
        expect(newSticker({ width: 800, height: 800 }, '🔥')).toMatchObject({
            kind: 'text',
            text: '🔥',
            size: 100,
        });
        expect(pdfPageSize({ width: 1080, height: 1920 })).toEqual({
            width: 474,
            height: 842,
        });
        expect(pdfPageSize({ width: 1920, height: 1080 })).toEqual({
            width: 842,
            height: 474,
        });
    });
});

describe('a PDF of pictures', () => {
    it('has a page a picture, each found by the table at its end', () => {
        const jpeg = new Uint8Array([
            0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9,
        ]);
        const bytes = pdfOfJpegs([
            {
                jpeg,
                width: 10,
                height: 20,
                points: { width: 100, height: 200 },
            },
            {
                jpeg,
                width: 10,
                height: 20,
                points: { width: 100, height: 200 },
            },
        ]);
        const text = new TextDecoder('latin1').decode(bytes);

        expect(text.startsWith('%PDF-1.4')).toBe(true);
        expect(text).toContain('/Count 2');
        expect(text.match(/\/Subtype \/Image/g)).toHaveLength(2);
        expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

        // Each object is where the table says
        const table = Number(text.match(/startxref\n(\d+)/)![1]);
        const offsets = text
            .slice(table)
            .split('\n')
            .filter((line) => line.endsWith(' 00000 n '))
            .map((line) => Number(line.slice(0, 10)));

        offsets.forEach((offset, n) => {
            expect(
                new TextDecoder('latin1').decode(
                    bytes.slice(offset, offset + 12),
                ),
            ).toMatch(new RegExp(`^${n + 1} 0 obj`));
        });
    });
});
