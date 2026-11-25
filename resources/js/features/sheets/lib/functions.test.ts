import { describe, expect, it } from 'vitest';
import {
    autoCloseFormula,
    parseFormulaState,
    POPULAR_FUNCTIONS,
    SPREADSHEET_FUNCTIONS,
    suggestContextFormula,
} from './functions';

describe('Spreadsheet functions & fx helper', () => {
    it('has full function documentation with examples and args', () => {
        expect(SPREADSHEET_FUNCTIONS.SUM).toBeDefined();
        expect(SPREADSHEET_FUNCTIONS.SUM.args.length).toBeGreaterThan(0);
        expect(SPREADSHEET_FUNCTIONS.VLOOKUP).toBeDefined();
        expect(SPREADSHEET_FUNCTIONS.IF).toBeDefined();
    });

    it('returns null for non-formula text', () => {
        expect(parseFormulaState('12345')).toBeNull();
        expect(parseFormulaState('Hello world')).toBeNull();
    });

    it('returns popular functions when just = is typed (like Google Sheets & Excel)', () => {
        const state = parseFormulaState('=');
        expect(state?.mode).toBe('suggest');
        if (state?.mode === 'suggest') {
            expect(state.query).toBe('');
            expect(state.items.length).toBe(POPULAR_FUNCTIONS.length);
            expect(state.items[0].name).toBe('SUM');
        }
    });

    it('identifies suggestions when typing a formula function prefix', () => {
        const state = parseFormulaState('=SU');
        expect(state?.mode).toBe('suggest');
        if (state?.mode === 'suggest') {
            expect(state.query).toBe('SU');
            expect(state.items.some((f) => f.name === 'SUM')).toBe(true);
        }
    });

    it('identifies active function and first argument when opening parenthesis', () => {
        const state = parseFormulaState('=SUM(');
        expect(state?.mode).toBe('arg');
        if (state?.mode === 'arg') {
            expect(state.fn.name).toBe('SUM');
            expect(state.argIndex).toBe(0);
            expect(state.currentArg?.name).toBe('value1');
        }
    });

    it('tracks active argument index across commas', () => {
        const state = parseFormulaState('=VLOOKUP(A2, B2:E10, ');
        expect(state?.mode).toBe('arg');
        if (state?.mode === 'arg') {
            expect(state.fn.name).toBe('VLOOKUP');
            expect(state.argIndex).toBe(2);
            expect(state.currentArg?.name).toBe('index');
        }
    });

    it('handles nested functions and tracks innermost active function', () => {
        const state = parseFormulaState('=IF(AND(A1>0, B1>0');
        expect(state?.mode).toBe('arg');
        if (state?.mode === 'arg') {
            expect(state.fn.name).toBe('AND');
            expect(state.argIndex).toBe(1);
        }
    });

    it('restores outer function once inner function parenthesis is closed', () => {
        const state = parseFormulaState('=IF(AND(A1>0, B1>0), ');
        expect(state?.mode).toBe('arg');
        if (state?.mode === 'arg') {
            expect(state.fn.name).toBe('IF');
            expect(state.argIndex).toBe(1);
            expect(state.currentArg?.name).toBe('value_if_true');
        }
    });

    it('ignores commas inside quoted strings', () => {
        const state = parseFormulaState('=CONCATENATE("hello, world", ');
        expect(state?.mode).toBe('arg');
        if (state?.mode === 'arg') {
            expect(state.fn.name).toBe('CONCATENATE');
            expect(state.argIndex).toBe(1);
        }
    });

    it('suggests contextual =SUM formula when numbers exist directly above', () => {
        const grid: Record<string, { v: string; t?: 'n' | 'd' | 'b' | 'e' }> = {
            '1:1': { v: '10', t: 'n' },
            '2:1': { v: '20', t: 'n' },
            '3:1': { v: '30', t: 'n' },
        };
        const suggestion = suggestContextFormula(
            (r, c) => grid[`${r}:${c}`] ?? null,
            4,
            1,
            () => 'A',
        );
        expect(suggestion).not.toBeNull();
        expect(suggestion?.formula).toBe('=SUM(A1:A3)');
    });

    it('suggests contextual =SUM formula when numbers exist directly to the left', () => {
        const grid: Record<string, { v: string; t?: 'n' | 'd' | 'b' | 'e' }> = {
            '2:1': { v: '100', t: 'n' },
            '2:2': { v: '200', t: 'n' },
        };
        const colNames = ['', 'A', 'B', 'C'];
        const suggestion = suggestContextFormula(
            (r, c) => grid[`${r}:${c}`] ?? null,
            2,
            3,
            (c) => colNames[c] ?? '',
        );
        expect(suggestion).not.toBeNull();
        expect(suggestion?.formula).toBe('=SUM(A2:B2)');
    });

    it('auto-closes unclosed parentheses in formulas', () => {
        expect(autoCloseFormula('=SUM(A1:A10')).toBe('=SUM(A1:A10)');
        expect(autoCloseFormula('=IF(AND(A1>0, B1>0), 1, 0')).toBe(
            '=IF(AND(A1>0, B1>0), 1, 0)',
        );
        expect(autoCloseFormula('=SUM(A1:A10)')).toBe('=SUM(A1:A10)');
        expect(autoCloseFormula('Hello world')).toBe('Hello world');
    });
});
