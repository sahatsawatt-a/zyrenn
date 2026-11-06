import type { ColumnMeta } from '@/types';

// A number column's lowest and highest values: TableLimits on the server says
// the same, for every way a value comes in. Here it is said before the grid
// sends anything, so a refused value never shows as kept.

/** The column kinds that hold numbers, and so can have limits. */
export const LIMITED = ['integer', 'numeric', 'currency', 'percent'];

const said = (value: number) => String(Number(value.toFixed(4)));

/** Why `value` can't go in `column`, or null when it can. */
export function refusal(column: ColumnMeta, value: unknown): string | null {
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
