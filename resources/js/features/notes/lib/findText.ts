import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

/** How words are looked for: case as typed, and only whole words. */
export type FindOptions = { matchCase: boolean; wholeWord: boolean };

/** Where some words were found in a note, as document positions. */
export type Found = { from: number; to: number };

/** Past this many the count says "1000+", and no more are drawn. */
export const MOST_FOUND = 1000;

const escaped = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The pattern `words` are looked for by, or null when there is nothing to look for. */
export const patternFor = (
    words: string,
    { matchCase, wholeWord }: FindOptions,
): RegExp | null => {
    if (!words) {
        return null;
    }

    // A letter, digit or _ on either side means it is part of a longer word
    const body = wholeWord
        ? `(?<![\\p{L}\\p{N}_])${escaped(words)}(?![\\p{L}\\p{N}_])`
        : escaped(words);

    return new RegExp(body, matchCase ? 'gu' : 'giu');
};

/**
 * Every place `words` are in the note, in order. Looked for within the run of
 * text in each block: a live value, a page link or a formula in between ends
 * one run and starts the next, so words never match across one.
 */
export const findIn = (
    doc: ProseMirrorNode,
    words: string,
    options: FindOptions,
): Found[] => {
    const pattern = patternFor(words, options);
    const found: Found[] = [];

    if (!pattern) {
        return found;
    }

    const look = (text: string, start: number) => {
        pattern.lastIndex = 0;

        for (const match of text.matchAll(pattern)) {
            if (found.length >= MOST_FOUND) {
                return;
            }

            const from = start + (match.index ?? 0);
            found.push({ from, to: from + match[0].length });
        }
    };

    doc.descendants((node, pos) => {
        if (found.length >= MOST_FOUND) {
            return false;
        }

        if (!node.isTextblock) {
            return true;
        }

        let text = '';
        let start = pos + 1;

        node.forEach((child, offset) => {
            if (child.isText) {
                if (!text) {
                    start = pos + 1 + offset;
                }

                text += child.text ?? '';

                return;
            }

            look(text, start);
            text = '';
        });
        look(text, start);

        return false;
    });

    return found;
};

/**
 * `found` replaced by `words` in one change, the last first so the places
 * before it stay where they were. Each keeps the look (bold, a link) of the
 * words it replaces.
 */
export const replaceAll = (
    tr: Transaction,
    found: Found[],
    words: string,
): Transaction => {
    for (const { from, to } of [...found].reverse()) {
        tr.insertText(words, from, to);
    }

    return tr;
};

/** Which match follows `current` going `by` (1 or -1), round from the end to the start. */
export const stepTo = (current: number, by: 1 | -1, total: number): number =>
    total === 0 ? -1 : (((current + by) % total) + total) % total;

/** The match at or after `pos`, so finding starts where the caret is. */
export const nearest = (found: Found[], pos: number): number => {
    if (found.length === 0) {
        return -1;
    }

    const at = found.findIndex((match) => match.to > pos);

    return at === -1 ? 0 : at;
};
