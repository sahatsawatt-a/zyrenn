import { cellPasses } from '@/features/tables/composables/filterCompare';
import type { Tone } from '@/features/tables/composables/tones';
import type { RowData } from '@/types';

// A table's colour rules (#138): a column, a test, a colour, for its cell or
// its whole row, tried in order. The server only keeps them
// (App\Support\Table\TableFormats); here they are worked out, by the same test
// as a filter's, for the grid and for a table shown in a note.

export type FormatCondition =
    | 'equals'
    | 'contains'
    | 'gt'
    | 'lt'
    | 'between'
    | 'is_empty'
    | 'is_not_empty';

export type FormatRule = {
    id: string;
    column: string;
    condition: FormatCondition;
    value: string;
    // The other end of a "between"
    upTo: string;
    tone: Tone;
    scope: 'cell' | 'row';
};

export const CONDITIONS: { value: FormatCondition; label: string }[] = [
    { value: 'equals', label: 'is' },
    { value: 'contains', label: 'contains' },
    { value: 'gt', label: 'is more than' },
    { value: 'lt', label: 'is less than' },
    { value: 'between', label: 'is between' },
    { value: 'is_empty', label: 'is empty' },
    { value: 'is_not_empty', label: 'is not empty' },
];

export const takesValue = (condition: FormatCondition): boolean =>
    condition !== 'is_empty' && condition !== 'is_not_empty';

/** A rule still being filled in colours nothing. */
const ready = (rule: FormatRule): boolean =>
    !takesValue(rule.condition) ||
    (rule.value.trim() !== '' &&
        (rule.condition !== 'between' || rule.upTo.trim() !== ''));

export type RowFormat = { row: Tone | null; cells: Record<string, Tone> };

/**
 * What the rules make of a row. A place takes the colour of the first rule that
 * fits it: a rule for a cell colours that cell, one for the row every cell an
 * earlier rule hasn't, and nothing after a row's rule can change what is left.
 */
export function formatOf(
    rules: readonly FormatRule[] | undefined,
    row: RowData,
): RowFormat {
    const out: RowFormat = { row: null, cells: {} };

    for (const rule of rules ?? []) {
        if (out.row) {
            break;
        }

        if (
            !ready(rule) ||
            (rule.scope === 'cell' && rule.column in out.cells) ||
            !cellPasses(row[rule.column], rule.condition, rule.value, rule.upTo)
        ) {
            continue;
        }

        if (rule.scope === 'row') {
            out.row = rule.tone;
        } else {
            out.cells[rule.column] = rule.tone;
        }
    }

    return out;
}
