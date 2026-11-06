import { describe, expect, it } from 'vitest';
import type { Question } from './exercises';
import {
    addsUp,
    evenShare,
    nextBand,
    partialFor,
    points,
    takesPartial,
} from './partialMarks';

const choices = (rights: number, worth = 3): Question => ({
    id: 'q-many',
    kind: 'choices',
    prompt: 'Which?',
    points: worth,
    hint: '',
    why: '',
    options: Array.from({ length: rights + 1 }, (_, at) => ({
        id: `o-${at}`,
        text: `Option ${at}`,
        right: at < rights,
    })),
});

const number = (tolerance: number, kind: 'amount' | 'percent'): Question => ({
    id: 'q-num',
    kind: 'number',
    prompt: 'How many?',
    points: 2,
    hint: '',
    why: '',
    answer: 10,
    tolerance,
    tolerance_kind: kind,
    unit: 'V',
});

describe('part marks', () => {
    it('is for several choices, a number and a match only', () => {
        expect(
            ['choice', 'choices', 'truefalse', 'number', 'match'].map((kind) =>
                takesPartial({ kind } as Question),
            ),
        ).toEqual([false, true, false, true, true]);
    });

    it('shares a question’s points evenly, to two places', () => {
        expect(evenShare(choices(3, 1))).toBe(0.33);
        expect(evenShare(choices(2, 3))).toBe(1.5);
        expect(evenShare(choices(0, 3))).toBe(0);
        expect(points(2.0100000000000002)).toBe('2.01');
        expect(points(3)).toBe('3');
    });

    it('starts a number’s band wider than its tolerance, and each next wider still', () => {
        expect(nextBand(number(1, 'percent'))).toEqual({
            within: 5,
            share: 50,
        });
        expect(nextBand(number(0, 'percent'))).toEqual({
            within: 5,
            share: 50,
        });
        expect(nextBand(number(0, 'amount'))).toEqual({ within: 1, share: 50 });
        expect(
            nextBand({
                ...number(1, 'percent'),
                partial: { bands: [{ within: 5, share: 50 }] },
            }),
        ).toEqual({ within: 10, share: 25 });
        expect(partialFor(number(0.2, 'amount'))).toEqual({
            bands: [{ within: 1, share: 50 }],
        });
        expect(partialFor(choices(2))).toEqual({ each: null, penalty: 0 });
    });

    it('says when points per right choice don’t come to the question’s worth', () => {
        const question = choices(3, 3);

        expect(addsUp({ ...question, partial: { each: null } })).toBeNull();
        expect(addsUp({ ...question, partial: { each: 1 } })).toBeNull();
        expect(addsUp({ ...question, partial: { each: 2 } })).toContain(
            'no more than 3 is given',
        );
        expect(addsUp({ ...question, partial: { each: 0.5 } })).toContain(
            'come to 1.5',
        );
    });
});
