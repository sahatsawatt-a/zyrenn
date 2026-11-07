// A table's formula as it is written: the word being typed and what goes on
// from it, the names it uses that the table doesn't have (and what each was
// likely meant to be), and formulas made from plain words. The table's fields,
// parameters and functions come from the server (TableFormulaPreviewController),
// so nothing here keeps its own list.
import {
    namesUsed as namesUsedIn,
    slipsFrom,
    suggestFrom,
    typedAt as typedAtIn,
} from '@/lib/formulaBox';
import type { BoxOption, Slip as BoxSlip, Used } from '@/lib/formulaBox';
import { closestName } from '@/lib/suggest';

export type FormulaField = {
    name: string;
    label: string;
    type: string;
    // The row's own number: never a quantity to work with
    primary?: boolean;
};

/** What a formula in this table can use. */
export type FormulaCan = {
    fields: FormulaField[];
    parameters: string[];
    functions: Record<string, string>;
};

export type Suggestion = BoxOption;

/** A field as a formula reads it best: by its label, in brackets. */
export const fieldText = (field: Pick<FormulaField, 'name' | 'label'>) =>
    field.label.includes(']') ? field.name : `[${field.label}]`;

/** What is being typed at `cursor`: a [label] begun, or a bare word, and where it starts. */
export const typedAt = (text: string, cursor: number) =>
    typedAtIn(text, cursor);

/** The table's fields and parameters, as the box offers them. */
export const optionsOf = (can: FormulaCan): BoxOption[] => [
    ...can.fields.map((field): BoxOption => ({
        id: field.name,
        kind: 'field',
        label: field.label,
        insert: fieldText(field),
        hint: field.type,
    })),
    ...can.parameters.map((name): BoxOption => ({
        id: name,
        kind: 'parameter',
        label: name,
        insert: name,
        hint: 'parameter',
    })),
];

/** What goes on from the word being typed: fields, parameters, then functions. */
export const suggest = (
    text: string,
    cursor: number,
    can: FormulaCan,
    most = 6,
): { from: number; items: Suggestion[] } =>
    suggestFrom(text, cursor, optionsOf(can), can.functions, { most });

export type { Used };

/** The names a formula uses as values: [labels] and bare words. */
export const namesUsed = (text: string): Used[] => namesUsedIn(text);

/** A name the table doesn't have, and what it was likely meant to be. */
export type Slip = BoxSlip;

/** The names in `text` this table doesn't have, each with its likely meaning. */
export function slipsIn(text: string, can: FormulaCan): Slip[] {
    const labels = can.fields.map((field) => field.label);
    const known = new Set(
        [
            ...can.fields.flatMap((field) => [field.name, field.label]),
            ...can.parameters,
        ].map((name) => name.toLowerCase()),
    );

    return slipsFrom(
        namesUsed(text),
        (used) => known.has(used.word.toLowerCase()),
        (used) => {
            const label = closestName(used.word, labels);
            const field = can.fields.find((one) => one.label === label);

            if (field) {
                return { meant: field.label, insert: fieldText(field) };
            }

            const parameter = used.bracket
                ? null
                : closestName(used.word, can.parameters);

            return parameter ? { meant: parameter, insert: parameter } : null;
        },
    );
}

export { replaced } from '@/lib/formulaBox';

/** Words as a formula writes them: in quotes, a quote inside doubled away. */
const quoted = (words: string) => `"${words.replace(/"/g, "'")}"`;

/** How each common formula is made from what is chosen in its form. */
export const BUILDERS = {
    /** Every row's value of a field, added up, in this table or another. */
    addUp: (table: string, field: string) =>
        `sum(table(${quoted(table)}).${field})`,
    average: (table: string, field: string) =>
        `avg(table(${quoted(table)}).${field})`,
    /** A share of something, in percent: 7 percent of [Price]. */
    percentOf: (percent: number, of: string) => `${of} * ${percent} / 100`,
    round: (what: string, places: number) => `round(${what}, ${places})`,
    ifThen: (test: string, yes: string, no: string) =>
        `if(${test}, ${yes}, ${no})`,
    daysBetween: (from: string, to: string) => `days(${from}, ${to})`,
    /** Fields and words joined into one line of text. */
    join: (parts: string[], between: string) =>
        parts.join(` & ${quoted(between)} & `),
} as const;

/** A word or a number as a value in a formula: numbers bare, the rest quoted. */
export const valueText = (given: string) =>
    /^-?\d+(\.\d+)?$/.test(given.trim()) ? given.trim() : quoted(given);
