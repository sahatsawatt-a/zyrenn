import type { ColumnMeta, RowData } from '@/types';

// A number column's lowest and highest values: TableLimits on the server says
// the same, for every way a value comes in. Here it is said before the grid
// sends anything, so a refused value never shows as kept.

/** The column kinds that hold numbers, and so can have limits. */
export const LIMITED = ['integer', 'numeric', 'currency', 'percent'];

/** The column kinds that hold words, and so can have a longest length. */
export const WORDS = ['varchar', 'text', 'email', 'url', 'phone'];

/** The longest a words column takes, in characters; undefined when it has none. */
export const longestOf = (column: Pick<ColumnMeta, 'type' | 'limits'>) =>
    WORDS.includes(column.type) && (column.limits?.longest ?? 0) > 0
        ? (column.limits?.longest as number)
        : undefined;

/** The column kinds whose values can be kept one to a row. */
export const UNIQUE = [...WORDS, 'select', 'user', ...LIMITED, 'date'];

/** Whether a column takes each value in one row only. */
export const uniqueOf = (column: Pick<ColumnMeta, 'type' | 'limits'>) =>
    UNIQUE.includes(column.type) && column.limits?.unique === true;

// Words are the same whatever their case; numbers and dates as themselves
function sameKey(column: Pick<ColumnMeta, 'type'>, value: unknown) {
    // A unique column's cells hold words or numbers; anything else, or empty, never matches
    if (
        (typeof value !== 'string' && typeof value !== 'number') ||
        value === ''
    ) {
        return null;
    }

    if (!LIMITED.includes(column.type)) {
        return String(value).toLowerCase();
    }

    return Number.isFinite(Number(value)) ? String(Number(value)) : null;
}

/**
 * The row, other than `rowId`, that already has `value` in a unique column:
 * TableLimits::takenBy says the same on the server. Undefined when none has.
 */
export function takenBy(
    column: ColumnMeta,
    value: unknown,
    rows: RowData[],
    rowId?: number,
): RowData | undefined {
    const key = uniqueOf(column) ? sameKey(column, value) : null;

    return key === null
        ? undefined
        : rows.find(
              (row) =>
                  row.id !== rowId && sameKey(column, row[column.name]) === key,
          );
}

/**
 * Why a column can't take each value once as its rows are: a value more than
 * one row has (TableLimits::repeated). Null when each is in one row only.
 */
export function repeatedIn(column: ColumnMeta, rows: RowData[]): string | null {
    const seen = new Map<string, number>();

    for (const row of rows) {
        const key = sameKey(column, row[column.name]);

        if (key !== null) {
            seen.set(key, (seen.get(key) ?? 0) + 1);
        }
    }

    const found = [...seen].find(([, count]) => count > 1);

    if (!found) {
        return null;
    }

    const shown = rows.find(
        (row) => sameKey(column, row[column.name]) === found[0],
    )?.[column.name];

    return `“${column.label}” has “${String(shown)}” in ${found[1]} rows, but takes each value once: choose which to keep.`;
}

/**
 * The rows that share a value in a unique column -- from before it was made
 * unique, or brought in by an import -- each with, by column, the other rows
 * that have its value: to be marked, so one can choose which to keep.
 */
export function repeatsOf(
    columns: ColumnMeta[],
    rows: RowData[],
): Map<number, Record<string, number[]>> {
    const repeats = new Map<number, Record<string, number[]>>();

    for (const column of columns.filter(uniqueOf)) {
        const groups = new Map<string, number[]>();

        for (const row of rows) {
            const key = sameKey(column, row[column.name]);

            if (key !== null) {
                groups.set(key, [...(groups.get(key) ?? []), row.id]);
            }
        }

        for (const ids of groups.values()) {
            for (const id of ids.length > 1 ? ids : []) {
                repeats.set(id, {
                    ...repeats.get(id),
                    [column.name]: ids.filter((other) => other !== id),
                });
            }
        }
    }

    return repeats;
}

const said = (value: number) => String(Number(value.toFixed(4)));

/**
 * Why `value` can't go in `column`, or null when it can; given the rows and
 * the row it goes in, a value another row has in a unique column too.
 */
export function refusal(
    column: ColumnMeta,
    value: unknown,
    rows?: RowData[],
    rowId?: number,
): string | null {
    const other = rows ? takenBy(column, value, rows, rowId) : undefined;

    if (other) {
        const shown = LIMITED.includes(column.type)
            ? said(Number(value))
            : String(value);

        return `“${column.label}” already has “${shown}” (ID ${other.id}); each value can be in one row only.`;
    }

    const longest = longestOf(column);

    // Counted as the server counts them (mb_strlen): by code point
    const length = typeof value === 'string' ? Array.from(value).length : 0;

    if (longest && length > longest) {
        return `“${column.label}” takes at most ${longest} characters; this has ${length}.`;
    }

    const limits = column.limits;

    if (
        !limits ||
        !LIMITED.includes(column.type) ||
        value === null ||
        value === undefined ||
        value === '' ||
        !Number.isFinite(Number(value))
    ) {
        return null;
    }

    const min = typeof limits.min === 'number' ? limits.min : null;
    const max = typeof limits.max === 'number' ? limits.max : null;
    const number = Number(value);

    if ((min === null || number >= min) && (max === null || number <= max)) {
        return null;
    }

    const range =
        min !== null && max !== null
            ? `values from ${said(min)} to ${said(max)}`
            : min !== null
              ? `values of ${said(min)} or more`
              : `values of ${said(max as number)} or less`;

    return `“${column.label}” takes ${range}; ${said(number)} is outside it.`;
}
