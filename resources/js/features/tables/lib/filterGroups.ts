import { cellPasses } from '@/features/tables/composables/filterCompare';
import type { RowData, TableFilter } from '@/types';

// What a row has to meet: conditions joined by AND or OR, and besides them
// groups of conditions, each joined its own way. One level of groups is all
// there is. With no groups and AND, it is the plain list of filters, read
// exactly as it always was.

export type FilterMatch = 'and' | 'or';

export type TableFilterGroup = {
    id: string;
    match: FilterMatch;
    filters: TableFilter[];
};

export type FilterTree = {
    match: FilterMatch;
    filters: TableFilter[];
    groups: TableFilterGroup[];
};

const passes = (row: RowData, filter: TableFilter): boolean =>
    cellPasses(row[filter.column], filter.operator, filter.value);

/** Whether a condition is still being filled in, and so says nothing yet. */
const unfinished = (filter: TableFilter): boolean =>
    !filter.column ||
    (filter.operator !== 'is_empty' &&
        filter.operator !== 'is_not_empty' &&
        filter.value.trim() === '');

/** How many conditions there are, in groups too. */
export const conditionCount = (tree: FilterTree): number =>
    tree.filters.length +
    tree.groups.reduce((sum, group) => sum + group.filters.length, 0);

/** Whether it is more than the plain list of filters. */
export const isGrouped = (tree: FilterTree): boolean =>
    tree.match === 'or' || tree.groups.length > 0;

export function rowPasses(row: RowData, tree: FilterTree): boolean {
    // The plain list: every filter, as they have always been read
    if (!isGrouped(tree)) {
        return tree.filters.every(
            (filter) => !filter.column || passes(row, filter),
        );
    }

    // Each part says yes or no; one with nothing in it yet says nothing
    const parts: boolean[] = [];

    for (const filter of tree.filters) {
        if (!unfinished(filter)) {
            parts.push(passes(row, filter));
        }
    }

    for (const group of tree.groups) {
        const inside = group.filters.filter((filter) => !unfinished(filter));

        if (inside.length) {
            parts.push(
                group.match === 'or'
                    ? inside.some((filter) => passes(row, filter))
                    : inside.every((filter) => passes(row, filter)),
            );
        }
    }

    if (!parts.length) {
        return true;
    }

    return tree.match === 'or' ? parts.some(Boolean) : parts.every(Boolean);
}
