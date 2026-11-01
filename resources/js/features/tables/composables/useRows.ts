import { computed } from 'vue';
import type { RowData } from '@/types';
import { rows, columns, selectedRowIds } from './useTableState';
import { useTableFilters } from './useTableFilters';
import { useTableHistory } from './useTableHistory';
import { useTableSort } from './useTableSort';

export function useRows() {
    const history = useTableHistory();
    const { applyFiltering } = useTableFilters();
    const { applySorting } = useTableSort();

    const isAllSelected = computed(() => {
        return (
            rows.value.length > 0 &&
            selectedRowIds.value.length === filteredRows.value.length
        );
    });

    const isPartiallySelected = computed(() => {
        return (
            selectedRowIds.value.length > 0 &&
            selectedRowIds.value.length < filteredRows.value.length
        );
    });

    // The rows as the grid shows them, searched, filtered and sorted
    const filteredRows = computed(() =>
        applySorting(applyFiltering(rows.value)),
    );

    // An id after every row's, for a row made here rather than by the server
    const nextRowId = () =>
        rows.value.length ? Math.max(...rows.value.map((r) => r.id)) + 1 : 1;

    const addRow = (customData?: Partial<RowData>): RowData => {
        history.commit();

        const newRow: RowData = { id: nextRowId(), ...customData };

        columns.value.forEach((col) => {
            if (!col.isPrimary && newRow[col.name] === undefined) {
                if (col.defaultValue !== undefined)
                    newRow[col.name] = col.defaultValue;
                else if (col.type === 'boolean') newRow[col.name] = false;
                else if (
                    [
                        'integer',
                        'numeric',
                        'currency',
                        'percent',
                        'rating',
                    ].includes(col.type)
                )
                    newRow[col.name] = null;
                else if (col.type === 'multi_select') newRow[col.name] = [];
                else if (col.type === 'location') newRow[col.name] = null;
                else newRow[col.name] = '';
            }
        });

        rows.value.push(newRow);
        return newRow;
    };

    const patchCellValue = (
        rowId: number,
        columnName: string,
        newValue: any,
        rowIndex?: number,
    ): void => {
        const targetIdx =
            rowIndex !== undefined
                ? rowIndex
                : rows.value.findIndex((r) => r.id === rowId);
        if (targetIdx === -1) return;

        // Avoid pushing redundant history snapshots if old text state aligns perfectly
        if (rows.value[targetIdx][columnName] === newValue) return;

        history.commit();
        rows.value[targetIdx][columnName] = newValue;
    };

    const duplicateRow = (rowId: number): void => {
        const targetRow = rows.value.find((r) => r.id === rowId);
        if (!targetRow) return;

        history.commit();
        const clonedRow: RowData = {
            ...JSON.parse(JSON.stringify(targetRow)),
            id: nextRowId(),
        };
        if (clonedRow.full_name)
            clonedRow.full_name = `${clonedRow.full_name} (Copy)`;

        const index = rows.value.findIndex((r) => r.id === rowId);
        rows.value.splice(index + 1, 0, clonedRow);
    };

    const deleteRow = (rowId: number, rowIndex?: number): void => {
        history.commit();
        if (rowIndex !== undefined && rows.value[rowIndex]?.id === rowId) {
            rows.value.splice(rowIndex, 1);
        } else {
            const idx = rows.value.findIndex((r) => r.id === rowId);
            if (idx !== -1) rows.value.splice(idx, 1);
        }
        selectedRowIds.value = selectedRowIds.value.filter(
            (id) => id !== rowId,
        );
    };

    const deleteSelectedRows = (): void => {
        if (selectedRowIds.value.length === 0) return;

        history.commit();
        const idsToDelete = new Set(selectedRowIds.value);
        rows.value = rows.value.filter((r) => !idsToDelete.has(r.id));
        selectedRowIds.value = [];
    };

    const toggleRowSelection = (rowId: number): void => {
        const idx = selectedRowIds.value.indexOf(rowId);
        if (idx === -1) {
            selectedRowIds.value.push(rowId);
        } else {
            selectedRowIds.value.splice(idx, 1);
        }
    };

    const selectAllRows = (selected: boolean): void => {
        selectedRowIds.value = selected
            ? filteredRows.value.map((r) => r.id)
            : [];
    };

    return {
        filteredRows,
        isAllSelected,
        isPartiallySelected,
        addRow,
        patchCellValue,
        duplicateRow,
        deleteRow,
        deleteSelectedRows,
        toggleRowSelection,
        selectAllRows,
    };
}
