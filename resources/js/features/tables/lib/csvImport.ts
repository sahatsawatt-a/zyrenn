// A spreadsheet coming into a table: its text read into rows, each of its
// columns matched to one of the table's, and each value made what that kind of
// column keeps. What can't be read is counted and left empty, never guessed.
import type { ColumnMeta, ColumnType } from '@/types';

/** The most rows taken from one file. */
export const MOST_ROWS = 20000;

/** What the file separates with: whichever splits its first line most. */
const separatorOf = (text: string): string => {
    const line = text.slice(0, text.search(/\r?\n|$/));
    let inQuotes = false;
    const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };

    for (const letter of line) {
        if (letter === '"') {
            inQuotes = !inQuotes;
        } else if (!inQuotes && letter in counts) {
            counts[letter] += 1;
        }
    }

    return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0
        ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
        : ',';
};

/**
 * A file's rows as the names of its columns and the lines under them: its
 * first row the names, or -- when it holds none -- every row a line, and its
 * columns numbered. At most MOST_ROWS lines are taken.
 */
export function layoutRows(
    rows: string[][],
    firstIsNames: boolean,
): { names: string[]; lines: string[][]; tooMany: boolean } {
    const width = Math.max(0, ...rows.map((row) => row.length));
    const names = firstIsNames
        ? (rows[0] ?? []).map((one, at) => one.trim() || `Column ${at + 1}`)
        : Array.from({ length: width }, (_, at) => `Column ${at + 1}`);
    const body = firstIsNames ? rows.slice(1) : rows;

    return {
        names,
        lines: body.slice(0, MOST_ROWS),
        tooMany: body.length > MOST_ROWS,
    };
}

/** Rows of cells, with quoted commas and line breaks kept inside their cell. */
export function parseCsv(given: string): string[][] {
    const text = given.replace(/^﻿/, '');
    const separator = separatorOf(text);
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let inQuotes = false;

    for (let at = 0; at < text.length; at += 1) {
        const letter = text[at];

        if (inQuotes) {
            if (letter === '"' && text[at + 1] === '"') {
                cell += '"';
                at += 1;
            } else if (letter === '"') {
                inQuotes = false;
            } else {
                cell += letter;
            }
        } else if (letter === '"' && cell === '') {
            inQuotes = true;
        } else if (letter === separator) {
            row.push(cell);
            cell = '';
        } else if (letter === '\n' || letter === '\r') {
            if (letter === '\r' && text[at + 1] === '\n') {
                at += 1;
            }

            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += letter;
        }
    }

    if (cell !== '' || row.length) {
        row.push(cell);
        rows.push(row);
    }

    // A line with nothing on it is no row
    return rows.filter((one) => one.some((value) => value.trim() !== ''));
}

const NUMBERS: ColumnType[] = [
    'integer',
    'numeric',
    'currency',
    'percent',
    'rating',
];

const pad = (value: number) => String(value).padStart(2, '0');

/** A date as the table keeps it: ISO kept, day first otherwise, Buddhist years brought back. */
const dateOf = (text: string): string | undefined => {
    if (/^\d{4}-\d{1,2}-\d{1,2}/.test(text)) {
        const [year, month, day] = text.slice(0, 10).split('-').map(Number);

        return `${year}-${pad(month)}-${pad(day)}`;
    }

    const parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);

    if (!parts) {
        return undefined;
    }

    let [day, month] = [Number(parts[1]), Number(parts[2])];
    const year =
        Number(parts[3]) > 2400 ? Number(parts[3]) - 543 : Number(parts[3]);

    // A second number past 12 can only be a day
    if (month > 12 && day <= 12) {
        [day, month] = [month, day];
    }

    const date = new Date(Date.UTC(year, month - 1, day));

    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
        ? `${year}-${pad(month)}-${pad(day)}`
        : undefined;
};

/**
 * One value as that kind of column keeps it. `undefined` means it could not be
 * read as that kind; empty is null.
 */
export function castCell(type: ColumnType, given: string): unknown {
    const text = given.trim();

    if (type === 'multi_select') {
        return text
            .split(/[,;]/)
            .map((one) => one.trim())
            .filter(Boolean);
    }

    if (text === '') {
        return null;
    }

    if (NUMBERS.includes(type)) {
        const number = Number(text.replace(/[,\s%$฿€£]/g, ''));

        if (!Number.isFinite(number)) {
            return undefined;
        }

        return type === 'integer' && !Number.isInteger(number)
            ? undefined
            : number;
    }

    if (type === 'boolean') {
        if (/^(true|yes|y|1|x|✓|ใช่)$/i.test(text)) {
            return true;
        }

        return /^(false|no|n|0|ไม่)$/i.test(text) ? false : undefined;
    }

    return type === 'date' ? dateOf(text) : text;
}

/** A kind a file's words can go into; a formula, a person and a place can't. */
export const takesWords = (column: ColumnMeta): boolean =>
    !column.isPrimary && !['formula', 'user', 'location'].includes(column.type);

/** The file's columns matched to the table's by name, any case, where there is one. */
export function guessMatches(
    headers: string[],
    columns: ColumnMeta[],
): (string | null)[] {
    const taken = new Set<string>();
    const named = (text: string) => text.trim().toLowerCase();

    return headers.map((header) => {
        const found = columns.find(
            (column) =>
                takesWords(column) &&
                !taken.has(column.name) &&
                (named(column.label) === named(header) ||
                    named(column.name) === named(header)),
        );

        if (found) {
            taken.add(found.name);
        }

        return found?.name ?? null;
    });
}

export type Prepared = {
    rows: Record<string, unknown>[];
    // How many values could not be read, by the column they were for
    unread: Record<string, number>;
};

/** Each line as the values of a row, by the matches chosen. */
export function prepareRows(
    lines: string[][],
    matches: (string | null)[],
    columns: ColumnMeta[],
): Prepared {
    const byName = new Map(columns.map((column) => [column.name, column]));
    const unread: Record<string, number> = {};
    const rows = lines.map((line) => {
        const values: Record<string, unknown> = {};

        matches.forEach((name, at) => {
            const column = name ? byName.get(name) : undefined;

            if (!column) {
                return;
            }

            const value = castCell(column.type, line[at] ?? '');

            if (value === undefined) {
                unread[column.label] = (unread[column.label] ?? 0) + 1;
                values[column.name] = null;
            } else {
                values[column.name] = value;
            }
        });

        return values;
    });

    return { rows, unread };
}
