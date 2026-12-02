import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { packOra, readOra } from './ora';

const png = (n: number) => new Uint8Array([137, 80, 78, 71, n]);

describe('the layered file (.ora)', () => {
    it('is an OpenRaster zip that says what it is first, and lists the top layer first', () => {
        const bytes = packOra({
            width: 400,
            height: 300,
            layers: [
                {
                    name: 'Photo',
                    png: png(0),
                    x: 0,
                    y: 0,
                    opacity: 1,
                    hidden: false,
                    blend: 'normal',
                },
                {
                    name: 'Sky & "sun"',
                    png: png(1),
                    x: 10,
                    y: 20,
                    opacity: 0.5,
                    hidden: true,
                    blend: 'multiply',
                },
            ],
            merged: png(9),
            thumbnail: png(8),
            document: {
                app: 'zyrenn',
                version: 1,
                layers: { size: { width: 400, height: 300 }, items: [] },
            },
        });

        // GIMP and Krita know it by its first entry, not squeezed
        expect(strFromU8(bytes.slice(30, 54))).toBe('mimetypeimage/openraster');

        const files = unzipSync(bytes);
        const stack = strFromU8(files['stack.xml']);

        expect(stack.indexOf('Sky &amp; &quot;sun&quot;')).toBeLessThan(
            stack.indexOf('"Photo"'),
        );
        expect(stack).toContain('composite-op="svg:multiply"');
        expect(stack).toContain('visibility="hidden"');
        expect(Object.keys(files)).toEqual(
            expect.arrayContaining([
                'mergedimage.png',
                'Thumbnails/thumbnail.png',
                'document.json',
            ]),
        );
    });

    it('is read back, bottom first, with what only this app reads', () => {
        const bytes = packOra({
            width: 400,
            height: 300,
            layers: [
                {
                    name: 'Photo',
                    png: png(0),
                    x: 0,
                    y: 0,
                    opacity: 1,
                    hidden: false,
                    blend: 'normal',
                },
                {
                    name: 'Paint 1',
                    png: png(1),
                    x: 10,
                    y: 20,
                    opacity: 0.5,
                    hidden: true,
                    blend: 'screen',
                },
            ],
            merged: png(9),
            thumbnail: png(8),
            document: { app: 'zyrenn', version: 1, layers: { kept: true } },
        });
        const read = readOra(bytes);

        expect(read.width).toBe(400);
        expect(read.layers.map((layer) => layer.name)).toEqual([
            'Photo',
            'Paint 1',
        ]);
        expect(read.layers[1]).toMatchObject({
            x: 10,
            y: 20,
            opacity: 0.5,
            hidden: true,
            blend: 'screen',
        });
        expect(Array.from(read.layers[1].png)).toEqual(Array.from(png(1)));
        expect(read.document?.layers).toEqual({ kept: true });
    });

    it('is not something else', () => {
        expect(() => readOra(new Uint8Array([1, 2, 3]))).toThrow(
            'isn’t a layered picture',
        );
    });
});
