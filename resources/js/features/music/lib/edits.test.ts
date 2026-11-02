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

        for (const note of humanize(notes, 4, 4, 1, 1, 60).map(
            (n, i) => [n, notes[i]] as const,
        )) {
            const [after, before] = note;
            expect(Math.floor(after.t / 4)).toBe(Math.floor(before.t / 4));
            expect(after.t).toBeLessThan(16);
            expect(after.v).toBeGreaterThanOrEqual(0.05);
        }
    });
});

describe('notes loosened as drummers play', () => {
    const SECONDS = 0.5;
    const seeded = (seed: number) => () => {
        seed = (seed * 16807) % 2147483647;

        return seed / 2147483647;
    };
    const grid = (count: number) =>
        Array.from({ length: count }, (_, i) => ({
            p: 42,
            t: i * 0.5,
            d: 0.25,
            v: 0.8,
        }));
    const offsets = (timing: number, tempo: number) => {
        const notes = grid(4000);

        return humanize(notes, 4, 500, timing, 0, tempo, false, seeded(11)).map(
            (one, i) => ((one.t - notes[i].t) * 60000) / tempo,
        );
    };
    const spread = (values: number[]) => {
        const mean = values.reduce((a, b) => a + b) / values.length;

        return Math.sqrt(
            values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length,
        );
    };
    const lag = (values: number[], by: number) => {
        const mean = values.reduce((a, b) => a + b) / values.length;
        const over = values.reduce((a, b) => a + (b - mean) ** 2, 0);

        return (
            values
                .slice(by)
                .reduce((a, b, i) => a + (b - mean) * (values[i] - mean), 0) /
            over
        );
    };

    it('leans with the note before as they do, fading over a bar or two', () => {
        const ms = offsets(1, 120);

        // Measured: 0.44, 0.41, 0.33, 0.18 at 1, 2, 4 and 8 hits
        expect(lag(ms, 1)).toBeGreaterThan(0.33);
        expect(lag(ms, 1)).toBeLessThan(0.55);
        expect(lag(ms, 8)).toBeGreaterThan(0.08);
        expect(lag(ms, 8)).toBeLessThan(lag(ms, 1));
        expect(Math.abs(lag(ms, 64))).toBeLessThan(0.1);
    });

    it('is as loose in ms whatever the tempo, and at full as they are', () => {
        const slow = spread(offsets(1, 60));
        const fast = spread(offsets(1, 180));

        expect(fast).toBeGreaterThan(12);
        expect(fast).toBeLessThan(18);
        expect(Math.abs(slow - fast)).toBeLessThan(1.5);
        expect(spread(offsets(0.5, 120))).toBeLessThan(fast * 0.6);
    });

    it('keeps notes struck together close together', () => {
        const chord = [60, 64, 67].map((p) => ({ p, t: 8, d: 1, v: 0.8 }));
        const loose = humanize(chord, 4, 4, 1, 0, 120);
        const ms = loose.map((one) => (one.t - 8) * SECONDS * 1000);

        expect(Math.max(...ms) - Math.min(...ms)).toBeLessThan(25);
    });

    it('keeps a strum in order, its strings leaning as one', () => {
        const strums = Array.from({ length: 200 }, (_, bar) =>
            [0, 1, 2, 3, 4, 5].map((string) => ({
                p: 40 + string * 5,
                t: bar * 4 + 1 + string * 0.03,
                d: 1,
                v: 0.8,
            })),
        ).flat();
        const loose = humanize(strums, 4, 200, 1, 0, 120);

        for (let i = 1; i < loose.length; i++) {
            if (i % 6) {
                expect(loose[i].t).toBeGreaterThan(loose[i - 1].t);
            }
        }
    });

    it('takes a song that changes tempo at each place in it', () => {
        const notes = grid(4000);
        const at = (beat: number) => (beat < 1000 ? 60 : 180);
        const moved = humanize(notes, 4, 500, 1, 0, at, false, seeded(3));
        const ms = (from: number, to: number) =>
            spread(
                moved
                    .slice(from, to)
                    .map(
                        (one, i) =>
                            ((one.t - notes[from + i].t) * 60000) /
                            at(notes[from + i].t),
                    ),
            );

        expect(Math.abs(ms(0, 2000) - ms(2000, 4000))).toBeLessThan(3);
    });

    it('gives a flat drum part accents, and leaves an accented one', () => {
        const mean = (values: number[]) =>
            values.reduce((a, b) => a + b, 0) / values.length;
        // The "and" against the backbeat, over many bars
        const andToBackbeat = (notes: { t: number; v: number }[]) =>
            mean(notes.filter((n) => n.t % 4 === 0.5).map((n) => n.v)) /
            mean(notes.filter((n) => n.t % 4 === 1).map((n) => n.v));
        const played = humanize(
            grid(800),
            4,
            100,
            0,
            0.5,
            120,
            true,
            seeded(5),
        );

        // Measured: about 0.74
        expect(andToBackbeat(played)).toBeGreaterThan(0.68);
        expect(andToBackbeat(played)).toBeLessThan(0.8);

        const twice = humanize(played, 4, 100, 0, 0.5, 120, true, seeded(6));

        expect(andToBackbeat(twice)).toBeGreaterThan(0.68);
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
