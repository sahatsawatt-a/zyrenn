import { describe, expect, it } from 'vitest';
import { judge, resultOf, soundOf } from './soundcheck';
import type { Measures } from './soundcheck';
import type { SongContent, Track } from './song';

const track = (id: string, more: Partial<Track> = {}): Track => ({
    id,
    name: id,
    kind: 'notes',
    instrument: 'piano',
    volume: 0,
    pan: 0,
    reverb: 0,
    delay: 0,
    mute: false,
    solo: false,
    notes: [{ p: 60, t: 0, d: 1, v: 0.8 }],
    ...more,
});

const song = (tracks: Track[]): SongContent => ({
    tempo: 120,
    beats: 4,
    bars: 8,
    metronome: false,
    key: 'C',
    scale: 'major',
    lyrics: [],
    sections: [],
    tempos: [],
    swing: 0,
    tracks,
});

const measures = (more: Partial<Measures>): Measures => ({
    peak: 0.7,
    rms: -20,
    tracks: [],
    sections: [],
    ...more,
});

describe('judge', () => {
    it('finds a part as quiet as the claps once were', () => {
        const notes = judge(
            song([track('Riff'), track('Claps')]),
            measures({
                peak: 0.82,
                tracks: [
                    { id: 'Riff', name: 'Riff', peak: 0.82, rms: -22 },
                    { id: 'Claps', name: 'Claps', peak: 0.016, rms: -60 },
                ],
            }),
        );

        expect(notes).toContainEqual(
            expect.objectContaining({ level: 'problem', track: 'Claps' }),
        );
        expect(notes.some((note) => note.track === 'Riff')).toBe(false);
    });

    it('says when one track is nearly all that is heard', () => {
        const notes = judge(
            song([track('Guitar'), track('Bass'), track('Piano')]),
            measures({
                rms: -19,
                tracks: [
                    { id: 'Guitar', name: 'Guitar', peak: 0.7, rms: -19.9 },
                    { id: 'Bass', name: 'Bass', peak: 0.2, rms: -29 },
                    { id: 'Piano', name: 'Piano', peak: 0.3, rms: -32 },
                ],
            }),
        );

        expect(notes.map((note) => note.track)).toContain('Guitar');
        expect(notes.map((note) => note.track)).not.toContain('Bass');
    });

    it('says when a song reaches the ceiling or is quiet', () => {
        expect(judge(song([]), measures({ peak: 0.99 }))[0].text).toContain(
            'ceiling',
        );
        expect(judge(song([]), measures({ rms: -34 }))[0].text).toContain(
            'quiet',
        );
    });

    it('leaves out muted tracks and tracks with nothing in them', () => {
        const notes = judge(
            song([
                track('Muted', { mute: true }),
                track('Empty', { notes: [] }),
            ]),
            measures({
                tracks: [
                    { id: 'Muted', name: 'Muted', peak: 0, rms: -120 },
                    { id: 'Empty', name: 'Empty', peak: 0, rms: -120 },
                ],
            }),
        );

        expect(notes).toEqual([]);
    });

    it('hints at flat sections, a lot of reverb and one rhythm throughout', () => {
        const looped = Array.from({ length: 48 }, (_, bar) => ({
            p: 60,
            t: bar * 4,
            d: 1,
            v: 0.8,
        }));
        const notes = judge(
            song([track('Loop', { notes: looped, reverb: 1 })]),
            measures({
                sections: [
                    { bar: 1, name: 'A', rms: -20 },
                    { bar: 9, name: 'B', rms: -20.5 },
                    { bar: 17, name: 'C', rms: -19.5 },
                ],
            }),
        );
        const said = notes.map((note) => note.text).join(' ');

        expect(notes.every((note) => note.level === 'hint')).toBe(true);
        expect(said).toContain('Every section');
        expect(said).toContain('reverb');
        expect(said).toContain('rhythms');
    });
});

describe('soundOf, across a save', () => {
    it('is the same with keys in another order and flat settings dropped', () => {
        const edited = song([
            track('A', {
                eq: { low: 0, mid: 0, high: 0 },
                comp: 0,
                duck: 0,
                levels: [],
            }),
        ]);
        const saved = JSON.parse(JSON.stringify(song([track('A')])));
        saved.tracks[0] = Object.fromEntries(
            Object.entries(saved.tracks[0]).reverse(),
        );

        expect(soundOf(saved)).toBe(soundOf(edited));
    });

    it('takes a new name as the same sound, and a new tempo as not', () => {
        const one = song([track('A')]);
        const renamed = song([track('A', { name: 'Lead' })]);

        expect(soundOf(renamed)).toBe(soundOf(one));
        expect(soundOf({ ...one, tempo: 90 })).not.toBe(soundOf(one));
    });
});

describe('a song with nothing to hear', () => {
    it('says so rather than finding nothing to flag', () => {
        const [note, ...rest] = judge(
            song([track('A')]),
            measures({ peak: 0, rms: -120 }),
        );

        expect(note.text).toContain('no sound');
        expect(rest).toEqual([]);
    });

    it('says one thing about a loud moment in a quiet song', () => {
        const notes = judge(song([]), measures({ peak: 0.99, rms: -34 }));

        expect(notes).toHaveLength(1);
        expect(notes[0].text).toContain('rest is quiet');
    });
});

describe('soundOf', () => {
    it('changes with the sound, not the check or the words', () => {
        const one = song([track('A')]);
        const same = {
            ...one,
            check: resultOf(one, measures({}), '2026-11-05T00:00:00Z'),
            lyrics: [{ t: 0, text: 'la' }],
        };
        const louder = song([track('A', { volume: -3 })]);

        expect(soundOf(same)).toBe(soundOf(one));
        expect(soundOf(louder)).not.toBe(soundOf(one));
    });

    it('says how a song stands against where it is aimed', () => {
        const measuredAt = (integrated: number, truePeak: number) =>
            resultOf(
                song([]),
                {
                    peak: 0.5,
                    rms: -18,
                    tracks: [],
                    sections: [],
                    loudness: {
                        integrated,
                        truePeak,
                        momentary: integrated,
                        shortTerm: integrated,
                        shortTermMost: integrated,
                        range: 4,
                    },
                },
                '2026-11-05',
            );

        const loud = measuredAt(-9, -1.5);

        expect(loud).toMatchObject({ lufs: -9, truePeak: -1.5, range: 4 });
        // Over -14, Spotify asks for true peak below -2
        expect(loud.notes.map((one) => one.text).join()).toContain(
            'over the -2 dBTP',
        );
        expect(loud.notes.map((one) => one.text).join()).toContain(
            '5.0 LU over Spotify',
        );

        const onTarget = measuredAt(-14.2, -1.5);

        expect(onTarget.notes.map((one) => one.text).join()).not.toMatch(
            /true peak|LU over|LU under/,
        );

        const peaked = measuredAt(-16, -0.5);

        expect(peaked.notes.map((one) => one.text).join()).toContain(
            'over the -1 dBTP',
        );
    });
});
