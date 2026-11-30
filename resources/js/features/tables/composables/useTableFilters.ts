import { cellText } from './cellText';
import { computed } from 'vue';
import {
    conditionCount,
    isGrouped,
    rowPasses,
} from '@/features/tables/lib/filterGroups';
import type {
    FilterMatch,
    FilterTree,
} from '@/features/tables/lib/filterGroups';
import { repeats } from './repeats';
import {
    filterGroups,
    filterMatch,
    filters,
    onlyRepeated,
    searchQuery,
} from './useTableState';
import { useColumns } from './useColumns';
import type { TableFilter, RowData } from '@/types';

export function useTableFilters() {
    const { visibleColumns } = useColumns();

    const addFilter = (filter?: Partial<TableFilter>): void => {
        const firstCol = visibleColumns.value[0]?.name || 'id';
        filters.value.push({
            id: String(Date.now() + Math.random()),
            column: filter?.column || firstCol,
            operator: filter?.operator || 'contains',
            value: filter?.value || '',
        });
    };

    const updateFilter = (id: string, updates: Partial<TableFilter>): void => {
        const f = filters.value.find((item) => item.id === id);
        if (f) Object.assign(f, updates);
    };

    const removeFilter = (id: string): void => {
        filters.value = filters.value.filter((f) => f.id !== id);
    };

    const tree = computed<FilterTree>(() => ({
        match: filterMatch.value,
        filters: filters.value,
        groups: filterGroups.value,
    }));

    const newCondition = (): TableFilter => ({
        id: String(Date.now() + Math.random()),
        column: visibleColumns.value[0]?.name || 'id',
        operator: 'contains',
        value: '',
    });

    const addGroup = (match: FilterMatch = 'or'): void => {
        filterGroups.value.push({
            id: String(Date.now() + Math.random()),
            match,
            filters: [newCondition()],
        });
    };

    const removeGroup = (id: string): void => {
        filterGroups.value = filterGroups.value.filter(
            (group) => group.id !== id,
        );
    };

    const addToGroup = (id: string): void => {
        filterGroups.value
            .find((group) => group.id === id)
            ?.filters.push(newCondition());
    };

    const removeFromGroup = (id: string, filterId: string): void => {
        const group = filterGroups.value.find((each) => each.id === id);

        if (group) {
            group.filters = group.filters.filter(
                (filter) => filter.id !== filterId,
            );
        }
    };

    const applyFiltering = (rawRows: RowData[]): RowData[] => {
        let result = [...rawRows];

        // 1. Fuzzy Text Query Scanner Loop
        if (searchQuery.value.trim()) {
            const query = searchQuery.value.trim().toLowerCase();
            result = result.filter((row) => {
                return visibleColumns.value.some((col) => {
                    const val = row[col.name];
                    if (val === null || val === undefined) return false;
                    if (Array.isArray(val))
                        return val.some((v) =>
                            String(v).toLowerCase().includes(query),
                        );
                    return cellText(val).toLowerCase().includes(query);
                });
            });
        }

        // 2. Structured Operator Matrix Evaluation Loop
        if (conditionCount(tree.value) > 0) {
            result = result.filter((row) => rowPasses(row, tree.value));
        }

        // 3. Only rows sharing a value in a unique column, counted over all of them
        if (onlyRepeated.value) {
            result = result.filter((row) => repeats.value.has(row.id));
        }

        return result;
    };

    return {
        filters,
        filterMatch,
        filterGroups,
        filterCount: computed(() => conditionCount(tree.value)),
        filtersGrouped: computed(() => isGrouped(tree.value)),
        addGroup,
        removeGroup,
        addToGroup,
        removeFromGroup,
        addFilter,
        updateFilter,
        removeFilter,
        applyFiltering,
        clearFilters: () => {
            filters.value = [];
            filterMatch.value = 'and';
            filterGroups.value = [];
        },
    };
}
