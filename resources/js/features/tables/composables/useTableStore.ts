import { computed, toRaw } from 'vue';
import { toast } from 'vue-sonner';
import type {
    ColumnMeta,
    ColumnOption,
    ColumnType,
    RowData,
    TableDensity,
    TableParameter,
} from '@/types';
import type { FormatRule } from '@/features/tables/lib/formats';
import { refusal, repeatedIn, uniqueOf } from '@/features/tables/lib/limits';
import { repeats } from './repeats';
import { useColumns } from './useColumns';
import { useRows } from './useRows';
import { useTableExport } from './useTableExport';
import { useTableFilters } from './useTableFilters';
import { useTableHistory } from './useTableHistory';
import { useTableSort } from './useTableSort';
import {
    activeTable,
    activeView,
    columns,
    density,
    filterGroups,
    filterMatch,
    filters,
    formatRules,
    isLoading,
    onlyRepeated,
    parameters,
    rows,
    searchQuery,
    savedViews,
    selectedRowIds,
    sort,
    storedHidden,
} from './useTableState';
import { useTableSync } from './useTableSync';

/**
 * Everything the grid does, in one place for its components to call.
 *
 * Each change happens here first, so the grid never waits, and is then handed
 * to useTableSync to save. The state underneath is shared, so the toolbar, the
 * header and a single cell all see the same table.
 */
export function useTableStore() {
    const colModule = useColumns();
    const rowModule = useRows();
    const filterModule = useTableFilters();
    const sortModule = useTableSort();
    const history = useTableHistory();
    const sync = useTableSync();
    const exporter = useTableExport();

    const filteredRows = computed(() =>
        sortModule.applySorting(filterModule.applyFiltering(rows.value)),
    );

    /**
     * Opens a table. Everything left over from the last one -- its search,
     * filters, selection and undo history -- goes, since the state is shared.
     * With no ref_id it is the demo, and nothing is saved.
     */
    const setInertiaStateData = (
        tableColumns: ColumnMeta[],
        tableRows: RowData[],
        refId: string,
        tableDensity: TableDensity = 'normal',
    ): void => {
        activeTable.value = refId;
        columns.value = tableColumns;
        rows.value = tableRows;
        density.value = tableDensity;
        searchQuery.value = '';
        filters.value = [];
        filterMatch.value = 'and';
        filterGroups.value = [];
        formatRules.value = [];
        savedViews.value = [];
        activeView.value = null;
        sort.value = null;
        selectedRowIds.value = [];
        onlyRepeated.value = false;
        history.clear();
    };

    // --------------------------------------------------------------- cells
    const patchCellValue = (
        rowId: number,
        columnName: string,
        newValue: unknown,
        rowIndex?: number,
    ): void => {
        const before = rows.value.find((row) => row.id === rowId)?.[columnName];
        const column = columns.value.find((item) => item.name === columnName);
        const refused = column
            ? refusal(column, newValue, rows.value, rowId)
            : null;

        // Outside its column's limits, or another row's in a unique one: said, and the cell keeps what it had
        if (refused) {
            toast.error(refused);

            return;
        }

        rowModule.patchCellValue(rowId, columnName, newValue, rowIndex);
        sync.cell(rowId, columnName, newValue);

        if (before !== newValue) {
            history.recordCell(
                `${rowId}:${columnName}`,
                before,
                newValue,
                (value) => putInCell(rowId, columnName, value),
            );
        }
    };

    // A cell set from undo or redo; gone quietly if the row has since gone
    const putInCell = (rowId: number, columnName: string, value: unknown) => {
        const row = rows.value.find((item) => item.id === rowId);
        const column = columns.value.find((item) => item.name === columnName);
        // A value from before the column had limits, or another row's since, can't be put back now
        const refused = column
            ? refusal(column, value, rows.value, rowId)
            : null;

        if (refused) {
            toast.error(refused);

            return;
        }

        if (row) {
            row[columnName] = value;
            sync.cell(rowId, columnName, value);
        }
    };

    // Rows are taken away and put back in the order they were asked for, so
    // an undo right after a delete can't reach the server before it
    let rowsSaved: Promise<unknown> = Promise.resolve();

    const removeRows = (ids: number[]): void => {
        const gone = new Set(ids);

        rows.value = rows.value.filter((row) => !gone.has(row.id));
        selectedRowIds.value = selectedRowIds.value.filter(
            (id) => !gone.has(id),
        );

        if (sync.saving.value) {
            rowsSaved = rowsSaved.then(() => sync.deleteRows(ids));
        }
    };

    // Rows back where they were, under the ids they had
    const restoreRows = (taken: { row: RowData; at: number }[]): void => {
        taken.forEach(({ row, at }) => {
            if (!rows.value.some((item) => item.id === row.id)) {
                rows.value.splice(Math.min(at, rows.value.length), 0, row);
            }
        });

        if (sync.saving.value) {
            rowsSaved = rowsSaved.then(() =>
                sync.restoreRows(taken.map(({ row }) => row)),
            );
        }
    };

    const recordNewRow = (row: RowData): void => {
        const at = rows.value.findIndex((item) => item.id === row.id);

        history.record({
            undo: () => removeRows([row.id]),
            redo: () => restoreRows([{ row, at }]),
        });
    };

    // ---------------------------------------------------------------- rows
    const addRow = async (): Promise<void> => {
        if (!sync.saving.value) {
            recordNewRow(rowModule.addRow());

            return;
        }

        // The server gives the row its id, so the grid waits for that one
        const saved = await sync.createRow();

        if (saved) {
            rows.value.push(saved.row);
            recordNewRow(saved.row);
        }
    };

    /**
     * Rows from a file, a part at a time, at the end. One undo takes them all
     * back. Answers how many went in; null when the first part was refused.
     */
    const importRows = async (
        values: Record<string, unknown>[],
    ): Promise<number | null> => {
        const IN_ONE_GO = 1000;
        const added: RowData[] = [];

        for (let at = 0; at < values.length; at += IN_ONE_GO) {
            const part = values.slice(at, at + IN_ONE_GO);
            const saved = sync.saving.value
                ? await sync.importRows(part)
                : {
                      rows: part.map((one) =>
                          rowModule.addRow(one as Partial<RowData>),
                      ),
                  };

            if (!saved) {
                break;
            }

            if (sync.saving.value) {
                rows.value.push(...saved.rows);
            }

            added.push(...saved.rows);
        }

        if (!added.length) {
            return null;
        }

        const ids = added.map((row) => row.id);
        const first = rows.value.findIndex((row) => row.id === ids[0]);

        history.record({
            undo: () => removeRows(ids),
            redo: () =>
                restoreRows(added.map((row, at) => ({ row, at: first + at }))),
        });

        return added.length;
    };

    const duplicateRow = async (rowId: number): Promise<void> => {
        if (!sync.saving.value) {
            rowModule.duplicateRow(rowId);

            return;
        }

        const saved = await sync.duplicateRow(rowId);

        if (saved) {
            const after = rows.value.findIndex((row) => row.id === rowId);
            rows.value.splice(after + 1, 0, saved.row);
            recordNewRow(saved.row);
        }
    };

    const deleteSelectedRows = (): void => {
        const ids = [...selectedRowIds.value];

        if (!ids.length) {
            return;
        }

        const chosen = new Set(ids);
        const taken = rows.value.flatMap((row, at) =>
            chosen.has(row.id) ? [{ row: { ...row }, at }] : [],
        );

        removeRows(ids);
        history.record({
            undo: () => restoreRows(taken),
            redo: () => removeRows(ids),
        });
    };

    const deleteRow = (rowId: number): void => {
        selectedRowIds.value = [rowId];
        deleteSelectedRows();
    };

    // ------------------------------------------------------------- columns
    const addColumn = async (
        name: string,
        label: string,
        type: ColumnType,
        options?: ColumnOption[],
        extra?: Partial<ColumnMeta>,
    ): Promise<void> => {
        if (!sync.saving.value) {
            colModule.addColumn(name, label, type, options, extra);

            return;
        }

        // The server names the column, from its label, so wait for that name
        const saved = await sync.createColumn({
            label: label || name,
            type,
            options: options ?? [],
            currencySymbol: extra?.currencySymbol,
            maxRating: extra?.maxRating,
            decimals: extra?.decimals,
            summary: extra?.summary,
        });

        if (saved) {
            columns.value.push(saved.column);
            rows.value.forEach((row) => {
                row[saved.column.name] = type === 'multi_select' ? [] : null;
            });
            history.clear();
        }
    };

    const updateColumn = async (
        columnName: string,
        updates: Partial<ColumnMeta>,
    ): Promise<void> => {
        const column = columns.value.find((item) => item.name === columnName);
        const before = column && structuredClone(toRaw(column));
        // Made to take each value once while rows share one: kept, and those rows marked to choose from
        const repeated =
            column && !uniqueOf(column) && updates.limits?.unique
                ? repeatedIn(
                      { ...column, type: updates.type ?? column.type },
                      rows.value,
                  )
                : null;

        if (repeated) {
            toast.warning(repeated, {
                description:
                    'Those rows are marked: show them, tick the ones to remove and delete them.',
            });
        }

        colModule.updateColumn(columnName, updates);

        // A change of kind rewrites what is stored, so it can't be taken back
        if (
            before &&
            updates.type !== undefined &&
            updates.type !== before.type
        ) {
            history.clear();
        } else if (before) {
            recordColumn(columnName, before, updates);
        }

        if (!sync.saving.value) {
            return;
        }

        const saved = await sync.updateColumn(columnName, {
            label: updates.label,
            type: updates.type,
            options: updates.options,
            currencySymbol: updates.currencySymbol,
            maxRating: updates.maxRating,
            decimals: updates.decimals,
            summary: updates.summary,
            limits: updates.limits,
        });
        const at = columns.value.findIndex((item) => item.name === columnName);

        // The server refused it: the column goes back to how it is stored
        if (!saved && before && at !== -1) {
            columns.value.splice(at, 1, before);
        }
    };

    /**
     * Adds a formula column, or changes one, once the server has taken its
     * formula: only it works the rows out. Answers why not, when it won't.
     */
    const saveFormulaColumn = async (
        existing: string | null,
        changes: Partial<ColumnMeta> & Pick<ColumnMeta, 'label'>,
    ): Promise<string | null> => {
        const sent = {
            label: changes.label,
            type: 'formula' as const,
            expression: changes.expression ?? '',
            summary: changes.summary ?? null,
            currencySymbol: changes.currencySymbol,
            decimals: changes.decimals ?? null,
        };

        if (!sync.saving.value) {
            return 'Formulas are worked out by the server; save the table first.';
        }

        try {
            const saved = await sync.attemptColumn(existing, sent);
            const at = columns.value.findIndex(
                (column) => column.name === saved.column.name,
            );

            if (at === -1) {
                columns.value.push(saved.column);
            } else {
                columns.value.splice(at, 1, saved.column);
            }

            history.clear();

            return null;
        } catch (error) {
            return error instanceof Error ? error.message : String(error);
        }
    };

    /** Sets the table's parameters; answers why not, when the server won't. */
    const saveParameters = async (
        next: TableParameter[],
    ): Promise<string | null> => {
        if (!sync.saving.value) {
            parameters.value = next;

            return null;
        }

        try {
            await sync.attemptTable({ parameters: next });
            parameters.value = next;

            return null;
        } catch (error) {
            return error instanceof Error ? error.message : String(error);
        }
    };

    // Rules are sent in the order they were set, so the last one is what stays
    let rulesSaved: Promise<unknown> = Promise.resolve();

    const putFormatRules = (next: FormatRule[]): void => {
        formatRules.value = next;

        if (sync.saving.value) {
            rulesSaved = rulesSaved.then(() =>
                sync.updateTable({ format_rules: next }),
            );
        }
    };

    /** The table's colour rules, changed in one step to undo. */
    const setFormatRules = (next: FormatRule[]): void => {
        const before = formatRules.value;

        putFormatRules(next);
        history.record({
            undo: () => putFormatRules(before),
            redo: () => putFormatRules(next),
        });
    };

    const deleteColumn = (columnName: string): void => {
        const column = columns.value.find((item) => item.name === columnName);

        if (!column || column.isPrimary) {
            return;
        }

        columns.value = columns.value.filter(
            (item) => item.name !== columnName,
        );

        if (sync.saving.value) {
            void sync.deleteColumn(columnName);
            history.clear();
        }
    };

    const duplicateColumn = (columnName: string): void => {
        const column = columns.value.find((item) => item.name === columnName);

        if (column) {
            // The column is copied; the values in it are not
            void addColumn(
                `${column.name}_copy`,
                `${column.label} (Copy)`,
                column.type,
                column.options,
                column,
            );
        }
    };

    // A column's settings set from undo or redo, and saved
    const putInColumn = (
        columnName: string,
        changes: Partial<ColumnMeta>,
    ): void => {
        const column = columns.value.find((item) => item.name === columnName);

        if (column) {
            Object.assign(column, changes);
            void sync.updateColumn(columnName, changes);
        }
    };

    const recordColumn = (
        columnName: string,
        before: ColumnMeta,
        after: Partial<ColumnMeta>,
    ): void => {
        const wasThen = Object.fromEntries(
            Object.keys(after).map((key) => [
                key,
                before[key as keyof ColumnMeta],
            ]),
        ) as Partial<ColumnMeta>;

        history.record({
            undo: () => putInColumn(columnName, wasThen),
            redo: () => putInColumn(columnName, after),
        });
    };

    // A column shown or hidden: for everyone, unless a saved view is on, when it
    // only changes what is on this screen until the view is updated
    const putHidden = (columnName: string, hidden: boolean): void => {
        const column = columns.value.find((item) => item.name === columnName);

        if (!column) {
            return;
        }

        column.hidden = hidden;

        if (activeView.value === null) {
            storedHidden.set(columnName, hidden);
            void sync.updateColumn(columnName, { hidden });
        }
    };

    const toggleColumnVisibility = (columnName: string): void => {
        const column = columns.value.find((item) => item.name === columnName);

        if (!column || column.isPrimary) {
            return;
        }

        const hidden = !column.hidden;

        putHidden(columnName, hidden);
        history.record({
            undo: () => putHidden(columnName, !hidden),
            redo: () => putHidden(columnName, hidden),
        });
    };

    const showAllColumns = (): void => {
        const names = columns.value
            .filter((column) => column.hidden)
            .map((column) => column.name);

        names.forEach((name) => putHidden(name, false));
        history.record({
            undo: () => names.forEach((name) => putHidden(name, true)),
            redo: () => names.forEach((name) => putHidden(name, false)),
        });
    };

    const resizeColumnWidth = (columnName: string, width: number): void => {
        colModule.resizeColumnWidth(columnName, width);
        sync.width(columnName, width);
    };

    const saveOptions = (columnName: string): void => {
        const column = columns.value.find((item) => item.name === columnName);

        if (column) {
            void sync.updateColumn(columnName, {
                options: column.options ?? [],
            });
        }
    };

    const columnOptions = (columnName: string): ColumnOption[] =>
        structuredClone(
            toRaw(
                columns.value.find((item) => item.name === columnName)
                    ?.options ?? [],
            ),
        );

    const recordOptions = (
        columnName: string,
        before: ColumnOption[],
    ): void => {
        const after = columnOptions(columnName);

        history.record({
            undo: () => putInColumn(columnName, { options: before }),
            redo: () => putInColumn(columnName, { options: after }),
        });
    };

    const addOptionToColumn = (
        columnName: string,
        option: ColumnOption,
    ): void => {
        const before = columnOptions(columnName);

        colModule.addOptionToColumn(columnName, option);
        saveOptions(columnName);
        recordOptions(columnName, before);
    };

    const deleteOptionFromColumn = (
        columnName: string,
        optionId: string,
    ): void => {
        const before = columnOptions(columnName);

        colModule.deleteOptionFromColumn(columnName, optionId);
        saveOptions(columnName);
        recordOptions(columnName, before);
    };

    return {
        activeTable,
        isLoading,
        searchQuery,
        filters,
        filterMatch,
        filterGroups,
        filterCount: filterModule.filterCount,
        filtersGrouped: filterModule.filtersGrouped,
        addGroup: filterModule.addGroup,
        removeGroup: filterModule.removeGroup,
        addToGroup: filterModule.addToGroup,
        removeFromGroup: filterModule.removeFromGroup,
        sort,
        density,
        columns,
        rows,
        selectedRowIds,
        parameters,
        formatRules,
        setFormatRules,
        saveStatus: sync.status,
        flush: sync.flush,
        updateTable: sync.updateTable,
        setInertiaStateData,
        patchCellValue,
        addRow,
        duplicateRow,
        deleteSelectedRows,
        deleteRow,
        addColumn,
        importRows,
        updateColumn,
        saveFormulaColumn,
        saveParameters,
        deleteColumn,
        duplicateColumn,
        visibleColumns: colModule.visibleColumns,
        toggleColumnVisibility,
        showAllColumns,
        resizeColumnWidth,
        addOptionToColumn,
        deleteOptionFromColumn,
        undo: history.undo,
        redo: history.redo,
        canUndo: history.canUndo,
        canRedo: history.canRedo,
        filteredRows,
        repeats,
        onlyRepeated,
        isAllSelected: rowModule.isAllSelected,
        isPartiallySelected: rowModule.isPartiallySelected,
        toggleRowSelection: rowModule.toggleRowSelection,
        handleSelectAll: rowModule.selectAllRows,
        setSort: sortModule.setSort,
        clearSort: sortModule.clearSort,
        addFilter: filterModule.addFilter,
        updateFilter: filterModule.updateFilter,
        removeFilter: filterModule.removeFilter,
        clearFilters: filterModule.clearFilters,
        exportToCsv: () =>
            exporter.download(
                activeTable.value,
                colModule.visibleColumns.value,
                filteredRows.value,
            ),
        exportToExcel: () =>
            exporter.downloadExcel(
                activeTable.value,
                colModule.visibleColumns.value,
                filteredRows.value,
            ),
    };
}
