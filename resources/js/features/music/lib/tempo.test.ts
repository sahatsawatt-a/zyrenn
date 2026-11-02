import { describe, expect, it } from 'vitest';
import type { SongContent } from './song';
import {
    beatAt,
    heardAt,
    piecesOf,
    secondsAt,
    songSeconds,
    tempoAt,
    tempoSteps,
} from './tempo';

const song = (tempos: SongContent['tempos'] = []) =>
    ({ tempo: 120, beats: 4, bars: 4, tempos }) as SongContent;

describe('a song’s tempo along it', () => {
    it('without changes, is its own all through', () => {
        expect(secondsAt(song(), 8)).toBe(4);
        expect(beatAt(song(), 4)).toBe(8);
        expect(tempoSteps(song())).toEqual([]);
    });

    it('changes at a bar at once', () => {
        const s = song([{ bar: 3, bpm: 60, ramp: false }]);
        expect(tempoAt(s, 7)).toBe(120);
        expect(tempoAt(s, 8)).toBe(60);
        // Two bars at 120 (4 s), then two at 60 (8 s)
        expect(songSeconds(s)).toBe(12);
        expect(beatAt(s, 6)).toBe(10);
    });

    it('glides there beat by beat from the change before', () => {
        const s = song([{ bar: 3, bpm: 60, ramp: true }]);
        expect(tempoAt(s, 0)).toBe(120);
        expect(tempoAt(s, 4)).toBe(90);
        expect(tempoAt(s, 8)).toBe(60);
        expect(tempoSteps(s).map((step) => step.beat)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7, 8,
        ]);
        expect(beatAt(s, secondsAt(s, 5.5))).toBeCloseTo(5.5);
    });
});

describe('a song worked on in pieces', () => {
    it('hears a swung off-beat late, and the beat where it is', () => {
        const swung = { ...song(), swing: 0.5 };

        expect(heardAt(swung, 1)).toBe(0.5);
        // At 120, a beat is 0.5 s, and half swing is a sixth of it late
        expect(heardAt(swung, 1.5)).toBeCloseTo(0.75 + 0.5 / 6);
        expect(heardAt(song(), 1.5)).toBe(0.75);
    });

    it('cuts it into whole bars, every bar in one piece', () => {
        // At 120, a 4/4 bar is 2 s
        const long = { ...song(), bars: 5 };

        expect(piecesOf(long)).toEqual([
            { from: 0, to: 8, toBar: 2 },
            { from: 8, to: 16, toBar: 4 },
            { from: 16, to: 20, toBar: 5 },
        ]);
    });

    it('goes by what the bars last where the tempo changes', () => {
        const slower = {
            ...song(),
            tempos: [{ bar: 2, bpm: 30, ramp: false }],
        };

        // The first bar 2 s, the next 8 s
        expect(piecesOf(slower).map((piece) => piece.toBar)).toEqual([2, 3, 4]);
    });
});
