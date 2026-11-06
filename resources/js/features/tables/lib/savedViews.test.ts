import { describe, expect, it } from 'vitest';
import { fitted, sameSettings } from './savedViews';
import type { ViewSettings } from './savedViews';

const settings = (over: Partial<ViewSettings> = {}): ViewSettings => ({
    filters: [{ id: 'a', column: 'cost', operator: 'gt', value: '100' }],
    match: 'or',
    groups: [
        {
            id: 'g',
            match: 'and',
            filters: [
                { id: 'b', column: 'job', operator: 'contains', value: 'oo' },
            ],
        },
    ],
    sort: { column: 'cost', direction: 'desc' },
    hidden: ['cost', 'due'],
    view: 'chart',
    options: { x: 'job', y: ['cost', 'due'], chart: 'line', sum: 'avg' },
    ...over,
});
const columns = (...names: string[]) => names.map((name) => ({ name }));

describe('fitted', () => {
    it('keeps everything while its columns are all there', () => {
        const all = columns('job', 'cost', 'due');

        expect(fitted(settings(), all)).toEqual(settings());
    });

    it('leaves out whatever names a column taken away', () => {
        const out = fitted(settings(), columns('job', 'due'));

        expect(out.filters).toEqual([]);
        expect(out.groups[0].filters).toHaveLength(1);
        expect(out.sort).toBeNull();
        expect(out.hidden).toEqual(['due']);
        expect(out.options).toEqual({
            x: 'job',
            y: ['due'],
            chart: 'line',
            sum: 'avg',
        });

        const noJob = fitted(settings(), columns('cost'));

        expect(noJob.groups[0].filters).toEqual([]);
        expect(noJob.options.x).toBeUndefined();
    });

    it('hands out copies, so changing what is on screen leaves the view as it was', () => {
        const kept = settings();
        const out = fitted(kept, columns('job', 'cost', 'due'));

        out.filters[0].value = '5';
        out.groups[0].filters[0].value = 'x';

        expect(kept.filters[0].value).toBe('100');
        expect(kept.groups[0].filters[0].value).toBe('oo');
    });

    it('makes do with a view from before something was kept', () => {
        const out = fitted({} as ViewSettings, columns('job'));

        expect(out).toEqual({
            filters: [],
            match: 'and',
            groups: [],
            sort: null,
            hidden: [],
            view: 'grid',
            options: {},
        });
    });
});

describe('sameSettings', () => {
    it('takes no notice of ids, or the order keys come back in', () => {
        const back = settings({
            filters: [
                { id: 'z', value: '100', operator: 'gt', column: 'cost' },
            ],
            hidden: ['due', 'cost'],
            options: {
                sum: 'avg',
                chart: 'line',
                y: ['cost', 'due'],
                x: 'job',
            },
        });

        expect(sameSettings(settings(), back)).toBe(true);
    });

    it('sees every real difference', () => {
        for (const over of [
            { match: 'and' },
            { view: 'grid' },
            { sort: null },
            { hidden: ['cost'] },
            { filters: [] },
            { groups: [] },
            { options: { x: 'job', y: ['cost'], chart: 'bar' } },
            {
                filters: [
                    { id: 'a', column: 'cost', operator: 'gt', value: '101' },
                ],
            },
        ] as Partial<ViewSettings>[]) {
            expect(sameSettings(settings(), settings(over))).toBe(false);
        }
    });

    it('keeps the order of y, which is the order drawn', () => {
        expect(
            sameSettings(
                settings(),
                settings({
                    options: {
                        x: 'job',
                        y: ['due', 'cost'],
                        chart: 'line',
                        sum: 'avg',
                    },
                }),
            ),
        ).toBe(false);
    });
});
