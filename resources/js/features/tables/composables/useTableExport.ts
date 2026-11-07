import { toast } from 'vue-sonner';
import { xsrfToken } from '@/lib/utils';
import { excel } from '@/routes/tables';
import type { ColumnMeta, RowData } from '@/types';

/** Text a spreadsheet would run as a formula: one member's words, opened on another's machine. */
const FORMULA_START = /^[=+\-@\t\r]/;
/** A plain number, signed or not: a number, however it came, never words. */
const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;

/**
 * One value as a CSV cell: quoted when it has to be, lists joined with
 * commas, and words that would open as a formula kept as words (a leading
 * ', as spreadsheets read it). Numbers are numbers, and left as they are.
 */
const cell = (value: unknown): string => {
    const words = Array.isArray(value)
        ? value.join(', ')
        : value === null || value === undefined
          ? ''
          : typeof value === 'object'
            ? JSON.stringify(value)
            : String(value as string | number | boolean);
    const text =
        typeof value !== 'number' &&
        !PLAIN_NUMBER.test(words) &&
        FORMULA_START.test(words)
            ? `'${words}`
            : words;

    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * The table as a CSV file: the columns that are showing, and the rows that
 * pass the current search and filters, in the order they are shown.
 */
export function useTableExport() {
    const toCsv = (columns: ColumnMeta[], rows: RowData[]): string =>
        [
            columns.map((column) => cell(column.label)).join(','),
            ...rows.map((row) =>
                columns.map((column) => cell(row[column.name])).join(','),
            ),
        ].join('\r\n');

    const download = (
        name: string,
        columns: ColumnMeta[],
        rows: RowData[],
    ): void => {
        // A byte-order mark, so a spreadsheet opens anything beyond ASCII correctly
        const blob = new Blob(['﻿', toCsv(columns, rows)], {
            type: 'text/csv;charset=utf-8',
        });
        const link = document.createElement('a');

        link.href = URL.createObjectURL(blob);
        link.download = `${name || 'table'}.csv`;
        link.click();
        URL.revokeObjectURL(link.href);
    };

    /**
     * The same rows and columns as an Excel workbook, made by the server
     * (TableExcelController): numbers stay numbers, money keeps its symbol.
     */
    const downloadExcel = async (
        refId: string,
        columns: ColumnMeta[],
        rows: RowData[],
    ): Promise<void> => {
        const response = await fetch(excel.url(refId), {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
                'X-XSRF-TOKEN': xsrfToken(),
            },
            body: JSON.stringify({
                columns: columns.map((column) => column.name),
                rows: rows.map((row) => row.id),
            }),
        }).catch(() => null);

        if (!response?.ok) {
            toast.error('The workbook could not be made.');

            return;
        }

        // Its name as the server gives it: filename*= when it isn't plain ASCII
        const given = response.headers.get('Content-Disposition') ?? '';
        const named =
            /filename\*=utf-8''([^;]+)/i.exec(given)?.[1] ??
            /filename="?([^";]+)"?/i.exec(given)?.[1];
        const link = document.createElement('a');

        link.href = URL.createObjectURL(await response.blob());
        link.download = named ? decodeURIComponent(named) : 'table.xlsx';
        link.click();
        URL.revokeObjectURL(link.href);
    };

    return { toCsv, download, downloadExcel };
}
