import { describe, expect, it } from 'vitest';
import { LOUDNESS_TARGETS, measureLoudness, targetOf } from './loudness';

const RATE = 48000;

const sine = (seconds: number, frequency: number, db: number, phase = 0) => {
    const samples = new Float32Array(Math.round(seconds * RATE));
    const size = 10 ** (db / 20);

    for (let i = 0; i < samples.length; i++) {
        samples[i] =
            size * Math.sin((2 * Math.PI * frequency * i) / RATE + phase);
    }

    return samples;
};

describe('loudness as EBU R128 measures it', () => {
    it('reads the standard’s own test: 1 kHz at -23 dBFS on both sides is -23 LUFS', () => {
        const tone = sine(20, 1000, -23);
        const { integrated, momentary, shortTerm } = measureLoudness(
            tone,
            tone,
            RATE,
        );

        expect(integrated).toBeCloseTo(-23, 0);
        expect(Math.abs(integrated + 23)).toBeLessThan(0.1);
        expect(Math.abs(momentary + 23)).toBeLessThan(0.1);
        expect(Math.abs(shortTerm + 23)).toBeLessThan(0.1);
    });

    it('counts one side alone 3 LU quieter', () => {
        const tone = sine(10, 1000, -23);
        const { integrated } = measureLoudness(
            tone,
            new Float32Array(tone.length),
            RATE,
        );

        expect(Math.abs(integrated + 26)).toBeLessThan(0.2);
    });

    it('leaves silence out, so a quiet ending doesn’t pull the figure down', () => {
        const tone = sine(10, 1000, -20);
        const both = new Float32Array(tone.length * 2);
        both.set(tone);

        expect(
            Math.abs(measureLoudness(both, both, RATE).integrated + 20),
        ).toBeLessThan(0.2);
    });

    it('leaves out what lies 10 LU below the rest', () => {
        const loud = sine(10, 1000, -14);
        const quiet = sine(10, 1000, -40);
        const both = new Float32Array(loud.length + quiet.length);
        both.set(loud);
        both.set(quiet, loud.length);

        expect(
            Math.abs(measureLoudness(both, both, RATE).integrated + 14),
        ).toBeLessThan(0.3);
    });

    it('finds a peak that falls between two samples', () => {
        // A quarter of the sample rate, 45° along: every sample is at 0.707 of its top
        const tone = sine(2, RATE / 4, -3, Math.PI / 4);
        const samplePeak = 20 * Math.log10(Math.max(...tone.map(Math.abs)));
        const { truePeak } = measureLoudness(tone, tone, RATE);

        expect(samplePeak).toBeLessThan(-5.9);
        expect(truePeak).toBeGreaterThan(-3.8);
        expect(truePeak).toBeLessThan(-2.2);
    });

    it('gives the range between a loud part and a quiet one', () => {
        const loud = sine(15, 1000, -20);
        const quiet = sine(15, 1000, -30);
        const both = new Float32Array(loud.length + quiet.length);
        both.set(loud);
        both.set(quiet, loud.length);

        const { range } = measureLoudness(both, both, RATE);

        expect(range).toBeGreaterThan(8);
        expect(range).toBeLessThan(11);
    });

    it('says nothing is there rather than a number for silence', () => {
        const none = new Float32Array(RATE);

        expect(measureLoudness(none, none, RATE).integrated).toBe(-Infinity);
    });
});

describe('what a song is aimed at', () => {
    it('is Spotify’s published figure unless chosen', () => {
        expect(targetOf(undefined)).toMatchObject({ lufs: -14, truePeak: -1 });
        expect(targetOf('nothing')).toBe(LOUDNESS_TARGETS[0]);
        expect(targetOf('broadcast').lufs).toBe(-23);
    });
});
