import { describe, expect, it } from 'vitest';
import type { ColumnMeta } from '@/types';
import { numberText } from './formulas';
import { formatCurrency } from './useCellCell';

const column = (
    type: ColumnMeta['type'],
    more: Partial<ColumnMeta> = {},
): ColumnMeta => ({ name: 'n', label: 'N', type, isPrimary: false, ...more });

describe('a number column’s decimal places', () => {
    it('shows money to two places unless the column says', () => {
        expect(formatCurrency(1234.5, '฿')).toBe('฿1,234.50');
        expect(formatCurrency(1234.5, '฿', 0)).toBe('฿1,235');
        expect(formatCurrency(1234.5, '$', 3)).toBe('$1,234.500');
        expect(formatCurrency(1234.5, '$', null)).toBe('$1,234.50');
    });

    it('shows a plain number or a percent to exactly so many places', () => {
        expect(numberText(3.1, column('numeric', { decimals: 2 }))).toBe(
            '3.10',
        );
        expect(numberText(2 / 3, column('percent', { decimals: 1 }))).toBe(
            '0.7%',
        );
        expect(numberText(1234.5678, column('formula', { decimals: 0 }))).toBe(
            '1,235',
        );
        expect(
            numberText(
                9.999,
                column('formula', { currencySymbol: '€', decimals: 1 }),
            ),
        ).toBe('€10.0');
    });

    it('as usual, a number keeps up to four places it has', () => {
        expect(numberText(3.14159, column('numeric'))).toBe('3.1416');
        expect(numberText(3.1, column('numeric', { decimals: null }))).toBe(
            '3.1',
        );
    });
});
