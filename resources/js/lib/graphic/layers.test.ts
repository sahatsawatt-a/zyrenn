import { describe, expect, it } from 'vitest';
import {
    changed,
    cleanLayers,
    copyOf,
    fitPicture,
    newShape,
    newText,
} from './layers';

describe('layers over a photo', () => {
    const size = { width: 1000, height: 500 };

    it('are made whole again from a form, every value words', () => {
        const kept = cleanLayers({
            size: { width: '1000', height: '500' },
            items: {
                0: {
                    id: 'a',
                    kind: 'text',
                    text: 'Hi',
                    x: '10',
                    y: '20',
                    bold: '1',
                    italic: '0',
                    colour: '#FFFFFF',
                    outline: 'null',
                    opacity: '0.5',
                    blend: 'screen',
                },
                1: {
                    id: 'b',
                    kind: 'picture',
                    src: 'https://elsewhere.example/a.png',
                    x: '0',
                    y: '0',
                },
                2: {
                    id: 'c',
                    kind: 'shape',
                    shape: 'star',
                    x: '1',
                    y: '2',
                    fill: 'null',
                    stroke: '#000000',
                    hidden: '1',
                },
            },
        });

        expect(kept?.size).toEqual(size);
        expect(kept?.items.map((layer) => layer.id)).toEqual(['a', 'c']);
        expect(kept?.items[0]).toMatchObject({
            kind: 'text',
            x: 10,
            y: 20,
            bold: true,
            italic: false,
            colour: '#ffffff',
            outline: null,
            opacity: 0.5,
            blend: 'screen',
        });
        expect(kept?.items[1]).toMatchObject({
            kind: 'shape',
            fill: null,
            stroke: '#000000',
            hidden: true,
        });
    });

    it('are none at all when nothing is over the photo', () => {
        expect(cleanLayers(undefined)).toBeUndefined();
        expect(cleanLayers({ size, items: [] })).toBeUndefined();
    });

    it('start in the middle, sized by the photo', () => {
        expect(newText(size)).toMatchObject({ x: 500, y: 250, size: 50 });
        expect(newShape(size, 'line')).toMatchObject({
            height: 0,
            fill: null,
            stroke: '#ffffff',
        });
        expect(fitPicture(size, { width: 2000, height: 100 })).toBe(0.25);
    });

    it('are copied a little aside, under another id', () => {
        const text = newText(size);
        const copy = copyOf(text, size);

        expect(copy.id).not.toBe(text.id);
        expect(copy).toMatchObject({
            x: 513,
            y: 263,
            name: `${text.name} copy`,
        });
    });
    it('are called by their words until named apart from them', () => {
        const text = newText(size, 'Hello');
        const retyped = changed(text, { text: 'Sale today\nOnly here' });

        expect(retyped.name).toBe('Sale today');
        expect(
            changed({ ...retyped, name: 'Title' }, { text: 'Again' }).name,
        ).toBe('Title');
    });
});
