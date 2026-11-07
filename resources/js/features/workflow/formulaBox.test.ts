import { describe, expect, it } from 'vitest';
import type { Sample } from '@/features/workflow/composables/useTestData';
import { workflowChips, workflowOptions, workflowSlips } from './formulaBox';

const samples: Sample[] = [
    {
        name: 'trigger',
        value: { order: { total: 120 }, text: 'hi' },
        reached: true,
    },
    { name: 'node("fetch")', value: { items: [1] }, reached: true, id: 'f1' },
    { name: 'env', value: { api: 'https://test.example' }, reached: true },
    { name: 'input', value: null, reached: false },
];

describe('a workflow’s names in the formula box', () => {
    it('offers the roots and every path the test data gives', () => {
        const inserts = workflowOptions(samples).map((one) => one.insert);

        expect(inserts.slice(0, 3)).toEqual(['trigger', 'input', 'env']);
        expect(inserts).toContain('trigger.order.total');
        expect(inserts).toContain('node("fetch").items');
        expect(workflowChips(samples).map((one) => one.label)).toEqual([
            'trigger',
            'node("fetch")',
            'env',
        ]);
    });

    it('points out a mistyped root or an unknown value, with what was meant', () => {
        const slips = workflowSlips(
            'trigeer.order.total + env.apii + item + node("x").y',
            samples,
        );

        expect(slips.map((one) => [one.word, one.insert])).toEqual([
            ['trigeer.order.total', 'trigger.order.total'],
            ['env.apii', 'env.api'],
        ]);
        expect(
            workflowSlips('trigger.anything.deeper * env.api', samples),
        ).toEqual([]);
    });

    it('in a template, looks only inside {{ }}', () => {
        const slips = workflowSlips(
            'Dear trigeer, {{ trigeer.text }}',
            samples,
            true,
        );

        expect(slips).toHaveLength(1);
        expect(slips[0]).toMatchObject({
            word: 'trigeer.text',
            from: 17,
            to: 29,
            insert: 'trigger.text',
        });
    });
});
