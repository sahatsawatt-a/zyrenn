import { describe, expect, it } from 'vitest';
import { cellPasses, compareCell } from './filterCompare';

describe('compareCell', () => {
    it('puts numbers in order, whether kept as numbers or words', () => {
        expect(compareCell(5, '3')).toBeGreaterThan(0);
        expect(compareCell('5', '30')).toBeLessThan(0);
        expect(compareCell('1,000', '999')).toBeGreaterThan(0);
        expect(compareCell(3, '3')).toBe(0);
    });

    it('puts dates in order', () => {
        expect(compareCell('2026-03-01', '2026-02-15')).toBeGreaterThan(0);
        expect(compareCell('2026-01-31', '2026-02-15')).toBeLessThan(0);
        expect(compareCell('2026-02-15', '2026-02-15')).toBe(0);
    });

    it('takes a date and a time against a date', () => {
        expect(compareCell('2026-03-01T10:00', '2026-02-15')).toBeGreaterThan(
            0,
        );
    });

    it('leaves out what is empty or of another kind', () => {
        expect(compareCell(null, '3')).toBeNull();
        expect(compareCell('', '3')).toBeNull();
        expect(compareCell(undefined, '2026-01-01')).toBeNull();
        expect(compareCell('hello', '3')).toBeNull();
        expect(compareCell('2026-01-01', '3')).toBeNull();
        expect(compareCell(5, '2026-01-01')).toBeNull();
        expect(compareCell(5, '')).toBeNull();
        expect(compareCell(['a'], '3')).toBeNull();
    });
});

describe('cellPasses', () => {
    it('finds words whatever the case, in a list too', () => {
        expect(cellPasses('Roof repair', 'contains', 'ROOF')).toBe(true);
        expect(cellPasses(['Red', 'Blue'], 'contains', 'blu')).toBe(true);
        expect(cellPasses('Roof', 'not_contains', 'door')).toBe(true);
        expect(cellPasses(['Red'], 'not_contains', 'red')).toBe(false);
    });

    it('takes a number or a day as the same however it is written', () => {
        expect(cellPasses('roof', 'equals', 'ROOF ')).toBe(true);
        expect(cellPasses(1000, 'equals', '1,000')).toBe(true);
        expect(cellPasses('1000.00', 'equals', '1000')).toBe(true);
        expect(cellPasses('2026-03-10', 'equals', '2026-03-10')).toBe(true);
        expect(cellPasses('2026-03-10', 'not_equals', '2026-03-11')).toBe(true);
        expect(cellPasses(true, 'equals', 'true')).toBe(true);
        expect(cellPasses(false, 'not_equals', 'true')).toBe(true);
    });

    it('knows what is empty', () => {
        for (const cell of [null, undefined, '', []]) {
            expect(cellPasses(cell, 'is_empty', '')).toBe(true);
            expect(cellPasses(cell, 'is_not_empty', '')).toBe(false);
        }

        expect(cellPasses(0, 'is_empty', '')).toBe(false);
        expect(cellPasses(false, 'is_not_empty', '')).toBe(true);
    });

    it('puts numbers and dates in order, and an empty cell in none', () => {
        expect(cellPasses(5, 'gt', '3')).toBe(true);
        expect(cellPasses('2026-03-01', 'lt', '2026-04-01')).toBe(true);
        expect(cellPasses(null, 'gt', '3')).toBe(false);
        expect(cellPasses(null, 'lt', '3')).toBe(false);
    });

    it('takes both ends of a between in, either way round', () => {
        expect(cellPasses(5, 'between', '1', '5')).toBe(true);
        expect(cellPasses(1, 'between', '1', '5')).toBe(true);
        expect(cellPasses(6, 'between', '1', '5')).toBe(false);
        expect(cellPasses(3, 'between', '5', '1')).toBe(true);
        expect(
            cellPasses('2026-03-10', 'between', '2026-03-01', '2026-03-31'),
        ).toBe(true);
        expect(
            cellPasses('2026-04-10', 'between', '2026-03-01', '2026-03-31'),
        ).toBe(false);
    });

    it('finds nothing between ends it cannot read', () => {
        expect(cellPasses(3, 'between', '1', '')).toBe(false);
        expect(cellPasses(null, 'between', '1', '5')).toBe(false);
        expect(cellPasses('abc', 'between', '1', '5')).toBe(false);
    });
});
