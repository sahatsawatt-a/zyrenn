import * as Tone from 'tone';
import { GRAND_TOUCH, PLAYED_TOUCH, cutoffFor, gainFor } from '../lib/touch';
import type { Touch } from '../lib/touch';
import { NOISES } from './noiseVoices';
import { TUNED } from './tunedVoices';
import { movedAt, now } from './voice';
import type { Moving, Voice } from './voice';

// The recorded instruments: their notes fetched as needed and played from
// the nearest recording, with a synthesised stand-in when they can't load.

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

export const SAMPLED: Record<string, Sampled> = {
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
export function sampled(kept: Sampled, samples?: Samples): Voice {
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
