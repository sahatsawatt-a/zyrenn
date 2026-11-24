import type { SamplerSettings, SynthSettings } from '../lib/song';
import * as Tone from 'tone';
import { CLICK_BASE_DB } from '../lib/clickLevel';
import type { NoiseKind } from '../lib/noise';
import { kit, once } from './drumKits';
import { NOISES, held } from './noiseVoices';
import { SAMPLED, sampled } from './sampledVoices';
import type { Samples } from './sampledVoices';
import { TUNED, tuned } from './tunedVoices';
import type { Voice } from './voice';

// The instruments a track plays, all made by synthesis here -- nothing to
// download, nothing to license, ready the moment the page is. Each is a
// Voice: hit() for a note the song plays at a time on the audio clock,
// down() and up() for a key held now, played at once (never through the
// song's scheduler, whose look-ahead would be heard as lag). The names are
// SongContent::INSTRUMENTS's.
//
// Each kind has a file of its own (tunedVoices, drumKits, sampledVoices,
// noiseVoices; what a Voice is, in voice.ts). Here: the voice a track asks
// for, the synth and the sampler made from its own settings, and the
// metronome.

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

/**
 * The voice for an instrument; an unknown one plays the piano. Given
 * `samples` (samplesFor), a sampled one uses those and fetches nothing.
 */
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
