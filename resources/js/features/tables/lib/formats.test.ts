import { describe, expect, it } from 'vitest';
import { formatOf } from './formats';
import type { FormatRule } from './formats';

const rule = (over: Partial<FormatRule>): FormatRule => ({
    id: 'r',
    column: 'cost',
    condition: 'gt',
    value: '100',
    upTo: '',
    tone: 'rose',
    scope: 'cell',
    ...over,
});
const row = { id: 1, cost: 900, due: '2026-03-10', job: 'Roof', note: '' };

describe('formatOf', () => {
    it('colours nothing with no rules, or none that fit', () => {
        expect(formatOf(undefined, row)).toEqual({ row: null, cells: {} });
        expect(formatOf([rule({ value: '5000' })], row)).toEqual({
            row: null,
            cells: {},
        });
    });

    it('colours a cell or the whole row', () => {
        expect(formatOf([rule({})], row).cells).toEqual({ cost: 'rose' });
        expect(formatOf([rule({ scope: 'row' })], row)).toEqual({
            row: 'rose',
            cells: {},
        });
    });

    it('gives a cell the colour of the first rule that fits', () => {
        const first = rule({ id: 'a', tone: 'sky' });
        const second = rule({ id: 'b', tone: 'amber', value: '1' });

        expect(formatOf([first, second], row).cells.cost).toBe('sky');
        expect(formatOf([second, first], row).cells.cost).toBe('amber');
    });

    it('lets an earlier cell rule stand against a later row rule, not the other way', () => {
        const cell = rule({ tone: 'sky' });
        const whole = rule({ scope: 'row', tone: 'amber' });

        expect(formatOf([cell, whole], row)).toEqual({
            row: 'amber',
            cells: { cost: 'sky' },
        });
        expect(formatOf([whole, cell], row)).toEqual({
            row: 'amber',
            cells: {},
        });
    });

    it('reads dates as dates, in every test that compares', () => {
        const on = (over: Partial<FormatRule>) =>
            formatOf([rule({ column: 'due', ...over })], row).cells.due;

        expect(on({ condition: 'gt', value: '2026-02-01' })).toBe('rose');
        expect(on({ condition: 'lt', value: '2026-02-01' })).toBeUndefined();
        expect(on({ condition: 'equals', value: '2026-03-10' })).toBe('rose');
        expect(
            on({
                condition: 'between',
                value: '2026-03-01',
                upTo: '2026-03-31',
            }),
        ).toBe('rose');
        expect(
            on({
                condition: 'between',
                value: '2026-04-01',
                upTo: '2026-04-30',
            }),
        ).toBeUndefined();
    });

    it('takes a rule still being filled in as colouring nothing', () => {
        expect(formatOf([rule({ value: '' })], row).cells).toEqual({});
        expect(
            formatOf([rule({ condition: 'contains', value: ' ' })], row).cells,
        ).toEqual({});
        expect(
            formatOf([rule({ condition: 'between', value: '1' })], row).cells,
        ).toEqual({});
    });

    it('needs no value to find what is empty or filled in', () => {
        expect(
            formatOf(
                [rule({ column: 'note', condition: 'is_empty', value: '' })],
                row,
            ).cells.note,
        ).toBe('rose');
        expect(
            formatOf(
                [rule({ column: 'job', condition: 'is_not_empty', value: '' })],
                row,
            ).cells.job,
        ).toBe('rose');
    });

    it('takes no notice of a column the row does not have', () => {
        expect(
            formatOf([rule({ column: 'gone', value: '1' })], row).cells,
        ).toEqual({});
    });
});
