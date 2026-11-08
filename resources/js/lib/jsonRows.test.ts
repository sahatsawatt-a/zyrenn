import { describe, expect, it } from 'vitest';
import { blankRow, fromJson, sameJson, toJson, twice } from './jsonRows';

describe('a JSON object as rows, and back', () => {
    it('reads every kind, and writes the same JSON back', () => {
        const json = JSON.stringify(
            {
                order: { total: 120, name: 'Bo', paid: true, note: null },
                items: ['tea', 2, { size: 'L' }],
                when: '{{ trigger.date }}',
                empty: {},
            },
            null,
            4,
        );
        const rows = fromJson(json)!;

        expect(rows.map((row) => [row.name, row.kind])).toEqual([
            ['order', 'group'],
            ['items', 'list'],
            ['when', 'text'],
            ['empty', 'group'],
        ]);
        expect(rows[0].rows.map((row) => row.kind)).toEqual([
            'number',
            'text',
            'yes',
            'nothing',
        ]);
        expect(toJson(rows)).toBe(json);
    });

    it('keeps the same meaning however the JSON was set out', () => {
        const written = '{"a":1,  "b": [true,false]}';

        expect(sameJson(toJson(fromJson(written)!), written)).toBe(true);
    });

    it('only ever makes valid JSON', () => {
        const rows = [
            { ...blankRow('number'), name: 'price', text: '12,5' },
            { ...blankRow('number'), name: 'nonsense', text: 'abc' },
            { ...blankRow(), name: '', text: 'no name yet' },
            { ...blankRow(), name: 'quote', text: 'say "hi"\n' },
        ];

        expect(JSON.parse(toJson(rows))).toEqual({
            price: 12.5,
            nonsense: 0,
            quote: 'say "hi"\n',
        });
    });

    it('leaves alone what is not a JSON object', () => {
        for (const text of [
            '[1, 2]',
            '"words"',
            '12',
            '{"amount": {{ trigger.total }}}',
            '{"open": ',
        ]) {
            expect(fromJson(text), text).toBeNull();
        }

        expect(fromJson('  ')).toEqual([]);
        expect(fromJson('{\n}')).toEqual([]);
    });

    it('points out a name given twice', () => {
        expect(
            twice([
                { ...blankRow(), name: 'a' },
                { ...blankRow(), name: 'a ' },
                { ...blankRow(), name: 'b' },
            ]),
        ).toEqual(['a']);
    });
});
