// A table's formula as it is written: the word being typed and what goes on
// from it, the names it uses that the table doesn't have (and what each was
// likely meant to be), and formulas made from plain words. The table's fields,
// parameters and functions come from the server (TableFormulaPreviewController),
// so nothing here keeps its own list.
import { closestName, startingWith } from '@/lib/suggest';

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

export type Suggestion = {
    kind: 'field' | 'parameter' | 'function';
    /** What is shown. */
    label: string;
    /** What goes in, in place of the word typed. */
    insert: string;
    /** Below it: a function's form, or the field's kind. */
    hint: string;
};

/** A field as a formula reads it best: by its label, in brackets. */
export const fieldText = (field: Pick<FormulaField, 'name' | 'label'>) =>
    field.label.includes(']') ? field.name : `[${field.label}]`;

/** What is being typed at `cursor`: a [label] begun, or a bare word, and where it starts. */
export function typedAt(
    text: string,
    cursor: number,
): { word: string; from: number; bracket: boolean } {
    const before = text.slice(0, cursor);
    const open = before.lastIndexOf('[');

    if (open > before.lastIndexOf(']') && !inQuotes(before.slice(0, open))) {
        return { word: before.slice(open + 1), from: open, bracket: true };
    }

    const bare = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(before);

    // A part of something else, as in trip("Kyoto").cost, is that thing's to say
    if (!bare || inQuotes(before) || before[bare.index - 1] === '.') {
        return { word: '', from: cursor, bracket: false };
    }

    return { word: bare[0], from: bare.index, bracket: false };
}

/** Whether the end of `text` is inside quoted words. */
function inQuotes(text: string): boolean {
    let quote: string | null = null;

    for (const letter of text) {
        if (quote) {
            quote = letter === quote ? null : quote;
        } else if (letter === '"' || letter === "'") {
            quote = letter;
        }
    }

    return quote !== null;
}

/** What goes on from the word being typed: fields, parameters, then functions. */
export function suggest(
    text: string,
    cursor: number,
    can: FormulaCan,
    most = 6,
): { from: number; items: Suggestion[] } {
    const { word, from, bracket } = typedAt(text, cursor);

    if (bracket) {
        const labels = startingWith(
            can.fields.map((field) => field.label),
            word,
            most,
        );
        const all = word ? labels : can.fields.map((field) => field.label);

        return {
            from,
            items: all.slice(0, most).map((label) => {
                const field = can.fields.find((one) => one.label === label)!;

                return {
                    kind: 'field',
                    label,
                    insert: fieldText(field),
                    hint: field.type,
                };
            }),
        };
    }

    if (!word) {
        return { from, items: [] };
    }

    const fields = startingWith(
        can.fields.map((field) => field.label),
        word,
        most,
    ).map((label): Suggestion => {
        const field = can.fields.find((one) => one.label === label)!;

        return {
            kind: 'field',
            label,
            insert: fieldText(field),
            hint: field.type,
        };
    });
    const parameters = startingWith(can.parameters, word, most).map(
        (name): Suggestion => ({
            kind: 'parameter',
            label: name,
            insert: name,
            hint: 'parameter',
        }),
    );
    const functions = startingWith(Object.keys(can.functions), word, most).map(
        (name): Suggestion => ({
            kind: 'function',
            label: name,
            insert: `${name}(`,
            hint: can.functions[name],
        }),
    );

    return {
        from,
        items: [...fields, ...parameters, ...functions].slice(0, most),
    };
}

/** A name used in a formula, where it is, and whether in brackets. */
export type Used = { word: string; from: number; to: number; bracket: boolean };

const KEYWORDS = new Set(['true', 'false', 'and', 'or', 'not']);

/**
 * The names a formula uses as values: [labels] and bare words, leaving out
 * what is quoted, what is called -- a function's name -- and the parts of
 * something else (.cost).
 */
export function namesUsed(text: string): Used[] {
    const used: Used[] = [];
    let at = 0;

    while (at < text.length) {
        const letter = text[at];

        if (letter === '"' || letter === "'") {
            const end = text.indexOf(letter, at + 1);
            at = end < 0 ? text.length : end + 1;
        } else if (letter === '[') {
            const end = text.indexOf(']', at + 1);

            if (end < 0) {
                break;
            }

            used.push({
                word: text.slice(at + 1, end).trim(),
                from: at,
                to: end + 1,
                bracket: true,
            });
            at = end + 1;
        } else {
            const bare = /^[\p{L}_][\p{L}\p{N}_]*/u.exec(text.slice(at));

            if (!bare || /\d/.test(text[at - 1] ?? '')) {
                at += 1;
                continue;
            }

            const end = at + bare[0].length;
            const called = /^\s*\(/.test(text.slice(end));
            const part = text[at - 1] === '.';

            if (!called && !part && !KEYWORDS.has(bare[0].toLowerCase())) {
                used.push({ word: bare[0], from: at, to: end, bracket: false });
            }

            at = end;
        }
    }

    return used;
}

/** A name the table doesn't have, and what it was likely meant to be. */
export type Slip = Used & { meant: string | null; insert: string | null };

/** The names in `text` this table doesn't have, each with its likely meaning. */
export function slipsIn(text: string, can: FormulaCan): Slip[] {
    const labels = can.fields.map((field) => field.label);
    const known = new Set(
        [
            ...can.fields.flatMap((field) => [field.name, field.label]),
            ...can.parameters,
        ].map((name) => name.toLowerCase()),
    );

    return namesUsed(text)
        .filter((used) => used.word && !known.has(used.word.toLowerCase()))
        .map((used) => {
            const label = closestName(used.word, labels);
            const parameter = used.bracket
                ? null
                : closestName(used.word, can.parameters);
            const field = can.fields.find((one) => one.label === label);

            return {
                ...used,
                meant: label ?? parameter,
                insert: field ? fieldText(field) : parameter,
            };
        });
}

/** `text` with the part from `from` to `to` put in place by `insert`. */
export const replaced = (
    text: string,
    from: number,
    to: number,
    insert: string,
): string => text.slice(0, from) + insert + text.slice(to);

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
