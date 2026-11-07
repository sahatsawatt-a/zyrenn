import { describe, expect, it } from 'vitest';
import {
    formulaSpans,
    inFormula,
    namesUsed,
    slipsFrom,
    suggestFrom,
    typedAt,
} from './formulaBox';
import type { BoxOption } from './formulaBox';

const paths: BoxOption[] = [
    'trigger.order',
    'trigger.order.total',
    'trigger.text',
    'env.api',
].map((insert) => ({ kind: 'name', label: insert, insert, hint: '' }));

describe('dotted paths, as a workflow writes names', () => {
    it('takes a path typed as one word, but not a part of a call', () => {
        expect(typedAt('trigger.or', 10, { dotted: true })).toEqual({
            word: 'trigger.or',
            from: 0,
            bracket: false,
        });
        expect(typedAt('trigger.or', 10).word).toBe('');
        expect(typedAt('node("a").to', 12, { dotted: true }).word).toBe('');
    });

    it('offers the paths going on from it, and functions', () => {
        const { from, items } = suggestFrom(
            '1 + trigger.o',
            13,
            paths,
            { len: 'len(text or list)' },
            { dotted: true },
        );

        expect(from).toBe(4);
        expect(items.map((one) => one.insert)).toEqual([
            'trigger.order',
            'trigger.order.total',
        ]);
        expect(
            suggestFrom('le', 2, paths, { len: 'len(text or list)' }).items[0]
                .insert,
        ).toBe('len(');
    });

    it('finds the names a formula uses, a path whole', () => {
        expect(
            namesUsed(
                'trigger.order.total * 2 + node("x").price + len(input.items)',
                { dotted: true },
            ).map((one) => one.word),
        ).toEqual(['trigger.order.total', 'input.items']);
    });
});

describe('slips', () => {
    it('points out what is unknown, or only what has a likely meaning', () => {
        const used = namesUsed('trigeer.total + item', { dotted: true });
        const roots = ['trigger', 'input', 'env'];
        const known = (one: { word: string }) =>
            roots.includes(one.word.split('.')[0]);
        const meaning = (one: { word: string }) => {
            const [root, ...rest] = one.word.split('.');
            const near = root === 'trigeer' ? 'trigger' : null;

            return near
                ? { meant: near, insert: [near, ...rest].join('.') }
                : null;
        };

        expect(slipsFrom(used, known, meaning).map((one) => one.word)).toEqual([
            'trigeer.total',
            'item',
        ]);
        expect(
            slipsFrom(used, known, meaning, false).map((one) => [
                one.word,
                one.insert,
            ]),
        ).toEqual([['trigeer.total', 'trigger.total']]);
    });
});

describe('a template’s formulas', () => {
    it('finds each {{ }} and whether the cursor is in one', () => {
        const text = 'Hi {{ trigger.name }}, see {{ env.api';

        expect(formulaSpans(text)).toEqual([
            { from: 5, to: 19 },
            { from: 29, to: text.length },
        ]);
        expect(inFormula(text, 10)).toBe(true);
        expect(inFormula(text, 22)).toBe(false);
        expect(inFormula(text, text.length)).toBe(true);
    });
});
