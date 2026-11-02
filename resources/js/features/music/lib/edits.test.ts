import { describe, expect, it } from 'vitest';
import { copyBars, humanize } from './edits';
import type { SongContent } from './song';

describe('notes loosened', () => {
    it('stay in the bar they were written in, and in the song', () => {
        const notes = Array.from({ length: 200 }, (_, i) => ({
            p: 60,
            t: (i % 16) * 1,
            d: 1,
            v: 0.8,
        }));

        for (const note of humanize(notes, 4, 4, 1, 1).map(
            (n, i) => [n, notes[i]] as const,
        )) {
            const [after, before] = note;
            expect(Math.floor(after.t / 4)).toBe(Math.floor(before.t / 4));
            expect(after.t).toBeLessThan(16);
            expect(after.v).toBeGreaterThanOrEqual(0.05);
        }
    });
});

describe('bars copied', () => {
    it('go onto the bars asked for, as many times over, the song made longer', () => {
        const song = {
            beats: 4,
            bars: 2,
            tracks: [
                {
                    id: 'a',
                    notes: [
                        { p: 60, t: 0, d: 1, v: 0.8 },
                        { p: 62, t: 5, d: 1, v: 0.8 },
                    ],
                },
            ],
        } as unknown as SongContent;

        copyBars(song, 1, 2, 3, 2);

        expect(song.bars).toBe(6);
        expect(song.tracks[0].notes?.map((n) => n.t)).toEqual([
            0, 5, 8, 13, 16, 21,
        ]);
    });
});
