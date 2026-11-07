// A question's names for the shared formula box (components/formula/FormulaBox):
// its values that change each try, offered as typed and as chips, and pi and
// e. A question's formulas can name nothing else, so a name that isn't one of
// them is pointed out -- with the value it likely meant, when one is close.
import { formulaSpans, namesUsed, replaced, slipsFrom } from '@/lib/formulaBox';
import type { BoxOption, Slip, Used } from '@/lib/formulaBox';
import { closestName } from '@/lib/suggest';

/** Named in every question's formulas besides its values. */
export const CONSTANTS = ['pi', 'e'];

/** A value as a chip: a click puts in its name. */
export const exerciseOptions = (names: string[]): BoxOption[] => [
    ...names.map((name) => ({
        kind: 'value' as const,
        label: name,
        insert: name,
        hint: 'changes each try',
    })),
    ...CONSTANTS.map((name) => ({
        kind: 'name' as const,
        label: name,
        insert: name,
        hint: name === 'pi' ? '3.14159…' : '2.71828…',
    })),
];

/** The names used: in words, only those inside their {{ }}. */
const usedIn = (text: string, words: boolean): Used[] => {
    if (!words) {
        return namesUsed(text);
    }

    return formulaSpans(text).flatMap((span) =>
        namesUsed(
            // {{= V / R}}: the = says it is worked out, not a name
            text.slice(span.from, span.to).replace(/^(\s*)=/, '$1 '),
        ).map((one) => ({
            ...one,
            from: one.from + span.from,
            to: one.to + span.from,
        })),
    );
};

/**
 * Each name a question's formula uses that it hasn't: not one of its values,
 * nor pi or e. In words (a question, an option), only inside {{ }}.
 */
export function exerciseSlips(
    text: string,
    names: string[],
    words = false,
): Slip[] {
    const known = [...names, ...CONSTANTS].map((one) => one.toLowerCase());

    return slipsFrom(
        usedIn(text, words),
        (used) => known.includes(used.word.toLowerCase()),
        (used) => {
            const meant = closestName(used.word, names);

            return meant ? { meant, insert: meant } : null;
        },
    );
}

/**
 * The words picked out made a blank -- [[ ]] round them, their answer what
 * they said -- or, with nothing picked out, an empty one where the cursor is.
 */
export function madeBlank(
    text: string,
    from: number,
    to: number,
): { text: string; cursor: number } {
    const picked = text.slice(from, to);
    const words = picked.trim();

    if (!words) {
        return { text: replaced(text, from, to, '[[]]'), cursor: from + 2 };
    }

    // Spaces picked out at either end stay outside it
    const before = picked.length - picked.trimStart().length;
    const after = picked.length - picked.trimEnd().length;
    const blank = `[[${words}]]`;

    return {
        text: replaced(text, from + before, to - after, blank),
        cursor: from + before + blank.length,
    };
}
