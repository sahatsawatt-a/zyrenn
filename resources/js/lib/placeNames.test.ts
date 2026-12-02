import { describe, expect, it } from 'vitest';
import { labelMap, nameIn, namesOfFeature, otherNames } from './placeNames';

const museum = {
    local: '上海博物馆',
    en: 'Shanghai Museum',
    zh: '上海博物馆',
};

describe('a place’s name in the language chosen', () => {
    it('shows each language, falling back to English, then to the name it came with', () => {
        expect(nameIn(museum, 'from search', 'local')).toBe('上海博物馆');
        expect(nameIn(museum, 'from search', 'en')).toBe('Shanghai Museum');
        // No Thai name: English
        expect(nameIn(museum, 'from search', 'th')).toBe('Shanghai Museum');
        expect(nameIn({ ...museum, th: 'พิพิธภัณฑ์เซี่ยงไฮ้' }, 'x', 'th')).toBe(
            'พิพิธภัณฑ์เซี่ยงไฮ้',
        );
        expect(nameIn(museum, 'from search', 'both')).toBe('from search');
        expect(nameIn(undefined, 'from search', 'en')).toBe('from search');
    });

    it('lists the other names once each', () => {
        expect(otherNames(museum, 'Shanghai Museum')).toEqual(['上海博物馆']);
        expect(otherNames(museum, '上海博物馆')).toEqual(['Shanghai Museum']);
        expect(otherNames(undefined, 'x')).toEqual([]);
    });

    it('reads the names a map label carries', () => {
        expect(
            namesOfFeature({
                name: '豫园',
                'name:en': 'Yu Garden',
                'name:zh-Hans': '豫园',
                'name:th': '',
                class: 'attraction',
            }),
        ).toEqual({ local: '豫园', en: 'Yu Garden', zh: '豫园' });
    });
});

describe('a map’s labels in a language', () => {
    const fakeMap = () => {
        const layers = [
            {
                id: 'poi',
                type: 'symbol',
                source: 'openmaptiles',
                layout: { 'text-field': ['get', 'name'] },
            },
            {
                id: 'shield',
                type: 'symbol',
                source: 'openmaptiles',
                layout: { 'text-field': ['get', 'ref'] },
            },
            {
                id: 'metro',
                type: 'symbol',
                source: 'metro',
                layout: { 'text-field': ['get', 'name'] },
            },
            { id: 'roads', type: 'line', source: 'openmaptiles' },
        ];
        const set: Record<string, unknown> = {};

        return {
            set,
            map: {
                getLayersOrder: () => layers.map((layer) => layer.id),
                getLayer: (id: string) =>
                    layers.find((layer) => layer.id === id),
                getLayoutProperty: (id: string) =>
                    set[id] ??
                    layers.find((layer) => layer.id === id)?.layout?.[
                        'text-field'
                    ],
                setLayoutProperty: (id: string, _key: string, value: unknown) =>
                    (set[id] = value),
            } as never,
        };
    };

    it('changes only the background map’s name labels, and goes back for "Both"', () => {
        const { map, set } = fakeMap();

        labelMap(map, 'th', true);
        expect(Object.keys(set)).toEqual(['poi']);
        expect(JSON.stringify(set.poi)).toContain('"name:th"');

        labelMap(map, 'both');
        expect(set.poi).toEqual(['get', 'name']);
    });
});
