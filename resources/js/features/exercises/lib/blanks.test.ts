import { describe, expect, it } from 'vitest';
import cases from '../../../../../tests/fixtures/blanks.json';
import { blanksIn, looksNumber, parts, settingOf } from './blanks';
import type { Question } from './exercises';
import {
    addsUp,
    evenShare,
    parts as shares,
    takesPartial,
} from './partialMarks';

// The same cases App\Support\Exercise\Blanks is tested on (ExerciseBlanksTest)
describe('reading blanks', () => {
    it.each(cases)('$about', ({ words, parts: expected, numbers }) => {
        expect(parts(words)).toEqual(expected);
        expect(blanksIn(words).map(looksNumber)).toEqual(numbers);
    });

    it('keeps "\\[[" as written, for Markdown to show as "[["', () => {
        expect(parts('a \\[[b]] c')).toEqual([{ text: 'a \\[[b]] c' }]);
    });

    it('gives each blank a setting, said or taken for it', () => {
        expect(settingOf(undefined, ['10'], 0)).toEqual({ kind: 'number' });
        expect(settingOf(undefined, ['I'], 0)).toEqual({ kind: 'text' });
        expect(settingOf([{ kind: 'text' }], ['10'], 0)).toEqual({
            kind: 'text',
        });
        expect(settingOf([{ tolerance: 1 } as never], ['10'], 0)).toMatchObject(
            { kind: 'number', tolerance: 1 },
        );
    });
});

describe('part marks for blanks', () => {
    const question = (each?: number | null): Question => ({
        id: 'q-blanks',
        kind: 'blanks',
        prompt: 'V = [[I]] × [[R]] gives [[10]] V',
        points: 3,
        hint: '',
        why: '',
        partial: { each },
    });

    it('shares its points between its blanks', () => {
        expect(takesPartial(question())).toBe(true);
        expect(shares(question())).toBe(3);
        expect(evenShare(question())).toBe(1);
        expect(addsUp(question(null))).toBeNull();
        expect(addsUp(question(1))).toBeNull();
        expect(addsUp(question(2))).toContain('3 blanks at 2 come to 6');
    });
});
