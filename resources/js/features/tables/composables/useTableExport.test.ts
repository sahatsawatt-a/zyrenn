import { describe, expect, it } from 'vitest';
import type { ColumnMeta, RowData } from '@/types';
import { useTableExport } from './useTableExport';

const column = (name: string): ColumnMeta => ({
    name,
    label: name,
    type: 'varchar',
    isPrimary: false,
});

describe('a table as CSV', () => {
    const { toCsv } = useTableExport();
    const csv = (value: unknown) =>
        toCsv([column('a')], [{ id: 1, a: value } as RowData]).split('\r\n')[1];

    it('keeps words that would open as a formula as words', () => {
        expect(csv('=HYPERLINK("http://x","click")')).toBe(
            '"\'=HYPERLINK(""http://x"",""click"")"',
        );
        expect(csv('+1+1')).toBe("'+1+1");
        expect(csv('@SUM(A1)')).toBe("'@SUM(A1)");
        expect(csv('-cmd')).toBe("'-cmd");
        expect(csv('\tTab')).toBe("'\tTab");
    });

    it('leaves numbers, however they came, and ordinary words as they are', () => {
        expect(csv(-12.5)).toBe('-12.5');
        expect(csv('-12.5')).toBe('-12.5');
        expect(csv('+7')).toBe('+7');
        expect(csv('Roof, west side')).toBe('"Roof, west side"');
        expect(csv('ม้านั่ง')).toBe('ม้านั่ง');
    });
});
