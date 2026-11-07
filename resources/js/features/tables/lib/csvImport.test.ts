import { describe, expect, it } from 'vitest';
import type { ColumnMeta } from '@/types';
import {
    castCell,
    guessMatches,
    layoutRows,
    parseCsv,
    prepareRows,
} from './csvImport';

const column = (name: string, type: string, label = name) =>
    ({ name, label, type }) as ColumnMeta;

describe('layoutRows', () => {
    const rows = [
        ['Name', '', 'Shop'],
        ['Tea', '5', 'Cafe'],
        ['Cake', '7', 'Bakery', 'extra'],
    ];

    it('takes the first row as the names, a blank one numbered', () => {
        const { names, lines, tooMany } = layoutRows(rows, true);

        expect(names).toEqual(['Name', 'Column 2', 'Shop']);
        expect(lines).toEqual(rows.slice(1));
        expect(tooMany).toBe(false);
    });

    it('or, when it holds no names, keeps every row and numbers the columns as wide as the widest', () => {
        const { names, lines } = layoutRows(rows, false);

        expect(names).toEqual(['Column 1', 'Column 2', 'Column 3', 'Column 4']);
        expect(lines).toEqual(rows);
    });

    it('says when there are more lines than are taken', () => {
        const many = Array.from({ length: 20001 }, () => ['x']);

        expect(layoutRows(many, false).tooMany).toBe(true);
        expect(layoutRows(many, false).lines).toHaveLength(20000);
        expect(layoutRows(many, true).tooMany).toBe(false);
        expect(layoutRows([], true)).toEqual({
            names: [],
            lines: [],
            tooMany: false,
        });
    });
});

describe('parseCsv', () => {
    it('reads quotes, commas and line breaks inside them', () => {
        expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\n')).toEqual([
            ['a', 'b'],
            ['x, y', 'say "hi"\nthere'],
        ]);
    });

    it('drops a byte-order mark and empty lines', () => {
        expect(parseCsv('﻿a,b\n\n1,2\n,\n')).toEqual([
            ['a', 'b'],
            ['1', '2'],
        ]);
    });

    it('finds semicolons and tabs, as other spreadsheets write', () => {
        expect(parseCsv('a;b\n1,5;2\n')).toEqual([
            ['a', 'b'],
            ['1,5', '2'],
        ]);
        expect(parseCsv('a\tb\n1\t2')).toEqual([
            ['a', 'b'],
            ['1', '2'],
        ]);
    });

    it('reads Thai', () => {
        expect(parseCsv('ชื่อ,ราคา\nกาแฟ,50')).toEqual([
            ['ชื่อ', 'ราคา'],
            ['กาแฟ', '50'],
        ]);
    });
});

describe('castCell', () => {
    it('reads numbers with their marks', () => {
        expect(castCell('numeric', '1,234.5')).toBe(1234.5);
        expect(castCell('currency', '฿1,000')).toBe(1000);
        expect(castCell('percent', '12%')).toBe(12);
        expect(castCell('integer', '12.5')).toBeUndefined();
        expect(castCell('numeric', 'abc')).toBeUndefined();
        expect(castCell('numeric', '')).toBeNull();
    });

    it('reads dates day first, ISO as it is, Buddhist years brought back', () => {
        expect(castCell('date', '2026-11-05')).toBe('2026-11-05');
        expect(castCell('date', '5/11/2026')).toBe('2026-11-05');
        expect(castCell('date', '05-11-2569')).toBe('2026-11-05');
        expect(castCell('date', '11/25/2026')).toBe('2026-11-25');
        expect(castCell('date', '31/02/2026')).toBeUndefined();
        expect(castCell('date', 'soon')).toBeUndefined();
    });

    it('reads yes and no', () => {
        expect(castCell('boolean', 'YES')).toBe(true);
        expect(castCell('boolean', '0')).toBe(false);
        expect(castCell('boolean', 'maybe')).toBeUndefined();
    });

    it('splits a multi-select', () => {
        expect(castCell('multi_select', 'a, b;c')).toEqual(['a', 'b', 'c']);
        expect(castCell('multi_select', '')).toEqual([]);
    });
});

describe('matching', () => {
    const columns = [
        column('id', 'integer'),
        column('name', 'varchar', 'Name'),
        column('cost', 'numeric', 'Cost'),
        column('total', 'formula', 'Total'),
    ];
    columns[0].isPrimary = true;

    it('goes by name in any case, each column once, never a formula or the id', () => {
        expect(
            guessMatches(
                ['NAME', 'name', 'cost', 'Total', 'id', 'Other'],
                columns,
            ),
        ).toEqual(['name', null, 'cost', null, null, null]);
    });

    it('counts what could not be read and leaves it empty', () => {
        const { rows, unread } = prepareRows(
            [
                ['Tea', '5'],
                ['Cake', 'free'],
            ],
            ['name', 'cost'],
            columns,
        );

        expect(rows).toEqual([
            { name: 'Tea', cost: 5 },
            { name: 'Cake', cost: null },
        ]);
        expect(unread).toEqual({ Cost: 1 });
    });

    it('leaves out a column not matched', () => {
        expect(
            prepareRows([['Tea', '5']], ['name', null], columns).rows,
        ).toEqual([{ name: 'Tea' }]);
    });
});
