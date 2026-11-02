import { describe, expect, it } from 'vitest';
import type { SongContent } from './song';
import { beatAt, secondsAt, songSeconds, tempoAt, tempoSteps } from './tempo';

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
