import { toast } from 'vue-sonner';
import { xsrfToken } from '@/lib/utils';
import { excel } from '@/routes/tables';
import { csvOf, downloadCsv } from '@/lib/csv';
import type { ColumnMeta, RowData } from '@/types';

/**
 * The table as a CSV file: the columns that are showing, and the rows that
 * pass the current search and filters, in the order they are shown.
 */
export function useTableExport() {
    const toCsv = (columns: ColumnMeta[], rows: RowData[]): string =>
        csvOf(
            columns.map((column) => column.label),
            rows.map((row) => columns.map((column) => row[column.name])),
        );

    const download = (
        name: string,
        columns: ColumnMeta[],
        rows: RowData[],
    ): void => downloadCsv(name || 'table', toCsv(columns, rows));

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
