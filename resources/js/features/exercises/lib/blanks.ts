// A fill-in-the-blanks question's words, read as App\Support\Exercise\Blanks
// reads them (both are tested on tests/fixtures/blanks.json): each blank
// written where it goes with its answers, "[[I | current]]", other answers
// after a "|". "\[[" is a "[[" that starts no blank, and stays as written,
// as Markdown shows it as "[["; inside a blank "\|", "\]" and "\\" are the
// character. A blank ends on its line.

export type Part = { text: string } | { blank: number; answers: string[] };

export type BlankKind = 'text' | 'number';

/** How one blank is marked: words, or a number within a tolerance. */
export type BlankSetting = {
    kind: BlankKind;
    tolerance?: number;
    tolerance_kind?: 'amount' | 'percent';
    // Typed after the number or not; else the word written after the blank
    unit?: string;
};

export const MAX_BLANKS = 20;

/** Where a blank opened before `from` ends: its "]]", on the same line. */
const closing = (words: string, from: number): number | null => {
    for (let at = from; at < words.length; at++) {
        if (words[at] === '\n') return null;

        if (words[at] === '\\') {
            at++;
            continue;
        }

        if (words.startsWith(']]', at)) return at;
    }

    return null;
};

const answersIn = (inside: string): string[] => {
    const answers: string[] = [];
    let one = '';

    for (let at = 0; at < inside.length; at++) {
        const character = inside[at];

        if (character === '\\' && ['|', ']', '\\'].includes(inside[at + 1])) {
            one += inside[++at];
            continue;
        }

        if (character === '|') {
            answers.push(one);
            one = '';
            continue;
        }

        one += character;
    }

    answers.push(one);

    return [...new Set(answers.map((answer) => answer.trim()).filter(Boolean))];
};

/** Words read into what they say and their blanks, in order. */
export function parts(words: string): Part[] {
    const found: Part[] = [];
    let buffer = '';
    let count = 0;
    let at = 0;

    while (at < words.length) {
        if (words.startsWith('\\[[', at)) {
            buffer += '\\[[';
            at += 3;
            continue;
        }

        const end = words.startsWith('[[', at) ? closing(words, at + 2) : null;

        if (end !== null) {
            if (buffer) found.push({ text: buffer });
            buffer = '';
            found.push({
                blank: count++,
                answers: answersIn(words.slice(at + 2, end)),
            });
            at = end + 2;
            continue;
        }

        buffer += words[at];
        at++;
    }

    if (buffer) found.push({ text: buffer });

    return found;
}

/** Each blank's answers, in order. */
export const blanksIn = (words: string): string[][] =>
    parts(words).flatMap((part) => ('blank' in part ? [part.answers] : []));

// As PHP's is_numeric reads a number
const NUMERIC = /^\s*[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?\s*$/i;

/**
 * Whether a blank is a number unless it is said otherwise: all its answers
 * are written as numbers, or as formulas filled in as one.
 */
export const looksNumber = (answers: string[]): boolean =>
    answers.length > 0 &&
    answers.every((answer) => NUMERIC.test(answer) || answer.startsWith('{{'));

/** A blank's setting, or what the server takes it for when none is given. */
export const settingOf = (
    settings: BlankSetting[] | undefined,
    answers: string[],
    at: number,
): BlankSetting => ({
    ...settings?.[at],
    kind: settings?.[at]?.kind ?? (looksNumber(answers) ? 'number' : 'text'),
});
