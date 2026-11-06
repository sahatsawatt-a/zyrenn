import { cellText } from '@/features/tables/composables/cellText';
import { formatCurrency } from '@/features/tables/composables/useCellCell';
import type { ColumnMeta, RowData } from '@/types';

// The ways a table can be looked at besides its grid (#82): shared by a
// table shown in a note (TableBlock) and the Tables app. Each view is drawn
// from the table's own columns and rows, read-only; the columns it is drawn
// by are named by their column names.

export type TableViewName =
    | 'table'
    | 'gallery'
    | 'board'
    | 'calendar'
    | 'chart'
    | 'map';

export type ViewOptions = {
    // A card's name, a link to its picture
    title?: string;
    picture?: string;
    // The board's columns (a choice column); the calendar's dates
    group?: string;
    date?: string;
    // A chart: along the bottom, and up the side (one or more)
    x?: string;
    y?: string[];
    chart?: 'bar' | 'line' | 'pie';
    // Rows that share an x: added up, averaged, or counted
    sum?: 'sum' | 'avg' | 'count';
};

/** How a person looks at a table in the Tables app: its grid, or a view. */
export type TableLook = {
    view: 'grid' | Exclude<TableViewName, 'table'>;
    options: ViewOptions;
};

export const VIEWS: { value: TableViewName; label: string }[] = [
    { value: 'table', label: 'Table' },
    { value: 'gallery', label: 'Gallery' },
    { value: 'board', label: 'Board' },
    { value: 'calendar', label: 'Calendar' },
    { value: 'chart', label: 'Chart' },
    { value: 'map', label: 'Map' },
];

/**
 * A view's choices with what is missing filled in from the columns: the
 * first that suits each, so a view opened for the first time shows something.
 */
export function fillIn(
    columns: ColumnMeta[],
    options: ViewOptions,
): ViewOptions {
    const first = (kinds: string[]) =>
        columns.find((column) => kinds.includes(column.type))?.name;
    const numbers = columns.filter((column) => isNumeric(column));
    const y = options.y?.length
        ? options.y
        : numbers.slice(0, 1).map((column) => column.name);

    return {
        ...options,
        title: options.title ?? first(['varchar', 'text']) ?? columns[0]?.name,
        picture: options.picture ?? first(['url']),
        group: options.group ?? first(['select', 'multi_select']),
        date: options.date ?? first(['date']),
        // Along the bottom: words, choices or days -- not a link or a place
        x:
            options.x ??
            first(['varchar', 'text', 'select', 'multi_select', 'date']) ??
            columns[0]?.name,
        y,
        // Nothing to add up: how many rows there are
        sum: options.sum ?? (y.length ? undefined : 'count'),
    };
}

export const NUMBER_TYPES = [
    'integer',
    'numeric',
    'currency',
    'percent',
    'rating',
    'formula',
];

const number = (value: unknown): number | null => {
    const n =
        typeof value === 'number'
            ? value
            : typeof value === 'string' && value.trim() !== ''
              ? Number(value)
              : NaN;

    return Number.isFinite(n) ? n : null;
};

export const asNumber = number;

/** A number as people read it: thousands' commas, no more than two places. */
export const readable = (n: number): string =>
    n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** A cell as words, dressed by its column's kind. */
export function shown(value: unknown, column: ColumnMeta): string {
    if (value === null || value === undefined || value === '') {
        return '';
    }

    const n = number(value);

    switch (column.type) {
        case 'boolean':
            return value ? 'Yes' : 'No';
        case 'percent':
            return n === null ? cellText(value) : `${readable(n)}%`;
        case 'currency':
            return n === null
                ? cellText(value)
                : formatCurrency(
                      n,
                      column.currencySymbol || '$',
                      column.decimals,
                  );
        case 'rating':
            return n === null ? cellText(value) : '★'.repeat(Math.round(n));
        case 'integer':
        case 'numeric':
            return n === null ? cellText(value) : readable(n);
        case 'formula':
            if (
                typeof value === 'object' &&
                value !== null &&
                'error' in value
            ) {
                return '';
            }

            return n === null ? cellText(value) : readable(n);
        default:
            return cellText(value);
    }
}

/** Whether a column's values line up as numbers, right-aligned in a table. */
export const isNumeric = (column: ColumnMeta) =>
    NUMBER_TYPES.includes(column.type);

/** A link that is a picture: one of the Drive's, or an image file's address. */
export const pictureOf = (value: unknown): string | null => {
    const text = cellText(value).trim();

    return /^(https?:\/\/|\/drive\/files\/)/.test(text) &&
        (/\/drive\/files\/[A-Za-z0-9]+/.test(text) ||
            /\.(png|jpe?g|gif|webp|avif|svg)(\?|#|$)/i.test(text))
        ? text
        : null;
};

/** A date cell as a day: "2026-10-19" kept, anything else read by Date. */
export const dayOf = (value: unknown): string | null => {
    const text = cellText(value).trim();
    const plain = /^(\d{4}-\d{2}-\d{2})/.exec(text)?.[1];

    if (plain) {
        return plain;
    }

    const at = text ? new Date(text) : null;

    return at && !Number.isNaN(at.getTime())
        ? at.toISOString().slice(0, 10)
        : null;
};

export type Bucket = { key: string; label: string; values: number[] };

/**
 * A chart's points: the rows grouped by their x -- in the rows' order for
 * words, ascending for numbers and dates -- each y added up, averaged, or the
 * rows counted.
 */
export function buckets(
    rows: RowData[],
    x: ColumnMeta,
    ys: ColumnMeta[],
    sum: ViewOptions['sum'] = 'sum',
): Bucket[] {
    const groups = new Map<string, { label: string; rows: RowData[] }>();

    for (const row of rows) {
        const label =
            x.type === 'date'
                ? (dayOf(row[x.name]) ?? '')
                : shown(row[x.name], x);

        if (label === '') {
            continue;
        }

        const key = x.type === 'date' ? label : cellText(row[x.name]);
        const group = groups.get(key) ?? { label, rows: [] };
        group.rows.push(row);
        groups.set(key, group);
    }

    const out = [...groups.entries()].map(([key, group]) => ({
        key,
        label: group.label,
        values: (sum === 'count' ? [null] : ys).map((y) => {
            if (y === null) {
                return group.rows.length;
            }

            const all = group.rows
                .map((row) => number(row[y.name]))
                .filter((n): n is number => n !== null);
            const total = all.reduce((a, b) => a + b, 0);

            return sum === 'avg'
                ? all.length
                    ? total / all.length
                    : 0
                : total;
        }),
    }));

    // Numbers and dates go in their order; words stay as the rows put them
    if (x.type === 'date' || NUMBER_TYPES.includes(x.type)) {
        out.sort(
            (a, b) =>
                (number(a.key) ?? Date.parse(a.key)) -
                (number(b.key) ?? Date.parse(b.key)),
        );
    }

    return out;
}

/** Tick marks for an axis from 0 (or the least) to past the most: 4–6 clean steps. */
export function ticks(least: number, most: number): number[] {
    const low = Math.min(0, least);
    const span = most - low || 1;
    const rough = span / 5;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step =
        [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => span / s <= 6) ??
        power * 10;
    const out: number[] = [];

    for (
        let at = Math.floor(low / step) * step;
        at <= most + step * 0.001;
        at += step
    ) {
        out.push(Number(at.toFixed(10)));
    }

    if (out[out.length - 1] < most) {
        out.push(out[out.length - 1] + step);
    }

    return out;
}

/** A tick as short as it can be: 1.5K, 2M. */
export const compact = (n: number): string =>
    Math.abs(n) >= 1000
        ? new Intl.NumberFormat('en-US', {
              notation: 'compact',
              maximumFractionDigits: 1,
          }).format(n)
        : readable(n);
