import { describe, expect, it } from 'vitest';
import type { ColumnMeta } from '@/types';
import { refusal } from './limits';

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
