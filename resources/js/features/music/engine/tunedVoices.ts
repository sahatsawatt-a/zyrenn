import * as Tone from 'tone';
import { freq, now, safely } from './voice';
import type { Voice } from './voice';

// The tuned instruments made by synthesis: pianos, keys, strings, bass,
// leads and pads, each a PolySynth through its own effects.

type Poly = Tone.PolySynth;

export function tuned(synth: Poly, ...chain: Tone.ToneAudioNode[]): Voice {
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

export const TUNED: Record<string, () => Voice> = {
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
