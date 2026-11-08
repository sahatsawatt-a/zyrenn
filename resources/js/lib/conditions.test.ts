import { describe, expect, it } from 'vitest';
import { fromFormula, literal, toFormula } from './conditions';
import type { Condition } from './conditions';

describe('a condition in plain words, and its formula', () => {
    it('writes rows as the formula reads them', () => {
        const condition: Condition = {
            join: 'and',
            rows: [
                { left: 'input.status', op: 'is', right: 'paid' },
                { left: 'input.total', op: 'more', right: '100' },
            ],
        };

        expect(toFormula(condition)).toBe(
            'input.status = "paid" and input.total > 100',
        );
        expect(
            toFormula({
                join: 'or',
                rows: [
                    { left: 'a', op: 'at_least', right: 'b', name: true },
                    { left: 'trigger.note', op: 'empty', right: '' },
                    { left: 'trigger.name', op: 'not_contains', right: 'test' },
                ],
            }),
        ).toBe(
            'a >= b or coalesce(trigger.note, "") = "" or not contains(trigger.name, "test")',
        );
    });

    it('writes a number or true as itself, other words quoted', () => {
        expect(literal('12.5')).toBe('12.5');
        expect(literal('TRUE')).toBe('true');
        expect(literal('say "hi"')).toBe(`'say "hi"'`);
        expect(literal('12 kg')).toBe('"12 kg"');
    });

    it('reads back what it writes, every kind', () => {
        const formulas = [
            'input.status = "paid" and input.total > 100',
            'V != 5',
            'a >= b or a <= 2',
            'contains(trigger.subject, "invoice")',
            'not contains(trigger.subject, "test") and starts(trigger.from, "shop")',
            'coalesce(trigger.body.folder, "") = "" or coalesce(env.key, "") != ""',
            'node("check").ok = true',
            'trigger.total < -3',
        ];

        for (const formula of formulas) {
            const read = fromFormula(formula);

            expect(read, formula).not.toBeNull();
            expect(toFormula(read!), formula).toBe(formula);
        }
    });

    it('reads the old spellings too', () => {
        expect(toFormula(fromFormula("V <> 'x'")!)).toBe('V != "x"');
        expect(toFormula(fromFormula('V == 2')!)).toBe('V = 2');
    });

    it('leaves alone what the words cannot say', () => {
        for (const formula of [
            'a + b > 3',
            '(a > 1) and b < 2',
            'a > 1 and b < 2 or c = 3',
            'if(a > 1, true, false)',
            'sum(a) > 1',
            'a > ',
            'a',
            '"open',
        ]) {
            expect(fromFormula(formula), formula).toBeNull();
        }
    });

    it('reads nothing as no rows yet', () => {
        expect(fromFormula('  ')).toEqual({ join: 'and', rows: [] });
        expect(
            toFormula({
                join: 'and',
                rows: [{ left: '', op: 'is', right: 'x' }],
            }),
        ).toBe('');
    });
});
