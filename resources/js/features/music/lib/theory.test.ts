import { describe, expect, it } from 'vitest';
import { PATTERNS, writePattern } from './patterns';
import { chordsOf } from './theory';

describe('a key’s chords', () => {
    it('are the seven of C major, named and numbered', () => {
        expect(
            chordsOf('C', 'major').map((c) => `${c.numeral} ${c.name}`),
        ).toEqual([
            'I C',
            'ii Dm',
            'iii Em',
            'IV F',
            'V G',
            'vi Am',
            'vii° Bdim',
        ]);
    });

    it('in A minor start on Am, with C as its III', () => {
        const chords = chordsOf('A', 'minor');
        expect(chords[0].name).toBe('Am');
        expect(chords[2].name).toBe('C');
        expect(chords[0].pitches).toEqual([57, 60, 64]);
    });
});

describe('drum patterns', () => {
    it('put a rock beat in every bar, with a fill in the last', () => {
        const rock = PATTERNS.find((p) => p.name === 'Rock')!;
        const notes = writePattern(rock, 4, 2, true);
        const kicks = notes
            .filter((n) => n.p === 36 && n.t < 4)
            .map((n) => n.t);
        expect(kicks).toEqual([0, 1.5, 2]);
        // The fill rolls on the snare in the last bar's second half
        expect(
            notes.filter((n) => n.p === 38 && n.t >= 6).length,
        ).toBeGreaterThan(4);
    });

    it('fit a bar of three beats', () => {
        const rock = PATTERNS.find((p) => p.name === 'Rock')!;
        expect(
            Math.max(...writePattern(rock, 3, 1, false).map((n) => n.t)),
        ).toBeLessThan(3);
    });
});
