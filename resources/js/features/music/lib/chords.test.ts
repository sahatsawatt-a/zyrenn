import { describe, expect, it } from 'vitest';
import fixture from '../../../../../tests/fixtures/chords.json';
import { chordNotes, readChord, readLine } from './chords';

describe('chords by name', () => {
    it.each(fixture.cases)('reads $name', ({ name, pitches, bass }) => {
        expect(readChord(name)).toEqual({ pitches, bass });
    });

    it.each(fixture.refused)('refuses "%s"', (name) => {
        expect(readChord(name)).toBeNull();
    });

    it('reads a line a bar each, a dash keeping the last', () => {
        expect(readLine('F Dm - Bb | C', 5)).toEqual({
            chords: [
                [5, 'F'],
                [6, 'Dm'],
                [8, 'Bb'],
                [9, 'C'],
            ],
            wrong: [],
        });
        expect(readLine('F H9').wrong).toEqual(['H9']);
    });

    it('writes each style, a chord lasting until the next', () => {
        const held = chordNotes(
            [
                [1, 'C'],
                [3, 'G'],
            ],
            'sustain',
            4,
            4,
        );
        expect(held.filter((n) => n.t === 0).map((n) => n.d)).toEqual([
            8, 8, 8,
        ]);
        expect(chordNotes([[1, 'C']], 'block', 4, 1)).toHaveLength(12);
        expect(chordNotes([[1, 'C']], 'strum', 4, 1)).toHaveLength(24);
        expect(
            chordNotes([[1, 'C']], 'arpeggio', 4, 1).map((n) => n.p),
        ).toEqual([60, 64, 67, 72, 60, 64, 67, 72]);
        expect(
            chordNotes([[1, 'C/E']], 'sustain', 4, 1, true).map((n) => n.p),
        ).toEqual([40, 40, 40, 40]);
    });
});
