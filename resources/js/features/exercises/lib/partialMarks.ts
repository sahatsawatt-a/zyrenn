import { blanksIn } from './blanks';
import type { Question } from './exercises';

// Part of a question's points for an answer not wholly right, as its writer
// sets it (App\Support\Exercise\PartialMarks, which does the marking): points
// for each right choice less a penalty for each wrong one, a number's bands,
// points for each pair or blank. Left out, a question is all or nothing.

export type Band = { within: number; share: number };

export type Partial = {
    // Points for each right choice, pair or blank; left out, its points shared evenly
    each?: number | null;
    // What each wrong choice takes off
    penalty?: number;
    // A number's: a share of its points within so much of the answer
    bands?: Band[];
    // A robot challenge's: its points times how far its best program got
    score?: boolean;
};

export const PARTIAL_KINDS = [
    'choices',
    'number',
    'match',
    'blanks',
    'robot',
] as const;

export const MAX_BANDS = 5;

export const takesPartial = (question: Pick<Question, 'kind'>) =>
    (PARTIAL_KINDS as readonly string[]).includes(question.kind);

/** Points as they are shown: to two places, a whole number without any. */
export const points = (value: number) => String(Math.round(value * 100) / 100);

/** How many right choices, pairs or blanks share its points. */
export const parts = (question: Question) =>
    question.kind === 'match'
        ? (question.pairs?.length ?? 0)
        : question.kind === 'blanks'
          ? blanksIn(question.prompt).length
          : (question.options ?? []).filter((option) => option.right).length;

/** What each right choice or pair earns when nothing else is said. */
export const evenShare = (question: Question) => {
    const count = parts(question);

    return count ? Math.round((question.points / count) * 100) / 100 : 0;
};

/** A band a little wider than the last, or than its tolerance. */
export const nextBand = (question: Question): Band => {
    const bands = question.partial?.bands ?? [];
    const last = bands[bands.length - 1];
    const tolerance = question.tolerance ?? 0;
    const percent = question.tolerance_kind === 'percent';

    if (last) {
        return {
            within: last.within * 2,
            share: Math.max(1, Math.floor(last.share / 2)),
        };
    }

    return {
        within: tolerance > 0 ? tolerance * 5 : percent ? 5 : 1,
        share: 50,
    };
};

/** Switched on with what is usual for its kind. */
export const partialFor = (question: Question): Partial =>
    question.kind === 'robot'
        ? { score: true }
        : question.kind === 'number'
          ? { bands: [nextBand({ ...question, partial: undefined })] }
          : question.kind === 'choices'
            ? { each: null, penalty: 0 }
            : { each: null };

/**
 * Said when what each right choice or pair earns doesn't come to what the
 * question is worth: full marks still need every one right, and no more than
 * its points are ever given.
 */
export const addsUp = (question: Question): string | null => {
    const each = question.partial?.each;
    const count = parts(question);

    if (each === null || each === undefined || !count) return null;

    const all = Math.round(each * count * 100) / 100;

    if (all === question.points) return null;

    const what =
        question.kind === 'match'
            ? 'pairs'
            : question.kind === 'blanks'
              ? 'blanks'
              : 'right choices';

    return all > question.points
        ? `${count} ${what} at ${points(each)} come to ${points(all)}, and it is worth ${question.points}: no more than ${question.points} is given.`
        : `${count} ${what} at ${points(each)} come to ${points(all)}, and it is worth ${question.points}: the rest comes only with every one right.`;
};
