import * as Tone from 'tone';
import { now, safely } from './voice';
import type { Voice } from './voice';

// The drum kits, acoustic and electronic, made by synthesis: a drum a note,
// struck from a membrane, noise or metal.

/** A drum: struck at a time, louder or softer. */
type Drum = {
    strike(time: number, velocity: number): void;
    nodes: Tone.ToneAudioNode[];
};

/**
 * A synth that plays one sound at a time, struck at `time` -- never at or
 * before the last time it was struck, which it refuses.
 */
export function once(strike: (time: number, velocity: number) => void) {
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

export function kit(electro: boolean): Voice {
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
