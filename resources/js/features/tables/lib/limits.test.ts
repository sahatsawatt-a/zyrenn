import { describe, expect, it } from 'vitest';
import type { ColumnMeta } from '@/types';
import { longestOf, refusal, repeatedIn, repeatsOf, takenBy } from './limits';

const price = (limits: ColumnMeta['limits']): ColumnMeta => ({
    name: 'price',
    label: 'Price',
    type: 'currency',
    isPrimary: false,
    limits,
});

describe('a number column’s limits', () => {
    it('refuses what is outside, in the words the server uses', () => {
        expect(refusal(price({ min: 0, max: 500 }), 750)).toBe(
            '“Price” takes values from 0 to 500; 750 is outside it.',
        );
        expect(refusal(price({ min: 1, max: null }), '0.5')).toBe(
            '“Price” takes values of 1 or more; 0.5 is outside it.',
        );
        expect(refusal(price({ min: null, max: 10 }), 10.25)).toBe(
            '“Price” takes values of 10 or less; 10.25 is outside it.',
        );
    });

    it('lets the limits themselves, empty cells and no limits through', () => {
        expect(refusal(price({ min: 0, max: 500 }), 500)).toBeNull();
        expect(refusal(price({ min: 0, max: 500 }), 0)).toBeNull();
        expect(refusal(price({ min: 0, max: 500 }), '')).toBeNull();
        expect(refusal(price({ min: 0, max: 500 }), null)).toBeNull();
        expect(refusal(price(null), 9999)).toBeNull();
        expect(
            refusal({ ...price({ max: 3 }), type: 'varchar' }, 'Grace Hopper'),
        ).toBeNull();
    });
});

describe('a words column’s longest', () => {
    const code = (longest: number | null, type = 'varchar'): ColumnMeta => ({
        name: 'code',
        label: 'Code',
        type: type as ColumnMeta['type'],
        isPrimary: false,
        limits: { longest },
    });

    it('refuses longer words, in the words the server uses', () => {
        expect(refusal(code(5), 'AB-123')).toBe(
            '“Code” takes at most 5 characters; this has 6.',
        );
        expect(refusal(code(10, 'email'), 'grace@navy.mil')).toBe(
            '“Code” takes at most 10 characters; this has 14.',
        );
    });

    it('counts characters, not code units, and lets the longest through', () => {
        expect(refusal(code(5), 'AB-12')).toBeNull();
        expect(refusal(code(5), 'กขคงจ')).toBeNull();
        expect(refusal(code(null), 'any length at all')).toBeNull();
    });

    it('gives the box its maxlength only on words columns', () => {
        expect(longestOf(code(5))).toBe(5);
        expect(longestOf(code(5, 'phone'))).toBe(5);
        expect(longestOf(code(5, 'integer'))).toBeUndefined();
        expect(longestOf(code(null))).toBeUndefined();
    });
});

describe('a column that takes each value once', () => {
    const code: ColumnMeta = {
        name: 'code',
        label: 'Code',
        type: 'varchar',
        isPrimary: false,
        limits: { unique: true },
    };
    const rows = [
        { id: 1, code: 'AB-1', price: 12.5 },
        { id: 2, code: '', price: null },
        { id: 3, code: null, price: 7 },
    ];

    it('refuses a value another row has, whatever its case, in the server’s words', () => {
        expect(refusal(code, 'ab-1', rows, 2)).toBe(
            '“Code” already has “ab-1” (ID 1); each value can be in one row only.',
        );
        expect(takenBy(code, 'AB-1', rows, 1)).toBeUndefined();
        expect(refusal(code, 'AB-2', rows, 2)).toBeNull();
        // Empty cells never count as the same
        expect(refusal(code, '', rows, 1)).toBeNull();
    });

    it('compares numbers as numbers, and means nothing when not set', () => {
        const unique = price({ unique: true });

        expect(takenBy(unique, '12.50', rows, 3)?.id).toBe(1);
        expect(takenBy(price(null), 12.5, rows, 3)).toBeUndefined();
        // A boolean can't be made unique
        expect(
            takenBy({ ...code, type: 'boolean' }, 'AB-1', rows, 2),
        ).toBeUndefined();
    });

    it('says which value rows already share before it can be turned on', () => {
        expect(repeatedIn(code, rows)).toBeNull();
        expect(
            repeatedIn(code, [...rows, { id: 4, code: 'ab-1', price: 1 }]),
        ).toBe(
            '“Code” has “AB-1” in 2 rows, but takes each value once: choose which to keep.',
        );
    });

    it('marks each row that shares a value with the others it shares with', () => {
        const repeats = repeatsOf(
            [code, price({ unique: true })],
            [...rows, { id: 4, code: 'ab-1', price: 7 }],
        );

        expect(Object.fromEntries(repeats)).toEqual({
            1: { code: [4] },
            3: { price: [4] },
            4: { code: [1], price: [3] },
        });
        // Not unique: nothing marked
        expect(repeatsOf([{ ...code, limits: null }], rows).size).toBe(0);
    });
});
