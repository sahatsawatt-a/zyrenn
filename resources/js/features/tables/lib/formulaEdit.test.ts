import { describe, expect, it } from 'vitest';
import {
    BUILDERS,
    fieldText,
    namesUsed,
    slipsIn,
    suggest,
    typedAt,
    valueText,
} from './formulaEdit';
import type { FormulaCan } from './formulaEdit';

const can: FormulaCan = {
    fields: [
        { name: 'cost', label: 'Cost', type: 'numeric' },
        { name: 'people', label: 'People', type: 'integer' },
        { name: 'cost_thb', label: 'Cost (THB)', type: 'currency' },
        { name: 'done', label: 'Done', type: 'boolean' },
    ],
    parameters: ['vat'],
    functions: {
        if: 'if(test, yes, no)',
        round: 'round(number, places)',
        count: 'count(values…)',
    },
};

describe('what is being typed', () => {
    it('is a [label] begun or a bare word, never inside quotes or a part of something', () => {
        expect(typedAt('[Cost] / peo', 12)).toEqual({
            word: 'peo',
            from: 9,
            bracket: false,
        });
        expect(typedAt('round([Co', 9)).toEqual({
            word: 'Co',
            from: 6,
            bracket: true,
        });
        expect(typedAt('if(x, "pe', 9).word).toBe('');
        expect(typedAt('trip("A").co', 12).word).toBe('');
    });
});

describe('suggestions as it is typed', () => {
    it('offers fields as [labels], parameters and functions', () => {
        const { from, items } = suggest('co', 2, can);

        expect(from).toBe(0);
        expect(items.map((one) => one.insert)).toEqual([
            '[Cost]',
            '[Cost (THB)]',
            'count(',
        ]);
        expect(suggest('v', 1, can).items[0]).toMatchObject({
            kind: 'parameter',
            insert: 'vat',
        });
        expect(suggest('[', 1, can).items.map((one) => one.label)).toEqual([
            'Cost',
            'People',
            'Cost (THB)',
            'Done',
        ]);
        expect(suggest('[Cost] ', 7, can).items).toEqual([]);
    });
});

describe('names used, and slips', () => {
    it('finds the names a formula uses as values, not calls, quotes or parts', () => {
        const used = namesUsed(
            'if([Done], "cost" & cots, round(peple * 2, 0)) + trip("A").cost + true',
        );

        expect(used.map((one) => one.word)).toEqual(['Done', 'cots', 'peple']);
        expect(used[1]).toMatchObject({ from: 20, to: 24, bracket: false });
    });

    it('says what each unknown name was likely meant to be', () => {
        const slips = slipsIn('cots / [Peple] + vta + nonsense', can);

        expect(slips.map((one) => [one.word, one.meant, one.insert])).toEqual([
            ['cots', 'Cost', '[Cost]'],
            ['Peple', 'People', '[People]'],
            ['vta', 'vat', 'vat'],
            ['nonsense', null, null],
        ]);
        expect(slipsIn('cost * [Cost (THB)] / vat', can)).toEqual([]);
    });
});

describe('formulas from plain words', () => {
    it('writes each common formula', () => {
        expect(BUILDERS.addUp('Budget', 'thb')).toBe(
            'sum(table("Budget").thb)',
        );
        expect(BUILDERS.average('Trip "A"', 'cost')).toBe(
            `avg(table("Trip 'A'").cost)`,
        );
        expect(BUILDERS.percentOf(7, '[Cost]')).toBe('[Cost] * 7 / 100');
        expect(BUILDERS.round('[Cost] / [People]', 2)).toBe(
            'round([Cost] / [People], 2)',
        );
        expect(
            BUILDERS.ifThen('[Done]', valueText('✅'), valueText('⏳')),
        ).toBe('if([Done], "✅", "⏳")');
        expect(BUILDERS.daysBetween('[Start]', 'today()')).toBe(
            'days([Start], today())',
        );
        expect(BUILDERS.join(['[First]', '[Last]'], ' ')).toBe(
            '[First] & " " & [Last]',
        );
        expect(valueText('12.5')).toBe('12.5');
        expect(fieldText({ name: 'odd', label: 'a]b' })).toBe('odd');
    });
});
