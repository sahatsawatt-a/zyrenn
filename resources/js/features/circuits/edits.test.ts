import { afterEach, describe, expect, it } from 'vitest';
import { symbolOf } from '@/features/boards/circuit/symbols';
import { edited } from '@/features/designs/system/edited';
import {
    artOf,
    artWords,
    filledArt,
    filledNames,
    painted,
    templateArt,
} from './edits';
import { modelOf } from './models';

const changed = (designs: Record<string, string>, art = {}) => {
    edited.value = {
        version: 'v',
        designs: Object.fromEntries(
            Object.entries(designs).map(([name, source]) => [
                name,
                { title: name, source, revision: 1 },
            ]),
        ),
        art,
        data: {},
    };
};

afterEach(() => {
    edited.value = { version: '', designs: {}, art: {}, data: {} };
});

describe('a part as an admin changed it', () => {
    it('paints named parts, changing a colour or putting one on', () => {
        expect(
            painted('band_1: box 1, 1, 1 color #ffffff\nbody: box 2, 2, 2', {
                band_1: '#dc2626',
                body: '#e8d3a8',
            }),
        ).toBe(
            'band_1: box 1, 1, 1 color #dc2626\nbody: box 2, 2, 2 color #e8d3a8',
        );
    });

    it('is as built while nobody changed it', () => {
        expect(modelOf('bb_resistor', '220')).toContain('band_4:');
    });

    it("takes a resistor's bands, and says its value, from the part on the board", () => {
        changed({
            'model:bb_resistor':
                '// A resistor\nbody: box 6, 2, 2 color #e8d3a8\nband_1: box 1, 2.1, 2.1 color #000000\nband_2: box 1, 2.1, 2.1',
        });

        const model = modelOf('bb_resistor', '4.7k')!;

        // Yellow, violet: 4.7k
        expect(model).toContain('band_1: box 1, 2.1, 2.1 color #facc15');
        expect(model).toContain('band_2: box 1, 2.1, 2.1 color #7c3aed');
        expect(model.split('\n')[0]).toContain('4.7 kΩ');
        expect(model).toContain('body: box 6, 2, 2 color #e8d3a8');
    });

    it('keeps a part whose value makes nothing of it as it was changed', () => {
        changed({ 'model:bb_ldr': '// Mine\ndisc: cylinder 5, 2' });

        expect(modelOf('bb_ldr', '')).toBe('// Mine\ndisc: cylinder 5, 2');
    });

    it("fills a drawing's words from the value, and leaves those it doesn't know", () => {
        expect(
            filledArt(
                '<svg><rect fill="{{colour}}"/><text>{{value}} {{other}}</text></svg>',
                'bb_led',
                'green <b>',
            ),
        ).toBe(
            '<svg><rect fill="#22c55e"/><text>green &#60;b&#62; {{other}}</text></svg>',
        );
    });

    it('draws a changed drawing in place of the built one', () => {
        const led = symbolOf('bb_led')!;

        expect(artOf(led, 'red')).toContain('<path');
        changed({}, { bb_led: '<svg><circle fill="{{colour}}"/></svg>' });
        expect(artOf(led, 'blue')).toBe('<svg><circle fill="#3b82f6"/></svg>');
    });

    it('says which names a value fills', () => {
        expect(filledNames('bb_resistor')).toEqual([
            'band_1',
            'band_2',
            'band_extra',
            'band_3',
            'band_4',
            'body',
        ]);
        expect(filledNames('bb_ldr')).toEqual([]);
    });

    it.each([
        [
            'bb_resistor',
            ['10', '220', '1k', '4.7k', '82k', '1M', '220 1%', '4.7k 1/2W'],
        ],
        ['bb_led', ['red', 'green', 'blue', 'white']],
        ['bb_pot', ['10k']],
    ])(
        'starts a drawing from its words, which filled are the drawing as built: %s',
        (id, values) => {
            const symbol = symbolOf(id)!;
            const template = templateArt(symbol);

            for (const value of values) {
                expect(filledArt(template, id, value)).toBe(symbol.art!(value));
            }
        },
    );

    it('says the words a drawing is filled with', () => {
        expect(artWords(symbolOf('bb_resistor')!)).toEqual([
            'value',
            'body',
            'band_1',
            'band_2',
            'band_extra',
            'band_3',
            'band_4',
        ]);
        expect(artWords(symbolOf('bb_led')!)).toEqual(['value', 'colour']);
        expect(artWords(symbolOf('bb_ldr')!)).toEqual(['value']);
    });
});
