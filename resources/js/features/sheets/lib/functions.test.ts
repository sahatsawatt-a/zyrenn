import { describe, expect, it } from 'vitest';
import { parseFormulaState, SPREADSHEET_FUNCTIONS } from './functions';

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
});
