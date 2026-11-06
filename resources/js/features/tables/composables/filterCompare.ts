import { cellText } from './cellText';

// How a filter's > and < read a cell: as numbers when both are numbers, as
// dates when both are dates. An empty cell, or one that isn't what the filter
// asks about, is neither more nor less than anything, so it doesn't match.

const asNumber = (value: unknown): number | null => {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }

    if (typeof value !== 'string' || value.trim() === '') {
        return null;
    }

    const number = Number(value.replaceAll(',', '').trim());

    return Number.isFinite(number) ? number : null;
};

const DATE = /^\d{4}-\d{2}-\d{2}/;

const asDate = (value: unknown): number | null => {
    if (typeof value !== 'string' || !DATE.test(value.trim())) {
        return null;
    }

    const time = Date.parse(value.trim());

    return Number.isNaN(time) ? null : time;
};

/** Negative when the cell comes before what is asked, null when they can't be put in order. */
export function compareCell(cell: unknown, wanted: string): number | null {
    for (const read of [asNumber, asDate]) {
        const a = read(cell);
        const b = read(wanted);

        if (a !== null && b !== null) {
            return a - b;
        }
    }

    return null;
}

export type CellTest =
    | 'contains'
    | 'not_contains'
    | 'equals'
    | 'not_equals'
    | 'is_empty'
    | 'is_not_empty'
    | 'gt'
    | 'lt'
    | 'between';

const holds = (cell: unknown, word: string): boolean =>
    Array.isArray(cell)
        ? cell.some((each) => String(each).toLowerCase().includes(word))
        : cellText(cell).toLowerCase().includes(word);

// The same words, or the same number or day however it is written
const same = (cell: unknown, wanted: string, word: string): boolean =>
    typeof cell === 'boolean'
        ? String(cell) === word
        : cellText(cell).toLowerCase() === word ||
          compareCell(cell, wanted) === 0;

const empty = (cell: unknown): boolean =>
    cell === null ||
    cell === undefined ||
    cell === '' ||
    (Array.isArray(cell) && cell.length === 0);

/**
 * Whether a cell meets a test: a filter's and a colour rule's alike, so the two
 * never disagree. `upTo` is the other end of a "between", which takes both ends
 * in, whichever way round they are given.
 */
export function cellPasses(
    cell: unknown,
    test: CellTest,
    wanted: string,
    upTo = '',
): boolean {
    const word = wanted.toLowerCase().trim();

    switch (test) {
        case 'contains':
            return holds(cell, word);
        case 'not_contains':
            return !holds(cell, word);
        case 'equals':
            return same(cell, wanted, word);
        case 'not_equals':
            return !same(cell, wanted, word);
        case 'is_empty':
            return empty(cell);
        case 'is_not_empty':
            return !empty(cell);
        case 'gt':
            return (compareCell(cell, wanted) ?? 0) > 0;
        case 'lt':
            return (compareCell(cell, wanted) ?? 0) < 0;
        case 'between': {
            const fromLow = compareCell(cell, wanted);
            const fromHigh = compareCell(cell, upTo);

            return (
                fromLow !== null &&
                fromHigh !== null &&
                ((fromLow >= 0 && fromHigh <= 0) ||
                    (fromLow <= 0 && fromHigh >= 0))
            );
        }
        default:
            return true;
    }
}
