import { describe, expect, it } from 'vitest';
import { readMidi, writeMidi } from './midi';
import type { SongContent } from './song';

const song = {
    tempo: 92,
    beats: 3,
    bars: 2,
    tempos: [{ bar: 2, bpm: 60, ramp: false }],
    tracks: [
        {
            id: 'd',
            name: 'Beat',
            kind: 'drums',
            instrument: 'kit',
            notes: [
                { p: 36, t: 0, d: 0.25, v: 1 },
                { p: 38, t: 1, d: 0.25, v: 0.8 },
            ],
        },
        {
            id: 'c',
            name: 'Cello line',
            kind: 'notes',
            instrument: 'cello',
            notes: [
                { p: 48, t: 0, d: 2, v: 0.7 },
                { p: 55, t: 2.5, d: 3, v: 0.6 },
            ],
        },
        {
            id: 'a',
            name: 'Voice',
            kind: 'audio',
            instrument: 'audio',
            takes: [],
        },
    ],
} as unknown as SongContent;

describe('songs as MIDI files', () => {
    it('go out and come back the same: tempo, beats, drums, instruments, notes', () => {
        const bytes = writeMidi(song, 'Test');
        expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('MThd');

        const read = readMidi(bytes);
        expect(read.tempo).toBe(92);
        expect(read.beats).toBe(3);
        expect(read.bars).toBe(2);
        expect(read.tracks.map((t) => [t.name, t.kind, t.instrument])).toEqual([
            ['Beat', 'drums', 'kit'],
            ['Cello line', 'notes', 'cello'],
        ]);
        expect(read.tracks[1].notes).toEqual([
            { p: 48, t: 0, d: 2, v: 0.7 },
            { p: 55, t: 2.5, d: 3, v: 0.6 },
        ]);
        expect(read.tracks[0].notes?.map((n) => n.p)).toEqual([36, 38]);
    });

    it('says when a file is not MIDI', () => {
        expect(() =>
            readMidi(new TextEncoder().encode('not midi at all')),
        ).toThrow('This is not a MIDI file.');
    });

    it('keeps the sustain pedal, out and back', () => {
        const read = readMidi(
            writeMidi({
                tempo: 120,
                beats: 4,
                bars: 2,
                tracks: [
                    {
                        id: 'a',
                        name: 'Piano',
                        kind: 'notes',
                        instrument: 'piano',
                        notes: [{ p: 60, t: 0, d: 1, v: 0.8 }],
                        pedal: [
                            [0, 4],
                            [4, 8],
                        ],
                    },
                ],
            } as never),
        );

        expect(read.tracks[0].pedal).toEqual([
            [0, 4],
            [4, 8],
        ]);
    });
});
