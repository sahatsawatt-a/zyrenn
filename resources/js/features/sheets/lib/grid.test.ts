import { describe, expect, it } from 'vitest';
import {
    colIndex,
    colName,
    editTextOf,
    linkOf,
    mergesOf,
    parseAt,
    parseTsv,
    placeOf,
    rangeOf,
    toTsv,
} from './grid';

describe('cells named as Excel names them', () => {
    it('turns column numbers into letters and back', () => {
        expect([1, 26, 27, 28, 702, 703].map(colName)).toEqual([
            'A',
            'Z',
            'AA',
            'AB',
            'ZZ',
            'AAA',
        ]);
        expect(['A', 'Z', 'AA', 'ab', 'AAA'].map(colIndex)).toEqual([
            1, 26, 27, 28, 703,
        ]);
    });

    it('reads a cell and a range', () => {
        expect(parseAt('$B$3')).toEqual({ row: 3, col: 2 });
        expect(parseAt('3B')).toBeNull();
        expect(rangeOf({ row: 4, col: 3 }, { row: 2, col: 1 })).toBe('A2:C4');
        expect(rangeOf({ row: 2, col: 2 }, { row: 2, col: 2 })).toBe('B2');
    });
});

describe('what the grid draws', () => {
    it('spans a merge from its top-left cell and leaves the rest out', () => {
        const { spans, covered } = mergesOf(['A6:C7']);

        expect(spans.get('6:1')).toEqual({ rows: 2, cols: 3 });
        expect([...covered]).toEqual(['6:2', '6:3', '7:1', '7:2', '7:3']);
    });

    it('links a real link and a URL that is all a cell says', () => {
        expect(linkOf({ v: 'listing', l: 'https://example.com/a' })).toBe(
            'https://example.com/a',
        );
        expect(linkOf({ v: ' https://nayoo.co/x ' })).toBe(
            'https://nayoo.co/x',
        );
        expect(linkOf({ v: 'www.example.com' })).toBe(
            'https://www.example.com',
        );
        expect(linkOf({ v: 'see https://example.com' })).toBeNull();
        expect(placeOf("sheet://'Terms'!B3")).toEqual({
            sheet: 'Terms',
            cell: 'B3',
        });
        expect(placeOf('#Value')).toEqual({ sheet: 'Value', cell: null });
    });

    it('edits a cell as its formula, its plain number or its text', () => {
        expect(
            editTextOf({ v: '1,547,826', t: 'n', n: 1547826.08, f: '=B2/C2' }),
        ).toBe('=B2/C2');
        expect(editTextOf({ v: '8,900,000', t: 'n', n: 8900000 })).toBe(
            '8900000',
        );
        expect(editTextOf({ v: '12%', t: 'n', n: 0.12 })).toBe('12%');
        expect(editTextOf({ v: '=not a formula' })).toBe("'=not a formula");
        expect(editTextOf(null)).toBe('');
    });
});

describe('the clipboard', () => {
    it('reads and writes rows as spreadsheets copy them', () => {
        const rows = [
            ['ที่ดิน', 'a "quoted"\nline'],
            ['1', ''],
        ];

        expect(parseTsv(toTsv(rows))).toEqual(rows);
        expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([
            ['a', 'b'],
            ['c', 'd'],
        ]);
    });
});
