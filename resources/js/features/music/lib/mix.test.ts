import { describe, expect, it } from 'vitest';
import {
    echoRepeats,
    echoSeconds,
    gainOf,
    hasEq,
    kicksOf,
    levelAt,
    levelCorners,
    roomSeconds,
    worksOnTheWhole,
} from './mix';
import type { SongContent, Track } from './song';

const track = (more: Partial<Track> = {}): Track => ({
    id: 'a',
    name: 'a',
    kind: 'notes',
    instrument: 'piano',
    volume: 0,
    pan: 0,
    reverb: 0,
    delay: 0,
    mute: false,
    solo: false,
    notes: [],
    ...more,
});

const song = (more: Partial<SongContent> = {}): SongContent => ({
    tempo: 120,
    beats: 4,
    bars: 16,
    metronome: false,
    key: 'C',
    scale: 'major',
    lyrics: [],
    sections: [],
    tempos: [],
    swing: 0,
    tracks: [],
    ...more,
});

describe('a song made before the mixer', () => {
    it('keeps the room and echo it always had', () => {
        expect(roomSeconds(song())).toBe(2.8);
        expect(echoSeconds(song({ tempo: 60 }))).toBe(0.25);
        expect(echoRepeats(song())).toBe(0.3);
    });

    it('has nothing in the way', () => {
        expect(worksOnTheWhole(track())).toBe(false);
        expect(hasEq(track())).toBe(false);
        expect(hasEq(track({ eq: { low: 0, mid: 0, high: 0 } }))).toBe(false);
        expect(levelCorners(track(), song())).toEqual([]);
        expect(levelAt(track(), 8, 4)).toBe(0);
    });
});

describe('the echo', () => {
    it('waits in beats of the song once a time is chosen', () => {
        expect(echoSeconds(song({ tempo: 120, fx: { echo: 0.5 } }))).toBe(0.25);
        expect(echoSeconds(song({ tempo: 60, fx: { echo: 1.5 } }))).toBe(1.5);
    });
});

describe('a level drawn', () => {
    const drawn = track({
        levels: [
            { bar: 9, db: 0 },
            { bar: 5, db: -12 },
        ],
    });

    it('is flat outside its points and a line between them', () => {
        expect(levelAt(drawn, 0, 4)).toBe(-12);
        expect(levelAt(drawn, 16, 4)).toBe(-12);
        expect(levelAt(drawn, 24, 4)).toBe(-6);
        expect(levelAt(drawn, 32, 4)).toBe(0);
        expect(levelAt(drawn, 60, 4)).toBe(0);
    });

    it('turns into corners in seconds, starting at the first level', () => {
        const corners = levelCorners(drawn, song());

        expect(corners[0]).toEqual([0, gainOf(-12)]);
        expect(corners[1]).toEqual([8, gainOf(-12)]);
        expect(corners.at(-1)).toEqual([16, gainOf(0)]);
        // A corner a bar, so the line stays straight in dB
        expect(corners).toHaveLength(6);
    });

    it('means the track is heard whole', () => {
        expect(worksOnTheWhole(drawn)).toBe(true);
        expect(worksOnTheWhole(track({ comp: 0.4 }))).toBe(true);
        expect(worksOnTheWhole(track({ duck: 0.4 }))).toBe(true);
    });
});

describe('the kicks', () => {
    it('are what the drum tracks play on the kick, in order', () => {
        const tracks = [
            track({
                kind: 'drums',
                notes: [
                    { p: 36, t: 4, d: 0.25, v: 1 },
                    { p: 38, t: 1, d: 0.25, v: 1 },
                ],
            }),
            track({
                kind: 'drums',
                notes: [{ p: 36, t: 0, d: 0.25, v: 1 }],
            }),
            track({ notes: [{ p: 36, t: 2, d: 1, v: 1 }] }),
        ];

        expect(kicksOf(song({ tracks }))).toEqual([0, 4]);
    });
});
