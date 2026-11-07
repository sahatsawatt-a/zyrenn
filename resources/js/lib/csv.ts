/** Text a spreadsheet would run as a formula: one member's words, opened on another's machine. */
const FORMULA_START = /^[=+\-@\t\r]/;
/** A plain number, signed or not: a number, however it came, never words. */
const PLAIN_NUMBER = /^[+-]?\d+(\.\d+)?$/;

/**
 * One value as a CSV cell: quoted when it has to be, lists joined with
 * commas, and words that would open as a formula kept as words (a leading
 * ', as spreadsheets read it). Numbers are numbers, and left as they are.
 */
export const csvCell = (value: unknown): string => {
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

/** A header and rows as CSV text, lines ending as spreadsheets expect. */
export const csvOf = (header: string[], rows: unknown[][]): string =>
    [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');

/** CSV text handed over as a file, `name`.csv. */
export const downloadCsv = (name: string, text: string): void => {
    // A byte-order mark, so a spreadsheet opens anything beyond ASCII correctly
    const blob = new Blob(['﻿', text], {
        type: 'text/csv;charset=utf-8',
    });
    const link = document.createElement('a');

    link.href = URL.createObjectURL(blob);
    link.download = `${name.replace(/[\\/]/g, '-') || 'export'}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
};
