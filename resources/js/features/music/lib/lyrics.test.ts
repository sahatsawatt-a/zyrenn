import { describe, expect, it } from 'vitest';
import {
    ordered,
    partsOf,
    placeOf,
    readLyrics,
    readPlace,
    spread,
    writeLyrics,
} from './lyrics';

describe('words to sing as text', () => {
    it('reads parts by heading, and a blank line as a new part', () => {
        const lines = readLyrics(
            'First\n\n[Chorus]\nSecond\nThird\n\nFourth',
            [],
        );

        expect(lines.map((line) => [line.text, line.part])).toEqual([
            ['First', undefined],
            ['Second', 'Chorus'],
            ['Third', 'Chorus'],
            ['Fourth', 'Part 3'],
        ]);
    });

    it('comes back from text as it went', () => {
        const text = 'First\n\n[Chorus]\nSecond\nThird\n\n[Part 3]\nFourth';

        expect(writeLyrics(readLyrics(text, []))).toBe(text);
    });

    it('keeps the places of lines kept, a chorus sung twice each its own', () => {
        const lines = readLyrics('[Chorus]\nSame\n[Again]\nSame\nNew', [
            { text: 'Same', t: 8, part: 'Chorus' },
            { text: 'Same', t: 40, part: 'Again' },
        ]);

        expect(lines.map((line) => line.t)).toEqual([8, 40, null]);
    });
});

describe('a line reworded', () => {
    const before = [
        { text: 'One', t: 0 },
        { text: 'Two', t: 4 },
        { text: 'Three', t: 8 },
    ];

    it('keeps the place of the line it replaced', () => {
        expect(
            readLyrics('One\nTwo, fixed\nThree', before).map((line) => line.t),
        ).toEqual([0, 4, 8]);
    });

    it('but a line added between waits to be placed', () => {
        expect(
            readLyrics('One\nTwo\nNew\nThree', before).map((line) => line.t),
        ).toEqual([0, 4, null, 8]);
    });

    it('nor takes a place from another part', () => {
        expect(
            readLyrics('[Chorus]\nOne, fixed', [
                { text: 'One', t: 0, part: 'Verse' },
            ]).map((line) => line.t),
        ).toEqual([null]);
    });
});

describe('placing the words', () => {
    it('orders them, one waiting staying after the line before it', () => {
        expect(
            ordered([
                { text: 'b', t: 8 },
                { text: 'waiting', t: null },
                { text: 'a', t: 0 },
            ]).map((line) => line.text),
        ).toEqual(['a', 'b', 'waiting']);
        expect(
            ordered([
                { text: 'first', t: null },
                { text: 'a', t: 0 },
            ]).map((line) => line.text),
        ).toEqual(['first', 'a']);
    });

    it('says a place as bar and beat, and reads it back', () => {
        expect(placeOf(47.75, 4)).toBe('12.4.75');
        expect(placeOf(4, 4)).toBe('2.1');
        expect(readPlace('12.4.75', 4)).toBe(47.75);
        expect(readPlace('2', 4)).toBe(4);
        expect(readPlace('2.5', 4)).toBeNull();
        expect(readPlace('0.1', 4)).toBeNull();
        expect(readPlace('soon', 4)).toBeNull();
    });

    it('spreads a part evenly, leaving the others', () => {
        const lines = [
            { text: 'a', t: 2, part: 'Verse' },
            { text: 'b', t: null, part: 'Chorus' },
            { text: 'c', t: null, part: 'Chorus' },
        ];

        expect(spread(lines, 'Chorus', 5, 2, 4).map((line) => line.t)).toEqual([
            2, 16, 24,
        ]);
        expect(spread(lines, null, 1, 1, 4).map((line) => line.t)).toEqual([
            0, 4, 8,
        ]);
        expect(partsOf(lines)).toEqual(['Verse', 'Chorus']);
    });
});
