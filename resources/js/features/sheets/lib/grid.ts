import type { Cell } from './types';

// Cells named as Excel names them, and what the grid needs to draw and edit
// them: merges, links, the text a cell is edited as, the clipboard's rows.

/** A column's letters from its number, from 1: 1 → A, 28 → AB. */
export function colName(index: number): string {
    let name = '';

    for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) {
        name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    }

    return name;
}

/** A column's number from its letters: AB → 28. */
export function colIndex(name: string): number {
    return Array.from(name.toUpperCase()).reduce(
        (n, letter) => n * 26 + letter.charCodeAt(0) - 64,
        0,
    );
}

export type At = { row: number; col: number };

/** "B3" → { row: 3, col: 2 }; null when it isn't a cell's name. */
export function parseAt(name: string): At | null {
    const found = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(name.trim());

    return found ? { col: colIndex(found[1]), row: Number(found[2]) } : null;
}

export const nameOf = (at: At) => `${colName(at.col)}${at.row}`;

/** The range two cells span, top left first: "A1:C3", or "B2" for one. */
export function rangeOf(a: At, b: At): string {
    const top = { row: Math.min(a.row, b.row), col: Math.min(a.col, b.col) };
    const end = { row: Math.max(a.row, b.row), col: Math.max(a.col, b.col) };

    return top.row === end.row && top.col === end.col
        ? nameOf(top)
        : `${nameOf(top)}:${nameOf(end)}`;
}

export type Span = { rows: number; cols: number };

/**
 * Merged cells as the grid draws them: the top-left cell of each spans
 * (`spans`, by "row:col"), the others are left out (`covered`).
 */
export function mergesOf(merges: string[]): {
    spans: Map<string, Span>;
    covered: Set<string>;
} {
    const spans = new Map<string, Span>();
    const covered = new Set<string>();

    for (const merge of merges) {
        const [first, last] = merge.split(':').map(parseAt);

        if (!first || !last) continue;

        spans.set(`${first.row}:${first.col}`, {
            rows: last.row - first.row + 1,
            cols: last.col - first.col + 1,
        });

        for (let row = first.row; row <= last.row; row++) {
            for (let col = first.col; col <= last.col; col++) {
                if (row !== first.row || col !== first.col) {
                    covered.add(`${row}:${col}`);
                }
            }
        }
    }

    return { spans, covered };
}

const URL = /^(https?:\/\/|www\.)\S+$/i;

/** Where a cell links to: its own link, or a URL that is all it says. */
export function linkOf(cell: Cell | null | undefined): string | null {
    if (!cell) return null;

    if (cell.l) {
        // A link to another place in the book is followed in the book
        return cell.l;
    }

    const text = cell.v.trim();

    return URL.test(text)
        ? text.toLowerCase().startsWith('www.')
            ? `https://${text}`
            : text
        : null;
}

/** A link to a cell in the book ("sheet://'Terms'!A1", "#Terms!A1"): its sheet and cell. */
export function placeOf(
    link: string,
): { sheet: string; cell: string | null } | null {
    const found =
        /^(?:sheet:\/\/|#)'?([^'!]+)'?(?:!(\$?[A-Z]{1,3}\$?\d+))?$/i.exec(link);

    return found ? { sheet: found[1], cell: found[2] ?? null } : null;
}

/**
 * What a cell is edited as, as Excel shows it in the formula bar: its
 * formula, a number without its format (a percentage as one), a date as
 * shown, text that looks like a formula marked with a leading '.
 */
export function editTextOf(cell: Cell | null | undefined): string {
    if (!cell) return '';
    if (cell.f) return cell.f;

    if (cell.t === 'n' && cell.n !== undefined && !cell.v.endsWith('%')) {
        return String(cell.n);
    }

    return !cell.t && cell.v.startsWith('=') ? `'${cell.v}` : cell.v;
}

/** Rows of cells copied from a spreadsheet (tab-separated, quoted as Excel quotes them). */
export function parseTsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    const body = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');

    for (let i = 0; i < body.length; i++) {
        const char = body[i];

        if (quoted) {
            if (char === '"' && body[i + 1] === '"') {
                cell += '"';
                i++;
            } else if (char === '"') {
                quoted = false;
            } else {
                cell += char;
            }
        } else if (char === '"' && cell === '') {
            quoted = true;
        } else if (char === '\t') {
            row.push(cell);
            cell = '';
        } else if (char === '\n') {
            row.push(cell);
            rows.push(row);
            row = [];
            cell = '';
        } else {
            cell += char;
        }
    }

    row.push(cell);
    rows.push(row);

    return rows;
}

/** Rows of text as a spreadsheet takes them from the clipboard. */
export function toTsv(rows: string[][]): string {
    return rows
        .map((row) =>
            row
                .map((cell) =>
                    /[\t\n"]/.test(cell)
                        ? `"${cell.replace(/"/g, '""')}"`
                        : cell,
                )
                .join('\t'),
        )
        .join('\n');
}
