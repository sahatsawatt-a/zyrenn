import type { SamplerSettings, SynthSettings } from '../lib/song';
import * as Tone from 'tone';
import { CLICK_BASE_DB } from '../lib/clickLevel';
import { noiseChannel, partsOf } from '../lib/noise';
import { GRAND_TOUCH, PLAYED_TOUCH, cutoffFor, gainFor } from '../lib/touch';
import type { Touch } from '../lib/touch';
import type { NoiseKind, NoisePart } from '../lib/noise';

// The instruments a track plays, all made by synthesis here -- nothing to
// download, nothing to license, ready the moment the page is. Each is a
// Voice: hit() for a note the song plays at a time on the audio clock,
// down() and up() for a key held now, played at once (never through the
// song's scheduler, whose look-ahead would be heard as lag). The names are
// SongContent::INSTRUMENTS's.

export type Voice = {
    output: Tone.ToneAudioNode;
    hit(
        p: number,
        time: number,
        duration: number,
        velocity: number,
        moving?: Moving,
    ): void;
    down(p: number, velocity: number): void;
    up(p: number): void;
    allOff(): void;
    dispose(): void;
    /** Settled once it can sound: a sampled one has its notes loaded. */
    readonly ready?: Promise<void>;
    /** A sampled one told which notes it will play, to load those. */
    need?(pitches: Iterable<number>): void;
    /** Whether a sampled one couldn't load, and plays a simpler sound. */
    standingIn?: () => boolean;
    /** A held one's sound on from `time`. */
    hold?(time: number): void;
    /** And off from `time`. */
    letGo?(time: number): void;
};

/** A note's pitch moving (lib/song.ts), with how long a beat lasts there. */
export type Moving = {
    bend?: [number, number][];
    vib?: number;
    beat: number;
};

/** How a note moves, played over `seconds`; undefined when it doesn't. */
export const movingOf = (
    note: { d: number; bend?: [number, number][]; vib?: number },
    seconds: number,
): Moving | undefined =>
    note.bend?.length || note.vib
        ? { bend: note.bend, vib: note.vib, beat: seconds / note.d }
        : undefined;

/** Semitones from its own pitch, `at` seconds into the note. */
export function movedAt(moving: Moving, at: number): number {
    const points = moving.bend ?? [];
    let bent = 0;
    let from: [number, number] = [0, 0];

    for (const [beat, semitones] of points) {
        const seconds = beat * moving.beat;

        if (at >= seconds) {
            bent = semitones;
            from = [seconds, semitones];
            continue;
        }

        bent =
            seconds > from[0]
                ? from[1] +
                  ((semitones - from[1]) * (at - from[0])) / (seconds - from[0])
                : semitones;
        break;
    }

    // Vibrato comes in once the note has sounded a moment, as a player's does
    const width =
        (moving.vib ?? 0) * Math.max(0, Math.min(1, (at - 0.1) / 0.2));

    return bent + width * Math.sin(2 * Math.PI * 5.5 * at);
}

const freq = (p: number) => Tone.Frequency(p, 'midi').toFrequency();

/**
 * A note played, or let go of quietly when Tone won't: it refuses to start
 * one of a synth's voices again at the very moment it last started, which a
 * busy page can come to -- that one note is lost, not the song.
 */
function safely(play: () => unknown): void {
    try {
        play();
    } catch (error) {
        if (!String(error).includes('strictly greater')) {
            throw error;
        }
    }
}

/** One of a synth's notes held now, on the audio clock with no look-ahead. */
const now = () => Tone.immediate();

// ------------------------------------------------------------------ Tuned

type Poly = Tone.PolySynth;

function tuned(synth: Poly, ...chain: Tone.ToneAudioNode[]): Voice {
    const output = new Tone.Gain(1);
    synth.chain(...chain, output);
    synth.maxPolyphony = 24;

    return {
        output,
        hit: (p, time, duration, velocity) =>
            safely(() =>
                synth.triggerAttackRelease(freq(p), duration, time, velocity),
            ),
        down: (p, velocity) =>
            safely(() => synth.triggerAttack(freq(p), now(), velocity)),
        up: (p) => safely(() => synth.triggerRelease(freq(p), now())),
        allOff: () => synth.releaseAll(now()),
        dispose: () => {
            synth.dispose();
            chain.forEach((node) => node.dispose());
            output.dispose();
        },
    };
}

const TUNED: Record<string, () => Voice> = {
    // Voices sung on "ooh", slow to swell: a choir behind the song
    choir: () =>
        tuned(
            new Tone.PolySynth(Tone.Synth, {
                oscillator: { type: 'fatsine', count: 4, spread: 30 },
                envelope: {
                    attack: 0.45,
                    decay: 0.3,
                    sustain: 0.85,
                    release: 1.6,
                },
                volume: -14,
            }),
            new Tone.Vibrato(5, 0.08),
            new Tone.Filter(1400, 'lowpass'),
        ),
    timpani: () =>
        tuned(
            new Tone.PolySynth(Tone.MembraneSynth, {
                pitchDecay: 0.04,
                octaves: 1.5,
                envelope: {
                    attack: 0.002,
                    decay: 1.4,
                    sustain: 0,
                    release: 1.2,
                },
                volume: -4,
            }),
            new Tone.Filter(900, 'lowpass'),
        ),
    // The synthesised piano: the stand-in until the sampled one is fetched
    'fm-piano': () =>
        tuned(
            new Tone.PolySynth(Tone.FMSynth, {
                harmonicity: 2,
                modulationIndex: 1.6,
                oscillator: { type: 'sine' },
                modulation: { type: 'triangle' },
                envelope: {
                    attack: 0.002,
                    decay: 1.6,
                    sustain: 0.08,
                    release: 0.9,
                },
                modulationEnvelope: {
                    attack: 0.002,
                    decay: 0.5,
                    sustain: 0.1,
                    release: 0.5,
                },
                volume: -6,
            }),
            new Tone.Filter(4200, 'lowpass'),
        ),
    keys: () =>
        tuned(
            new Tone.PolySynth(Tone.FMSynth, {
                harmonicity: 3.01,
                modulationIndex: 14,
                oscillator: { type: 'sine' },
                modulation: { type: 'sine' },
                envelope: {
                    attack: 0.002,
                    decay: 2,
                    sustain: 0.2,
                    release: 0.8,
                },
                modulationEnvelope: {
                    attack: 0.002,
                    decay: 0.25,
                    sustain: 0,
                    release: 0.2,
                },
                volume: -10,
            }),
            new Tone.Tremolo(4, 0.25).start(),
        ),
    bass: () =>
        tuned(
            new Tone.PolySynth(Tone.MonoSynth, {
                oscillator: { type: 'sawtooth' },
                filter: { Q: 2, type: 'lowpass', rolloff: -24 },
                filterEnvelope: {
                    attack: 0.001,
                    decay: 0.2,
                    sustain: 0.3,
                    release: 0.2,
                    baseFrequency: 110,
                    octaves: 2.6,
                },
                envelope: {
                    attack: 0.004,
                    decay: 0.3,
                    sustain: 0.6,
                    release: 0.2,
                },
                volume: -6,
            }),
        ),
    lead: () =>
        tuned(
            new Tone.PolySynth(Tone.Synth, {
                oscillator: { type: 'fatsawtooth', count: 3, spread: 24 },
                envelope: {
                    attack: 0.01,
                    decay: 0.2,
                    sustain: 0.6,
                    release: 0.3,
                },
                volume: -14,
            }),
            new Tone.Filter(3500, 'lowpass'),
        ),
    pad: () =>
        tuned(
            new Tone.PolySynth(Tone.Synth, {
                oscillator: { type: 'fattriangle', count: 3, spread: 40 },
                envelope: {
                    attack: 0.5,
                    decay: 0.5,
                    sustain: 0.8,
                    release: 2.5,
                },
                volume: -14,
            }),
            new Tone.Filter(2400, 'lowpass'),
        ),
    pluck: () =>
        tuned(
            new Tone.PolySynth(Tone.Synth, {
                oscillator: { type: 'triangle' },
                envelope: {
                    attack: 0.001,
                    decay: 0.35,
                    sustain: 0,
                    release: 0.2,
                },
                volume: -6,
            }),
        ),
    bell: () =>
        tuned(
            new Tone.PolySynth(Tone.FMSynth, {
                harmonicity: 3.5,
                modulationIndex: 12,
                envelope: {
                    attack: 0.001,
                    decay: 2.5,
                    sustain: 0,
                    release: 2,
                },
                modulationEnvelope: {
                    attack: 0.001,
                    decay: 1.5,
                    sustain: 0,
                    release: 1,
                },
                volume: -12,
            }),
        ),
};

// ------------------------------------------------------------------ Drums

/** A drum: struck at a time, louder or softer. */
type Drum = {
    strike(time: number, velocity: number): void;
    nodes: Tone.ToneAudioNode[];
};

/**
 * A synth that plays one sound at a time, struck at `time` -- never at or
 * before the last time it was struck, which it refuses.
 */
function once(strike: (time: number, velocity: number) => void) {
    let last = -1;

    return (time: number, velocity: number) => {
        const at = time <= last ? last + 0.001 : time;
        last = at;
        safely(() => strike(at, velocity));
    };
}

function membrane(
    note: string,
    options: ConstructorParameters<typeof Tone.MembraneSynth>[0],
    out: Tone.ToneAudioNode,
): Drum {
    const synth = new Tone.MembraneSynth(options).connect(out);

    return {
        strike: once((time, velocity) =>
            synth.triggerAttackRelease(note, 0.3, time, velocity),
        ),
        nodes: [synth],
    };
}

function noise(
    options: ConstructorParameters<typeof Tone.NoiseSynth>[0],
    filter: Tone.Filter,
    out: Tone.ToneAudioNode,
    body?: Drum,
): Drum {
    const synth = new Tone.NoiseSynth(options).chain(filter, out);

    return {
        strike: once((time, velocity) => {
            synth.triggerAttackRelease(0.2, time, velocity);
            body?.strike(time, velocity * 0.6);
        }),
        nodes: [synth, filter, ...(body?.nodes ?? [])],
    };
}

function metal(
    frequency: number,
    options: ConstructorParameters<typeof Tone.MetalSynth>[0],
    out: Tone.ToneAudioNode,
): Drum {
    const synth = new Tone.MetalSynth(options).connect(out);

    return {
        strike: once((time, velocity) =>
            synth.triggerAttackRelease(frequency, 0.1, time, velocity),
        ),
        nodes: [synth],
    };
}

function kit(electro: boolean): Voice {
    const output = new Tone.Gain(1);
    const hat = (decay: number, volume: number) =>
        metal(
            electro ? 520 : 400,
            {
                envelope: { attack: 0.001, decay, release: 0.01 },
                harmonicity: 5.1,
                modulationIndex: 32,
                resonance: electro ? 7500 : 6000,
                octaves: 1.5,
                volume,
            },
            output,
        );
    const tom = (note: string) =>
        membrane(
            note,
            {
                pitchDecay: 0.02,
                octaves: electro ? 3 : 2,
                envelope: { attack: 0.001, decay: 0.35, sustain: 0 },
                volume: -6,
            },
            output,
        );

    // Each made when it is first struck: a kit is dozens of oscillators running
    // whether or not they are heard, and a song plays few of its drums
    const makers: Record<number, () => Drum> = {
        36: () =>
            membrane(
                'C1',
                electro
                    ? {
                          pitchDecay: 0.2,
                          octaves: 8,
                          envelope: { attack: 0.001, decay: 0.9, sustain: 0 },
                      }
                    : {
                          pitchDecay: 0.05,
                          octaves: 6,
                          envelope: { attack: 0.001, decay: 0.4, sustain: 0 },
                      },
                output,
            ),
        38: () =>
            noise(
                {
                    noise: { type: 'white' },
                    envelope: {
                        attack: 0.001,
                        decay: electro ? 0.25 : 0.18,
                        sustain: 0,
                    },
                    volume: -8,
                },
                new Tone.Filter(electro ? 1800 : 1200, 'highpass'),
                output,
                membrane(
                    'G2',
                    {
                        pitchDecay: 0.01,
                        octaves: 2,
                        envelope: { attack: 0.001, decay: 0.1, sustain: 0 },
                        volume: -10,
                    },
                    output,
                ),
            ),
        39: () =>
            noise(
                {
                    noise: { type: 'pink' },
                    envelope: { attack: 0.001, decay: 0.12, sustain: 0 },
                    // The narrow filter takes most of the noise away: this is
                    // what brings a clap level with a snare at the same touch
                    volume: 12,
                },
                new Tone.Filter({ frequency: 1500, type: 'bandpass', Q: 1 }),
                output,
            ),
        42: () => hat(0.05, -16),
        46: () => hat(0.35, -18),
        45: () => tom('G2'),
        48: () => tom('C3'),
        50: () => tom('E3'),
        49: () =>
            metal(
                300,
                {
                    envelope: { attack: 0.001, decay: 1.4, release: 0.2 },
                    harmonicity: 5.1,
                    modulationIndex: 40,
                    resonance: 5000,
                    octaves: 1.5,
                    volume: -20,
                },
                output,
            ),
        51: () =>
            metal(
                500,
                {
                    envelope: { attack: 0.001, decay: 0.9, release: 0.2 },
                    harmonicity: 3.1,
                    modulationIndex: 20,
                    resonance: 7000,
                    octaves: 1,
                    volume: -22,
                },
                output,
            ),
    };

    const drums = new Map<number, Drum>();
    const drum = (p: number) => {
        if (!drums.has(p) && makers[p]) {
            drums.set(p, makers[p]());
        }

        return drums.get(p);
    };

    const strike = (p: number, time: number, velocity: number) =>
        drum(p)?.strike(time, velocity);

    return {
        output,
        hit: (p, time, _duration, velocity) => strike(p, time, velocity),
        down: (p, velocity) => strike(p, now(), velocity),
        up: () => {},
        allOff: () => {},
        dispose: () => {
            drums.forEach((made) =>
                made.nodes.forEach((node) => node.dispose()),
            );
            output.dispose();
        },
    };
}

// ------------------------------------------------------------------ Sampled

/**
 * Recorded instruments, a note every few semitones, the notes between
 * played from the nearest (bin/music-samples fetches them into
 * public/music-samples). Salamander Grand Piano by Alexander Holm, and
 * tonejs-instruments by Nicholas Brosowsky from public domain recordings:
 * both CC BY 3.0. Each falls back to a synthesised stand-in when its files
 * aren't there.
 */
type Sampled = {
    /** Folder and the notes in it, as the files are named ("Ds4"). */
    sets: SampleSet[];
    release: number;
    /** How it answers soft and hard playing; none: only louder and softer. */
    touch?: Touch;
    /** Its recordings have two sides, which summed to one would cancel. */
    stereo?: boolean;
    /** Recordings louder or softer than those beside them, in dB, evened out. */
    trims?: Record<string, number>;
    volume: number;
    /** What it plays when its notes can't be loaded. */
    standIn: string;
    /** Effects it is played through: a warmer tone, an amp's drive. */
    through?: () => Tone.ToneAudioNode[];
};

type SampleSet = {
    folder: string;
    notes: string[];
    below?: number;
    from?: number;
    /** The same notes elsewhere, if these can't be loaded. */
    fallback?: string;
};

const SAMPLES = '/music-samples';

const ELECTRIC =
    'Cs2 E2 Fs2 A2 C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5 Fs5 A5 C6'.split(' ');

const SAMPLED: Record<string, Sampled> = {
    piano: {
        sets: [
            {
                folder: 'grand',
                fallback: 'piano',
                notes: 'A0 C1 Ds1 Fs1 A1 C2 Ds2 Fs2 A2 C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5 Fs5 A5 C6 Ds6 Fs6 A6 C7 Ds7 Fs7 A7 C8'.split(
                    ' ',
                ),
            },
        ],
        release: 1.2,
        // Recorded played hard, and in stereo: as loud as the take it replaced
        // at a middling strength, a little softer below it and louder above
        volume: -8.3,
        touch: GRAND_TOUCH,
        stereo: true,
        // Each against the median of the two either side, first 250 ms in stereo
        trims: {
            Fs3: 1.7,
            C4: -4.3,
            Ds4: 1.1,
            A5: 2.8,
            Ds6: -2.8,
            Fs6: 1,
            A6: -1,
        },
        standIn: 'fm-piano',
    },
    // A section: cellos below middle C, violins from it up
    strings: {
        sets: [
            {
                folder: 'cello',
                notes: 'C2 Ds2 F2 A2 C3 Ds3 Fs3 A3'.split(' '),
                below: 60,
            },
            {
                folder: 'violin',
                notes: 'C4 E4 G4 A4 C5 E5 G5 A5 C6 E6 G6 A6 C7'.split(' '),
                from: 60,
            },
        ],
        release: 1.4,
        volume: -1,
        touch: PLAYED_TOUCH,
        standIn: 'pad',
    },
    cello: {
        sets: [
            {
                folder: 'cello',
                notes: 'C2 Ds2 F2 A2 C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5'.split(' '),
            },
        ],
        release: 1.2,
        volume: -1,
        touch: PLAYED_TOUCH,
        standIn: 'pad',
    },
    contrabass: {
        sets: [
            {
                folder: 'contrabass',
                notes: 'Fs1 As1 C2 D2 E2 Fs2 Gs2 A2 Cs3 E3 Gs3 B3'.split(' '),
            },
        ],
        release: 1,
        volume: 1,
        touch: PLAYED_TOUCH,
        standIn: 'bass',
    },
    violin: {
        sets: [
            {
                folder: 'violin',
                notes: 'A3 C4 E4 G4 A4 C5 E5 G5 A5 C6 E6 G6 A6 C7'.split(' '),
            },
        ],
        release: 1.2,
        volume: -3,
        touch: PLAYED_TOUCH,
        standIn: 'lead',
    },
    guitar: {
        sets: [
            {
                folder: 'guitar',
                notes: 'E2 G2 As2 Cs3 E3 G3 As3 Cs4 E4 G4 As4 Cs5 D5'.split(
                    ' ',
                ),
            },
        ],
        release: 1,
        volume: 1,
        touch: PLAYED_TOUCH,
        standIn: 'pluck',
    },
    harp: {
        sets: [
            {
                folder: 'harp',
                notes: 'B1 D2 F2 A2 C3 E3 G3 B3 D4 F4 A4 C5 E5 G5 B5 D6 F6 A6 D7'.split(
                    ' ',
                ),
            },
        ],
        release: 2,
        volume: -1,
        touch: PLAYED_TOUCH,
        standIn: 'pluck',
    },
    horn: {
        sets: [
            {
                folder: 'horn',
                notes: 'A1 C2 Ds2 G2 D3 F3 A3 C4 D5 F5'.split(' '),
            },
        ],
        release: 1,
        volume: -3,
        touch: PLAYED_TOUCH,
        standIn: 'pad',
    },
    trumpet: {
        sets: [
            {
                folder: 'trumpet',
                notes: 'F3 A3 C4 Ds4 F4 G4 As4 D5 F5 A5 C6'.split(' '),
            },
        ],
        release: 0.8,
        volume: -5,
        touch: PLAYED_TOUCH,
        standIn: 'lead',
    },
    flute: {
        sets: [
            {
                folder: 'flute',
                notes: 'C4 E4 A4 C5 E5 A5 C6 E6 A6 C7'.split(' '),
            },
        ],
        release: 0.8,
        volume: -3,
        touch: PLAYED_TOUCH,
        standIn: 'lead',
    },
    // The electric: clean, warm for jazz, or through an overdriven amp
    eguitar: {
        sets: [{ folder: 'eguitar', notes: ELECTRIC }],
        release: 0.8,
        volume: -1,
        touch: PLAYED_TOUCH,
        standIn: 'pluck',
    },
    jazzguitar: {
        sets: [{ folder: 'eguitar', notes: ELECTRIC }],
        release: 1,
        volume: 0,
        touch: PLAYED_TOUCH,
        standIn: 'pluck',
        through: () => [
            new Tone.Filter(1600, 'lowpass'),
            new Tone.EQ3(2, -1, -6),
        ],
    },
    overdrive: {
        sets: [{ folder: 'eguitar', notes: ELECTRIC }],
        release: 0.6,
        volume: -6,
        standIn: 'lead',
        through: () => [
            new Tone.Distortion({ distortion: 0.55, wet: 1 }),
            new Tone.Filter(3200, 'lowpass'),
        ],
    },
    // Driven harder for a lead: no mud below, its middle pushed forward
    rockguitar: {
        sets: [{ folder: 'eguitar', notes: ELECTRIC }],
        release: 0.25,
        volume: -9,
        standIn: 'lead',
        through: () => [
            new Tone.Filter(180, 'highpass'),
            new Tone.Distortion({ distortion: 0.85, oversample: '2x', wet: 1 }),
            new Tone.EQ3(-3, 4, -1),
            new Tone.Filter(5000, 'lowpass'),
        ],
    },
    ebass: {
        sets: [
            {
                folder: 'ebass',
                notes: 'E1 G1 As1 Cs2 E2 G2 As2 Cs3 E3 G3 As3 Cs4 E4 G4'.split(
                    ' ',
                ),
            },
        ],
        release: 0.6,
        volume: 1,
        touch: PLAYED_TOUCH,
        standIn: 'bass',
    },
};

/** Whether an instrument's sound has two sides, for its channel to keep. */
export const isStereo = (instrument: string) =>
    SAMPLED[instrument]?.stereo === true || NOISES.includes(instrument);

/** "Ds4" as a note's name, "D#4". */
const noteOf = (file: string) => file.replace('s', '#');

/** A sampled instrument's set that plays `p`: the one whose range it is in. */
const setOf = (kept: Sampled, p: number) =>
    kept.sets.find(
        (set) =>
            (set.below === undefined || p < set.below) &&
            (set.from === undefined || p >= set.from),
    ) ?? kept.sets[0];

/** Recordings already decoded, by folder and file; none: use the stand-in. */
export type Samples = Map<string, AudioBuffer>;

/** The file a set plays `p` from: the nearest, the one above on a tie. */
function nearestFile(set: SampleSet, p: number): string {
    const away = (file: string) => {
        const by = Tone.Frequency(noteOf(file)).toMidi() - p;

        return Math.abs(by) * 2 - (by > 0 ? 1 : 0);
    };

    return set.notes.reduce((best, file) =>
        away(file) < away(best) ? file : best,
    );
}

/**
 * A recording with both sides as loud and pulling the same way. The grand's
 * microphones hear its middle about 3 dB to the right, which would lean a whole
 * song that way. They are far enough apart for some notes to reach them out of
 * step, so on a phone's one speaker those notes all but cancel (C5 by 10 dB);
 * turning one side over brings that within 3 dB. The width stays.
 */
function evened(buffer: AudioBuffer): AudioBuffer {
    if (buffer.numberOfChannels !== 2) {
        return buffer;
    }

    const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)];
    const part = Math.min(buffer.length, Math.round(buffer.sampleRate));
    let [l, r, both] = [0, 0, 0];

    for (let i = 0; i < part; i++) {
        l += left[i] * left[i];
        r += right[i] * right[i];
        both += left[i] * right[i];
    }

    if (l > 0 && r > 0) {
        const middle = Math.sqrt((l + r) / 2);
        const toLeft = middle / Math.sqrt(l);
        const toRight = (middle / Math.sqrt(r)) * (both < 0 ? -1 : 1);

        for (let i = 0; i < buffer.length; i++) {
            left[i] *= toLeft;
            right[i] *= toRight;
        }
    }

    return buffer;
}

/**
 * Every recording decoded once for the page, however many tracks or exports
 * play it: a phone can't hold each its own copy.
 */
const decoded = new Map<string, Promise<AudioBuffer>>();

function recording(set: SampleSet, file: string): Promise<AudioBuffer> {
    const key = `${set.folder}/${file}`;
    let loading = decoded.get(key);

    if (!loading) {
        const fetchIt = (folder: string) =>
            Tone.ToneAudioBuffer.load(`${SAMPLES}/${folder}/${file}.mp3`);
        loading = fetchIt(set.folder)
            .catch((error) => {
                if (set.fallback) {
                    return fetchIt(set.fallback);
                }

                throw error;
            })
            .then(evened);
        // Not kept when it fails: it may load the next time it is asked for
        loading.catch(() => decoded.delete(key));
        decoded.set(key, loading);
    }

    return loading;
}

/**
 * The recordings a sampled instrument needs for `pitches`, decoded, or
 * undefined for an instrument that isn't sampled.
 */
export async function samplesFor(
    instrument: string,
    pitches: Iterable<number>,
): Promise<Samples | undefined> {
    const kept = SAMPLED[instrument];

    if (!kept) {
        return undefined;
    }

    const wanted = new Map<string, [SampleSet, string]>();

    for (const p of pitches) {
        const set = setOf(kept, p);
        const file = nearestFile(set, p);
        wanted.set(`${set.folder}/${file}`, [set, file]);
    }

    const samples: Samples = new Map();

    try {
        await Promise.all(
            [...wanted].map(async ([key, [set, file]]) =>
                samples.set(key, await recording(set, file)),
            ),
        );
    } catch {
        return new Map();
    }

    return samples;
}

/**
 * A sampled instrument as a Voice: each note a recording played at the rate
 * that brings it to its pitch, through a low-pass as dark as it is soft. Only
 * the recordings its notes need are loaded; a key played beyond them sounds
 * from the nearest it has, and has its own for the next time. If none can be
 * loaded its stand-in plays instead, so a song never goes silent. Given
 * `samples`, it plays those at once and fetches nothing.
 */
function sampled(kept: Sampled, samples?: Samples): Voice {
    const output = new Tone.Gain(1);
    // Its effects between its notes and its way out
    const effects = kept.through?.() ?? [];
    const into = effects[0] ?? output;

    if (effects.length) {
        effects.reduce((from, to) => from.connect(to)).connect(output);
    }

    const level = new Tone.Gain(Tone.dbToGain(kept.volume)).connect(into);
    const touch: Touch = kept.touch ?? PLAYED_TOUCH;
    const trims = new Map<number, number>(
        Object.entries(kept.trims ?? {}).map(([file, db]) => [
            Tone.Frequency(noteOf(file)).toMidi(),
            Tone.dbToGain(db),
        ]),
    );
    let standIn: Voice | null = null;

    const useStandIn = () => {
        if (!standIn) {
            standIn = (TUNED[kept.standIn] ?? TUNED['fm-piano'])();
            standIn.output.connect(output);
        }
    };

    // What it has to play from, by set and by the pitch of the recording
    const banks = new Map(
        kept.sets.map((set) => [set, new Map<number, AudioBuffer>()]),
    );
    const asked = new Set<string>();
    let pending: Promise<unknown> = Promise.resolve();
    let dropped = false;

    const pitchOf = (file: string) => Tone.Frequency(noteOf(file)).toMidi();

    const load = (set: SampleSet, file: string) => {
        const key = `${set.folder}/${file}`;

        if (asked.has(key)) {
            return;
        }

        asked.add(key);
        pending = Promise.all([
            pending,
            recording(set, file)
                .then((buffer) => banks.get(set)!.set(pitchOf(file), buffer))
                .catch(() => {
                    asked.delete(key);

                    // Nothing at all to play from: the stand-in
                    if (
                        !dropped &&
                        [...banks.values()].every((bank) => !bank.size)
                    ) {
                        useStandIn();
                    }
                }),
        ]);
    };

    const need = (pitches: Iterable<number>) => {
        if (samples) {
            return;
        }

        let any = false;

        for (const p of pitches) {
            const set = setOf(kept, p);
            load(set, nearestFile(set, p));
            any = true;
        }

        // A track with no notes yet: something for its keys to sound from
        if (!any && !asked.size) {
            kept.sets.forEach((set) =>
                load(set, set.notes[Math.floor(set.notes.length / 2)]),
            );
        }
    };

    if (samples) {
        for (const set of kept.sets) {
            for (const file of set.notes) {
                const sample = samples.get(`${set.folder}/${file}`);

                if (sample) {
                    banks.get(set)!.set(pitchOf(file), sample);
                }
            }
        }

        if (!samples.size) {
            useStandIn();
        }
    }

    /** All that sounds or is yet to, to stop it. */
    const active = new Set<Tone.ToneBufferSource>();
    /** Keys held now, each pitch's in the order pressed. */
    const held = new Map<number, Tone.ToneBufferSource[]>();

    /** A note from its nearest recording; null when it has none yet. */
    const play = (
        p: number,
        time: number,
        velocity: number,
        duration?: number,
        moving?: Moving,
    ): Tone.ToneBufferSource | null => {
        const set = setOf(kept, p);
        const bank = banks.get(set)!;
        const exact = pitchOf(nearestFile(set, p));

        if (!bank.has(exact)) {
            need([p]);
        }

        const from = bank.has(exact)
            ? exact
            : [...bank.keys()].reduce<number | null>(
                  (best, one) =>
                      best === null || Math.abs(one - p) < Math.abs(best - p)
                          ? one
                          : best,
                  null,
              );

        if (from === null) {
            return null;
        }

        const buffer = bank.get(from)!;
        const rate = (at: number) =>
            2 ** ((p - from + (moving ? movedAt(moving, at) : 0)) / 12);
        const source = new Tone.ToneBufferSource({
            url: buffer,
            curve: 'exponential',
            fadeIn: moving ? 0.002 : 0,
            fadeOut: kept.release,
            playbackRate: rate(0),
        });
        const cutoff = kept.touch ? cutoffFor(kept.touch, velocity, p) : null;
        const context = source.context;
        const filter = cutoff ? context.createBiquadFilter() : null;

        if (filter) {
            filter.type = 'lowpass';
            filter.frequency.value = cutoff!;
            source.connect(filter);
            filter.connect(level.input as unknown as AudioNode);
        } else {
            source.connect(level);
        }

        active.add(source);
        // Tone lets it go itself once told it ended, when playing live; offline
        // this runs before any sound is made, so it must not let go of it here
        source.onended = () => {
            active.delete(source);

            if (!context.isOffline) {
                filter?.disconnect();
            }
        };

        if (moving && duration !== undefined) {
            source.playbackRate.setValueAtTime(rate(0), time);

            for (let at = 0.02; at < duration; at += 0.02) {
                source.playbackRate.linearRampToValueAtTime(
                    rate(at),
                    time + at,
                );
            }
        }

        source.start(
            time,
            0,
            moving ? undefined : buffer.duration / rate(0),
            gainFor(touch, velocity) * (trims.get(from) ?? 1),
        );

        if (duration !== undefined) {
            source.stop(time + duration);
        }

        return source;
    };

    return {
        output,
        get ready() {
            return samples ? Promise.resolve() : pending.then(() => undefined);
        },
        need,
        standingIn: () => standIn !== null,
        hit: (p, time, duration, velocity, moving) => {
            if (standIn) {
                standIn.hit(p, time, duration, velocity);
            } else {
                play(p, time, velocity, duration, moving);
            }
        },
        down: (p, velocity) => {
            if (standIn) {
                standIn.down(p, velocity);

                return;
            }

            const source = play(p, now(), velocity);

            if (source) {
                held.set(p, [...(held.get(p) ?? []), source]);
            }
        },
        up: (p) => {
            if (standIn) {
                standIn.up(p);

                return;
            }

            const [first, ...others] = held.get(p) ?? [];
            first?.stop(now());
            held.set(p, others);
        },
        allOff: () => {
            standIn?.allOff();
            active.forEach((source) => source.stop(now()));
            active.clear();
            held.clear();
        },
        dispose: () => {
            dropped = true;
            standIn?.dispose();
            active.forEach((source) => source.dispose());
            level.dispose();
            effects.forEach((effect) => effect.dispose());
            output.dispose();
        },
    };
}

// ------------------------------------------------------------------ Noise

const NOISES = ['white', 'pink', 'brown', 'rain'];

/**
 * One channel of noise, made off the page's own thread: half a minute of it
 * takes long enough to be heard as a stumble in whatever else is playing. Made
 * here instead, stumble and all, where no worker can be started.
 */
function noiseMade(
    part: NoisePart,
    length: number,
    rate: number,
    seed: number,
    level: number,
): Promise<Float32Array> {
    return new Promise((resolve) => {
        const here = () =>
            resolve(noiseChannel(part, length, rate, seed, level));

        try {
            const worker = new Worker(
                new URL('./noise.worker.ts', import.meta.url),
                { type: 'module' },
            );
            worker.onmessage = ({ data }) => {
                worker.terminate();
                resolve(data);
            };
            worker.onerror = () => {
                worker.terminate();
                here();
            };
            worker.postMessage({ part, length, rate, seed, level });
        } catch {
            here();
        }
    });
}

/** Each noise's parts as sound, made once for the rate it is played at. */
const noises = new Map<string, Promise<AudioBuffer[]>>();
/** The same once they are made, for what can't wait. */
const noisesMade = new Map<string, AudioBuffer[]>();

/** A noise made, ready for a voice to play it from then on. */
export function noiseBuffers(
    kind: NoiseKind,
    rate: number,
): Promise<AudioBuffer[]> {
    const key = `${kind}@${rate}`;
    let making = noises.get(key);

    if (!making) {
        making = Promise.all(
            partsOf(kind).map(async ({ part, seconds, level }, at) => {
                const length = Math.round(seconds * rate);
                // Two unrelated channels: around the listener, not in one spot
                const [left, right] = await Promise.all([
                    noiseMade(part, length, rate, 2 * at + 1, level),
                    noiseMade(part, length, rate, 2 * at + 2, level),
                ]);
                const sound = new AudioBuffer({
                    numberOfChannels: 2,
                    length,
                    sampleRate: rate,
                });
                sound.copyToChannel(left as Float32Array<ArrayBuffer>, 0);
                sound.copyToChannel(right as Float32Array<ArrayBuffer>, 1);

                return sound;
            }),
        ).then((sounds) => {
            noisesMade.set(key, sounds);

            return sounds;
        });
        noises.set(key, making);
    }

    return making;
}

/** Noise held for as long as the song plays, going round; no notes. */
function held(kind: NoiseKind): Voice {
    const output = new Tone.Gain(1);
    const rate = output.context.sampleRate;
    const players: Tone.Player[] = [];
    let sounding = false;
    let gone = false;

    const start = (sounds: AudioBuffer[]) => {
        if (gone) {
            return;
        }

        for (const url of sounds) {
            players.push(
                new Tone.Player({
                    context: output.context,
                    url,
                    loop: true,
                    fadeIn: 0.05,
                    fadeOut: 0.3,
                }).connect(output),
            );
        }
    };
    const made = noisesMade.get(`${kind}@${rate}`);

    if (made) {
        start(made);
    }

    const ready = made
        ? Promise.resolve()
        : noiseBuffers(kind, rate).then((sounds) => {
              start(sounds);

              // Asked for while it was being made: on as soon as it is
              if (sounding) {
                  players.forEach((player) =>
                      player.start(output.context.currentTime + 0.05),
                  );
              }
          });

    const letGo = (time: number) => {
        if (sounding) {
            sounding = false;
            players.forEach((player) => player.stop(time));
        }
    };

    return {
        output,
        ready,
        hit: () => {},
        down: () => {},
        up: () => {},
        allOff: () => letGo(now()),
        dispose: () => {
            gone = true;
            players.forEach((player) => player.dispose());
            output.dispose();
        },
        hold: (time) => {
            if (!sounding) {
                sounding = true;
                players.forEach((player) => player.start(time));
            }
        },
        letGo,
    };
}

/**
 * The voice for an instrument; an unknown one plays the piano. Given
 * `samples` (samplesFor), a sampled one uses those and fetches nothing.
 */
/** The usual settings of the "synth" instrument. */
export const USUAL_SYNTH: SynthSettings = {
    wave: 'sawtooth',
    voices: 1,
    spread: 20,
    attack: 0.01,
    decay: 0.2,
    sustain: 0.6,
    release: 0.4,
    cutoff: 2000,
    resonance: 1,
    sweep: 1,
    wobbleRate: 5,
    wobble: 0,
};

/** A synth made from its settings. */
export function synthVoice(given?: Partial<SynthSettings>): Voice {
    const set = { ...USUAL_SYNTH, ...given };
    const wobble =
        set.wobble > 0
            ? [new Tone.Vibrato(set.wobbleRate, Math.min(1, set.wobble / 2))]
            : [];

    return tuned(
        new Tone.PolySynth(Tone.MonoSynth, {
            oscillator:
                set.voices > 1
                    ? {
                          type: `fat${set.wave}`,
                          count: Math.round(set.voices),
                          spread: set.spread,
                      }
                    : { type: set.wave },
            envelope: {
                attack: set.attack,
                decay: set.decay,
                sustain: set.sustain,
                release: set.release,
            },
            filter: { type: 'lowpass', Q: set.resonance },
            filterEnvelope: {
                attack: set.attack,
                decay: set.decay,
                sustain: set.sustain,
                release: set.release,
                baseFrequency: set.cutoff,
                octaves: set.sweep,
            },
            volume: -10,
        } as never),
        ...wobble,
    );
}

/**
 * A recording played on the keys: each note the file at the rate that brings it to
 * its pitch, from `root`. Nothing sounds until it has its file.
 */
export function samplerVoice(
    buffer: AudioBuffer | null,
    given?: Partial<SamplerSettings>,
): Voice {
    const output = new Tone.Gain(1);
    const root = given?.root ?? 60;
    const attack = Math.max(0.001, given?.attack ?? 0.002);
    const release = Math.max(0.005, given?.release ?? 0.1);
    const held = new Map<number, Tone.ToneBufferSource[]>();
    const play = (p: number, time: number, velocity: number) => {
        if (!buffer) {
            return null;
        }

        const level = new Tone.Gain(velocity).connect(output);
        const source = new Tone.ToneBufferSource({
            url: buffer as never,
            fadeIn: attack,
            fadeOut: release,
            playbackRate: 2 ** ((p - root) / 12),
        }).connect(level);
        // Offline this runs before any sound is made, so it must not let go then
        source.onended = () => {
            if (!source.context.isOffline) {
                source.dispose();
                level.dispose();
            }
        };
        source.start(time);

        return source;
    };

    return {
        output,
        hit: (p, time, duration, velocity) => {
            play(p, time, velocity)?.stop(time + duration);
        },
        down: (p, velocity) => {
            const source = play(p, Tone.now(), velocity);

            if (source) {
                held.set(p, [...(held.get(p) ?? []), source]);
            }
        },
        up: (p) => {
            const [first, ...others] = held.get(p) ?? [];
            first?.stop(Tone.now());
            held.set(p, others);
        },
        allOff: () => {
            held.forEach((sources) =>
                sources.forEach((source) => source.stop(Tone.now())),
            );
            held.clear();
        },
        dispose: () => output.dispose(),
    };
}

/** A track's voice: its own settings where it has them. */
export function voiceOf(
    track: {
        instrument: string;
        synth?: SynthSettings;
        sampler?: SamplerSettings;
    },
    samples?: Samples,
    sampled?: AudioBuffer | null,
): Voice {
    if (track.instrument === 'synth') {
        return synthVoice(track.synth);
    }

    if (track.instrument === 'sampler') {
        return samplerVoice(sampled ?? null, track.sampler);
    }

    return makeVoice(track.instrument, samples);
}

export function makeVoice(instrument: string, samples?: Samples): Voice {
    if (instrument === 'kit' || instrument === 'electro') {
        return kit(instrument === 'electro');
    }

    if (NOISES.includes(instrument)) {
        return held(instrument as NoiseKind);
    }

    const kept = SAMPLED[instrument];

    if (kept) {
        return sampled(kept, samples);
    }

    return (TUNED[instrument] ?? TUNED['fm-piano'])();
}

/** The metronome: a high click on the bar, a lower one on each beat. */
export function makeClick(): {
    output: Tone.ToneAudioNode;
    click(time: number, first: boolean): void;
    /** Up or down from its own level, in dB (lib/clickLevel). */
    level(db: number): void;
    dispose(): void;
} {
    const synth = new Tone.Synth({
        oscillator: { type: 'square' },
        envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.01 },
        volume: CLICK_BASE_DB,
    });
    const strike = once((time, first) =>
        synth.triggerAttackRelease(first ? 1760 : 1320, 0.03, time),
    );

    return {
        output: synth,
        click: (time, first) => strike(time, first ? 1 : 0),
        level: (db) => {
            synth.volume.value = CLICK_BASE_DB + db;
        },
        dispose: () => synth.dispose(),
    };
}
