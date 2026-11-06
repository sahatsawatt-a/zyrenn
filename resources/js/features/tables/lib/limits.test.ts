import { describe, expect, it } from 'vitest';
import type { ColumnMeta } from '@/types';
import { longestOf, refusal } from './limits';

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
