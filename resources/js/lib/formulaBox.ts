// The formula box every screen shares (components/formula/FormulaBox.vue):
// what is being typed at the cursor, the names offered from it, the names a
// formula uses, and the ones a screen doesn't know -- each with what it was
// likely meant to be. Each screen says what its names are; this knows only
// how a formula is written: [labels], bare words, or dotted paths
// (trigger.order.total), never inside quotes, a call's name or a part of
// something else.
import { startingWith } from '@/lib/suggest';

/** A name a formula can use, as offered to be put in. */
export type BoxOption = {
    /** What a screen's own tests know it by, when not its label. */
    id?: string;
    kind: 'field' | 'parameter' | 'name' | 'value' | 'function';
    /** What is shown. */
    label: string;
    /** What goes in, in place of the word typed. */
    insert: string;
    /** Below it: a function's form, a field's kind. */
    hint: string;
};

/** How names are written on a screen: dotted paths read as one name. */
export type Writing = { dotted?: boolean };

const word = (dotted: boolean) =>
    dotted ? /[\p{L}_][\p{L}\p{N}_.]*$/u : /[\p{L}_][\p{L}\p{N}_]*$/u;

/** Whether the end of `text` is inside quoted words. */
export function inQuotes(text: string): boolean {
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

/** What is being typed at `cursor`: a [label] begun, or a bare word, and where it starts. */
export function typedAt(
    text: string,
    cursor: number,
    { dotted = false }: Writing = {},
): { word: string; from: number; bracket: boolean } {
    const before = text.slice(0, cursor);
    const open = before.lastIndexOf('[');

    if (open > before.lastIndexOf(']') && !inQuotes(before.slice(0, open))) {
        return { word: before.slice(open + 1), from: open, bracket: true };
    }

    const bare = word(dotted).exec(before);

    // A part of something else, as in trip("Kyoto").cost, is that thing's to say
    if (!bare || inQuotes(before) || before[bare.index - 1] === '.') {
        return { word: '', from: cursor, bracket: false };
    }

    return { word: bare[0], from: bare.index, bracket: false };
}

/**
 * What goes on from the word being typed: the screen's names (by what is
 * shown or what goes in), then functions -- or, inside a [, the names
 * written in brackets.
 */
export function suggestFrom(
    text: string,
    cursor: number,
    options: BoxOption[],
    functions: Record<string, string>,
    { dotted = false, most = 6 }: Writing & { most?: number } = {},
): { from: number; items: BoxOption[] } {
    const { word: typed, from, bracket } = typedAt(text, cursor, { dotted });

    if (bracket) {
        const bracketed = options.filter((one) => one.insert.startsWith('['));
        const labels = typed
            ? startingWith(
                  bracketed.map((one) => one.label),
                  typed,
                  most,
              )
            : bracketed.map((one) => one.label);

        return {
            from,
            items: labels
                .slice(0, most)
                .map((label) => bracketed.find((one) => one.label === label)!),
        };
    }

    if (!typed) {
        return { from, items: [] };
    }

    const byLabel = startingWith(
        options.map((one) => one.label),
        typed,
        most,
    );
    const byInsert = startingWith(
        options.map((one) => one.insert),
        typed,
        most,
    );
    const names = [
        ...byLabel.map((label) => options.find((one) => one.label === label)!),
        ...byInsert.map((insert) =>
            options.find((one) => one.insert === insert)!,
        ),
    ].filter(
        (one, at, all) =>
            all.findIndex((other) => other.insert === one.insert) === at &&
            one.insert !== typed,
    );
    const calls = startingWith(Object.keys(functions), typed, most).map(
        (name): BoxOption => ({
            kind: 'function',
            label: name,
            insert: `${name}(`,
            hint: functions[name],
        }),
    );

    return { from, items: [...names, ...calls].slice(0, most) };
}

/** A name used in a formula, where it is, and whether in brackets. */
export type Used = { word: string; from: number; to: number; bracket: boolean };

const KEYWORDS = new Set(['true', 'false', 'and', 'or', 'not']);

/**
 * The names a formula uses as values: [labels] and bare words (dotted paths
 * whole, when the screen writes them so), leaving out what is quoted, what
 * is called -- a function's name -- and the parts of something else (.cost).
 */
export function namesUsed(
    text: string,
    { dotted = false }: Writing = {},
): Used[] {
    const used: Used[] = [];
    const bareAt = dotted
        ? /^[\p{L}_][\p{L}\p{N}_]*(\.[\p{L}_][\p{L}\p{N}_]*)*/u
        : /^[\p{L}_][\p{L}\p{N}_]*/u;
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
            const bare = bareAt.exec(text.slice(at));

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

/** A name a screen doesn't know, and what it was likely meant to be. */
export type Slip = Used & { meant: string | null; insert: string | null };

/**
 * The names in `text` a screen doesn't know: `known` says which it does,
 * `meaning` what an unknown one was likely meant to be (null when it can't
 * say; then `flagAll` decides whether it is still pointed out).
 */
export function slipsFrom(
    used: Used[],
    known: (used: Used) => boolean,
    meaning: (used: Used) => { meant: string; insert: string } | null,
    flagAll = true,
): Slip[] {
    return used
        .filter((one) => one.word && !known(one))
        .map((one) => {
            const meant = meaning(one);

            return {
                ...one,
                meant: meant?.meant ?? null,
                insert: meant?.insert ?? null,
            };
        })
        .filter((one) => flagAll || one.meant !== null);
}

/** `text` with the part from `from` to `to` put in place by `insert`. */
export const replaced = (
    text: string,
    from: number,
    to: number,
    insert: string,
): string => text.slice(0, from) + insert + text.slice(to);

/**
 * In a template, where each {{ formula }} is: the part between the braces,
 * by where it starts and ends. One never closed runs to the end.
 */
export function formulaSpans(text: string): { from: number; to: number }[] {
    const spans: { from: number; to: number }[] = [];
    let at = 0;

    for (;;) {
        const open = text.indexOf('{{', at);

        if (open < 0) {
            return spans;
        }

        const close = text.indexOf('}}', open + 2);
        spans.push({ from: open + 2, to: close < 0 ? text.length : close });

        if (close < 0) {
            return spans;
        }

        at = close + 2;
    }
}

/** Whether `cursor` is inside a template's {{ formula }}. */
export const inFormula = (text: string, cursor: number) =>
    formulaSpans(text).some((span) => cursor >= span.from && cursor <= span.to);
