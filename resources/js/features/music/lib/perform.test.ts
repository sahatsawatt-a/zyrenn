import { describe, expect, it } from 'vitest';
import {
    TUNING_PRESETS,
    chanceOf,
    performed,
    readScala,
    swung,
    tunedPitch,
} from './perform';
import type { Note, SongContent, Track } from './song';

const note = (t: number, over: Partial<Note> = {}): Note => ({
    p: 60,
    t,
    d: 0.25,
    v: 0.5,
    ...over,
});
const track = (notes: Note[], over: Partial<Track> = {}): Track =>
    ({
        id: 'a',
        name: 'A',
        kind: 'notes',
        instrument: 'piano',
        volume: 0,
        pan: 0,
        reverb: 0,
        delay: 0,
        mute: false,
        solo: false,
        notes,
        ...over,
    }) as Track;
const song = { tempo: 120 } as SongContent;

describe('swing', () => {
    it('leaves the beats where they are, and moves the off-beat', () => {
        expect(swung(0, 0.66, 8)).toBe(0);
        expect(swung(1, 0.66, 8)).toBe(1);
        expect(swung(0.5, 0.66, 8)).toBeCloseTo(0.66);
        expect(swung(1.5, 0.66, 8)).toBeCloseTo(1.66);
    });

    it('swings sixteenths within each eighth', () => {
        expect(swung(0.25, 0.75, 16)).toBeCloseTo(0.375);
        expect(swung(0.5, 0.75, 16)).toBeCloseTo(0.5);
    });

    it('at 50% is straight', () => {
        expect(swung(0.25, 0.5, 16)).toBeCloseTo(0.25);
    });
});

describe('how notes are played', () => {
    it('hands back the notes themselves when nothing is asked of them', () => {
        const notes = [note(0), note(1)];

        expect(performed(track(notes), song)).toBe(notes);
    });

    it('plays a note by its way of being played', () => {
        const [short, loud, faint] = performed(
            track([
                note(0, { art: 'staccato' }),
                note(1, { art: 'accent' }),
                note(2, { art: 'ghost' }),
            ]),
            song,
        );

        expect(short.d).toBeCloseTo(0.1);
        expect(loud.v).toBeCloseTo(0.65);
        expect(faint.v).toBeCloseTo(0.175);
    });

    it('holds a legato note up to the next', () => {
        const [held] = performed(
            track([note(0, { art: 'legato' }), note(2)]),
            song,
        );

        expect(held.d).toBeCloseTo(2.02);
    });

    it('drops notes by their chance, about as often as it says', () => {
        const notes = Array.from({ length: 2000 }, (_, at) =>
            note(at / 4, { chance: 0.25 }),
        );
        const played = performed(track(notes), song).length;

        expect(played).toBeGreaterThan(420);
        expect(played).toBeLessThan(580);
    });

    it('plays the same every time, and differently with another seed', () => {
        const notes = Array.from({ length: 100 }, (_, at) =>
            note(at, { chance: 0.5 }),
        );
        const of = (seed: number) =>
            performed(track(notes, { groove: { seed } }), song).map((n) => n.t);

        expect(of(1)).toEqual(of(1));
        expect(of(1)).not.toEqual(of(2));
    });

    it('keeps looseness within what it says', () => {
        const notes = Array.from({ length: 300 }, (_, at) => note(at + 1));
        const played = performed(
            track(notes, { groove: { timing: 10, velocity: 0.2 } }),
            song,
        );
        // 10 ms at 120 a minute is 0.02 of a beat
        const moves = played.map((one, at) => one.t - notes[at].t);

        expect(Math.max(...moves.map(Math.abs))).toBeLessThanOrEqual(0.02);
        expect(new Set(moves).size).toBeGreaterThan(100);
        expect(Math.max(...played.map((n) => n.v))).toBeLessThanOrEqual(0.6);
        expect(Math.min(...played.map((n) => n.v))).toBeGreaterThanOrEqual(0.4);
    });

    it('holds a note ending under the pedal until it comes up', () => {
        const [held, free] = performed(
            track([note(0, { d: 0.5 }), note(5, { d: 0.5 })], {
                pedal: [[0, 4]],
            }),
            song,
        );

        expect(held.d).toBe(4);
        expect(free.d).toBe(0.5);
    });

    it('leaves drums out of the tuning', () => {
        const tuning = { a4: 415 };

        expect(performed(track([note(0)]), { ...song, tuning })[0].p).not.toBe(
            60,
        );
        expect(
            performed(track([note(0)], { kind: 'drums' }), {
                ...song,
                tuning,
            })[0].p,
        ).toBe(60);
    });

    it('is even: its numbers don’t lean one way', () => {
        const rolls = Array.from({ length: 4000 }, (_, at) =>
            chanceOf('x', at),
        );
        const mean = rolls.reduce((sum, one) => sum + one, 0) / rolls.length;

        expect(mean).toBeGreaterThan(0.47);
        expect(mean).toBeLessThan(0.53);
    });
});

describe('tuning', () => {
    it('leaves a key where it is with no tuning', () => {
        expect(tunedPitch(69, undefined)).toBe(69);
    });

    it('moves everything for another concert pitch', () => {
        // A at 432 Hz is 31.8 cents below 440
        expect(tunedPitch(69, { a4: 432 })).toBeCloseTo(69 - 0.3177, 3);
    });

    it('gives each key its step of a scale, the octave staying whole', () => {
        const just = TUNING_PRESETS.find((one) => one.key === 'just')!.tuning!;

        expect(tunedPitch(60, just)).toBe(60);
        // The major third, 386 cents rather than 400
        expect(tunedPitch(64, just)).toBeCloseTo(63.8631, 3);
        expect(tunedPitch(72, just)).toBeCloseTo(72);
        expect(tunedPitch(48, just)).toBeCloseTo(48);
        expect(tunedPitch(59, just)).toBeCloseTo(58.8827, 3);
    });

    it('puts seven equal steps on the white keys', () => {
        const seven = TUNING_PRESETS.find(
            (one) => one.key === 'seven',
        )!.tuning!;

        expect(tunedPitch(60, seven)).toBe(60);
        expect(tunedPitch(62, seven)).toBeCloseTo(60 + 12 / 7, 1);
        expect(tunedPitch(72, seven)).toBeCloseTo(72);
    });
});

describe('a Scala file', () => {
    it('reads cents and ratios, leaving out comments', () => {
        const read = readScala(`! a comment
A test
 3
!
 100.0 first
 3/2
 2/1
`);

        expect(read?.name).toBe('A test');
        expect(read?.cents[0]).toBe(100);
        expect(read?.cents[1]).toBeCloseTo(701.955, 2);
        expect(read?.cents[2]).toBeCloseTo(1200);
    });

    it('says when it isn’t one', () => {
        expect(readScala('hello\nworld')).toBeNull();
        expect(readScala('name\n2\n100.0\n')).toBeNull();
    });
});
