// Saving a table as it is edited. The grid changes itself first and tells the
// server afterwards, so every call here answers with JSON rather than a page.
import { socketHeaders } from '@/lib/live';
import { xsrfToken } from '@/lib/utils';
import { look as lookRoute, update as updateTableRoute } from '@/routes/tables';
import * as columnRoutes from '@/routes/tables/columns';
import * as rowRoutes from '@/routes/tables/rows';
import * as viewRoutes from '@/routes/tables/views';
import type { FormatRule } from '@/features/tables/lib/formats';
import type { SavedView, ViewSettings } from '@/features/tables/lib/savedViews';
import type { TableLook } from '@/features/tables/views/views';
import type {
    ColumnMeta,
    RowData,
    TableDensity,
    TableParameter,
} from '@/types';

/** What a column can be told to become, beyond its name, which the server chooses. */
export type ColumnChanges = Partial<
    Pick<
        ColumnMeta,
        | 'label'
        | 'type'
        | 'width'
        | 'hidden'
        | 'options'
        | 'currencySymbol'
        | 'maxRating'
        | 'decimals'
        | 'expression'
        | 'summary'
        | 'limits'
    >
> & { sort_order?: number };

async function send<T>(
    url: string,
    method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    body?: unknown,
): Promise<T> {
    const response = await fetch(url, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            'X-XSRF-TOKEN': xsrfToken(),
            ...socketHeaders(),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (!response.ok) {
        const reason = await response.json().catch(() => null);

        throw new Error(
            reason?.message ?? `Saving failed with status ${response.status}`,
        );
    }

    return response.json();
}

export const saveCell = (
    table: string,
    row: number,
    column: string,
    value: unknown,
) =>
    // The row comes back with its formulas worked out again from the new value
    send<{ updated_at: string; row: RowData }>(
        rowRoutes.update.url({ table, row }),
        'PATCH',
        { column, value },
    );

export const createRow = (table: string) =>
    send<{ row: RowData }>(rowRoutes.store.url(table), 'POST');

export const duplicateRow = (table: string, row: number) =>
    send<{ row: RowData }>(rowRoutes.duplicate.url({ table, row }), 'POST');

export const deleteRows = (table: string, ids: number[]) =>
    send<{ deleted: number }>(rowRoutes.destroy.url(table), 'DELETE', {
        ids,
    });

export const restoreRows = (table: string, rows: RowData[]) =>
    send<{ rows: RowData[] }>(rowRoutes.restore.url(table), 'POST', {
        rows: rows.map(({ id, ...values }) => ({ id, values })),
    });

export const importRows = (table: string, rows: Record<string, unknown>[]) =>
    send<{ rows: RowData[] }>(rowRoutes.importMethod.url(table), 'POST', {
        rows,
    });

export const createColumn = (
    table: string,
    column: ColumnChanges & Pick<ColumnMeta, 'label' | 'type'>,
) =>
    send<{ column: ColumnMeta }>(columnRoutes.store.url(table), 'POST', column);

export const updateColumn = (
    table: string,
    column: string,
    changes: ColumnChanges,
) =>
    send<{ column: ColumnMeta }>(
        columnRoutes.update.url({ table, column }),
        'PATCH',
        changes,
    );

export const deleteColumn = (table: string, column: string) =>
    send<{ deleted: string }>(
        columnRoutes.destroy.url({ table, column }),
        'DELETE',
    );

export const updateTable = (
    table: string,
    changes: {
        title?: string;
        density?: TableDensity;
        parameters?: TableParameter[];
        format_rules?: FormatRule[];
    },
) =>
    send<{ updated_at: string }>(updateTableRoute.url(table), 'PATCH', changes);

export const createView = (
    table: string,
    view: { name: string; settings: ViewSettings },
) => send<{ views: SavedView[] }>(viewRoutes.store.url(table), 'POST', view);

export const updateView = (
    table: string,
    view: string,
    changes: { name?: string; settings?: ViewSettings; is_default?: boolean },
) =>
    send<{ views: SavedView[] }>(
        viewRoutes.update.url({ table, view }),
        'PATCH',
        changes,
    );

export const deleteView = (table: string, view: string) =>
    send<{ views: SavedView[] }>(
        viewRoutes.destroy.url({ table, view }),
        'DELETE',
    );

/** How this person is looking at the table: kept for them alone. */
export const saveLook = (table: string, look: TableLook) =>
    send<TableLook>(lookRoute.url(table), 'PUT', look);
