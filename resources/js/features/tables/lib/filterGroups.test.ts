import { describe, expect, it } from 'vitest';
import { conditionCount, isGrouped, rowPasses } from './filterGroups';
import type { FilterTree, TableFilterGroup } from './filterGroups';
import type { FilterOperator, TableFilter } from '@/types';

const when = (
    column: string,
    operator: FilterOperator,
    value = '',
): TableFilter => ({
    id: `${column}${operator}${value}`,
    column,
    operator,
    value,
});

const group = (
    match: 'and' | 'or',
    ...filters: TableFilter[]
): TableFilterGroup => ({ id: match, match, filters });

const tree = (over: Partial<FilterTree>): FilterTree => ({
    match: 'and',
    filters: [],
    groups: [],
    ...over,
});

const roof = { id: 1, job: 'Roof', cost: 900, due: '2026-01-10', who: '' };
const door = { id: 2, job: 'Door', cost: 40, due: '2026-03-10', who: 'Ada' };
const paint = { id: 3, job: 'Paint', cost: 250, due: null, who: 'Bo' };
const all = [roof, door, paint];
const jobs = (shape: FilterTree) =>
    all.filter((row) => rowPasses(row, shape)).map((row) => row.job);

describe('rowPasses', () => {
    it('lets everything through with nothing asked', () => {
        expect(jobs(tree({}))).toEqual(['Roof', 'Door', 'Paint']);
    });

    it('reads the plain list as it always was', () => {
        const filters = [
            when('cost', 'gt', '100'),
            when('job', 'contains', 'r'),
        ];

        expect(jobs(tree({ filters }))).toEqual(['Roof']);
        // Half typed, as it was: > with nothing typed matches nothing
        expect(jobs(tree({ filters: [when('cost', 'gt')] }))).toEqual([]);
        // A filter on no column is passed over
        expect(jobs(tree({ filters: [when('', 'contains', 'x')] }))).toEqual([
            'Roof',
            'Door',
            'Paint',
        ]);
    });

    it('takes any of them with OR', () => {
        const filters = [
            when('job', 'equals', 'Door'),
            when('cost', 'gt', '800'),
        ];

        expect(jobs(tree({ match: 'or', filters }))).toEqual(['Roof', 'Door']);
    });

    it('takes a group as one condition: A and (B or C)', () => {
        expect(
            jobs(
                tree({
                    filters: [when('cost', 'gt', '100')],
                    groups: [
                        group(
                            'or',
                            when('who', 'is_empty'),
                            when('job', 'contains', 'pai'),
                        ),
                    ],
                }),
            ),
        ).toEqual(['Roof', 'Paint']);
    });

    it('takes a group of AND inside an OR: A or (B and C)', () => {
        expect(
            jobs(
                tree({
                    match: 'or',
                    filters: [when('job', 'equals', 'Door')],
                    groups: [
                        group(
                            'and',
                            when('cost', 'gt', '100'),
                            when('who', 'is_not_empty'),
                        ),
                    ],
                }),
            ),
        ).toEqual(['Door', 'Paint']);
    });

    it('reads dates as dates in a group', () => {
        expect(
            jobs(
                tree({
                    match: 'or',
                    groups: [
                        group(
                            'and',
                            when('due', 'gt', '2026-02-01'),
                            when('due', 'lt', '2026-04-01'),
                        ),
                    ],
                }),
            ),
        ).toEqual(['Door']);
    });

    it('takes no notice of what is still being filled in, once grouped', () => {
        // A new OR condition doesn't show every row, or hide them all
        expect(
            jobs(
                tree({
                    match: 'or',
                    filters: [
                        when('job', 'equals', 'Door'),
                        when('job', 'contains'),
                    ],
                }),
            ),
        ).toEqual(['Door']);
        expect(
            jobs(
                tree({
                    filters: [when('job', 'equals', 'Door')],
                    groups: [group('and', when('cost', 'gt'))],
                }),
            ),
        ).toEqual(['Door']);
        expect(jobs(tree({ groups: [group('or')] }))).toEqual([
            'Roof',
            'Door',
            'Paint',
        ]);
        expect(
            jobs(tree({ match: 'or', filters: [when('job', 'contains')] })),
        ).toEqual(['Roof', 'Door', 'Paint']);
    });
});

describe('counting and telling', () => {
    it('counts conditions in groups too', () => {
        expect(
            conditionCount(
                tree({
                    filters: [when('job', 'contains', 'a')],
                    groups: [
                        group(
                            'or',
                            when('cost', 'gt', '1'),
                            when('cost', 'lt', '9'),
                        ),
                    ],
                }),
            ),
        ).toBe(3);
    });

    it('tells the plain list from a grouped one', () => {
        expect(isGrouped(tree({}))).toBe(false);
        expect(isGrouped(tree({ match: 'or' }))).toBe(true);
        expect(isGrouped(tree({ groups: [group('and')] }))).toBe(true);
    });
});
