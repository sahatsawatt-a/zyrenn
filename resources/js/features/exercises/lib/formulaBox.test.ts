import { describe, expect, it } from 'vitest';
import { exerciseOptions, exerciseSlips, madeBlank } from './formulaBox';

describe('an exercise’s formula box', () => {
    it('offers its values, then pi and e', () => {
        expect(exerciseOptions(['V', 'R']).map((one) => one.insert)).toEqual([
            'V',
            'R',
            'pi',
            'e',
        ]);
    });

    it('points out a name that isn’t one of its values, with the one meant', () => {
        const slips = exerciseSlips('V / Rr + sqrt(pi)', ['V', 'R']);
        expect(slips.map((one) => [one.word, one.meant])).toEqual([
            ['Rr', 'R'],
        ]);
        expect(exerciseSlips('V / R', ['V', 'R'])).toEqual([]);
        // Nothing close: still pointed out, with nothing to put in
        expect(exerciseSlips('zebra', ['V', 'R'])[0].meant).toBeNull();
    });

    it('in words, looks only inside {{ }}', () => {
        const text = 'A Vv volt battery: {{Vv}} V over {{= V / Rr}} ohms';
        const slips = exerciseSlips(text, ['V', 'R'], true);
        expect(slips.map((one) => one.word)).toEqual(['Vv', 'Rr']);
        expect(text.slice(slips[1].from, slips[1].to)).toBe('Rr');
    });

    it('makes the words picked out a blank, spaces left outside', () => {
        expect(madeBlank('V = I × R', 4, 5)).toEqual({
            text: 'V = [[I]] × R',
            cursor: 9,
        });
        expect(madeBlank('V = I × R', 3, 6).text).toBe('V = [[I]] × R');
        expect(madeBlank('V = ', 4, 4)).toEqual({
            text: 'V = [[]]',
            cursor: 6,
        });
    });
});
