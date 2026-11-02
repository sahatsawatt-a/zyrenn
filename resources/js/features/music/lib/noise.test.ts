import { describe, expect, it } from 'vitest';
import { NOISE_LEVEL, noiseChannel, partsOf } from './noise';
import type { NoisePart } from './noise';

const RATE = 48000;
const KINDS: NoisePart[] = ['white', 'pink', 'brown', 'wash', 'patter'];

const db = (power: number) => 10 * Math.log10(power);

function power(sound: Float32Array): number {
    return (
        sound.reduce((sum, sample) => sum + sample * sample, 0) / sound.length
    );
}

/** The power per hertz around `at` Hz, by a filter a window long, averaged. */
function near(sound: Float32Array, at: number, size = 4096): number {
    let sum = 0;
    let count = 0;

    for (let start = 0; start + size < sound.length; start += size * 4) {
        let re = 0;
        let im = 0;

        for (let i = 0; i < size; i++) {
            const window = Math.sin((Math.PI * i) / size) ** 2;
            const angle = (2 * Math.PI * at * i) / RATE;
            re += sound[start + i] * window * Math.cos(angle);
            im += sound[start + i] * window * Math.sin(angle);
        }

        sum += re * re + im * im;
        count++;
    }

    return sum / count;
}

/** Rain's two parts sounding together. */
function rain(length: number): Float32Array {
    const parts = partsOf('rain').map(({ part, level }, at) =>
        noiseChannel(part, length, RATE, 3 + at, level),
    );

    return parts[0].map((sample, i) => sample + parts[1][i]);
}

describe('noise', () => {
    it.each(KINDS)('%s is as loud as asked and never clips', (kind) => {
        const sound = noiseChannel(kind, RATE * 4, RATE, 1);

        expect(db(power(sound))).toBeCloseTo(NOISE_LEVEL, 1);
        expect(
            sound.reduce((most, one) => Math.max(most, Math.abs(one)), 0),
        ).toBeLessThan(1);
    });

    it.each(KINDS)('%s is the same from the same seed', (kind) => {
        const one = noiseChannel(kind, RATE, RATE, 7);

        expect(noiseChannel(kind, RATE, RATE, 7)).toEqual(one);
        expect(noiseChannel(kind, RATE, RATE, 8)).not.toEqual(one);
    });

    it('falls by as much an octave as its colour says', () => {
        // Averaged over four octaves, so one chance dip doesn't decide it
        const slope = (kind: NoisePart) => {
            const sound = noiseChannel(kind, RATE * 20, RATE, 3);

            return (db(near(sound, 8000)) - db(near(sound, 500))) / 4;
        };

        expect(Math.abs(slope('white'))).toBeLessThan(1);
        expect(slope('pink')).toBeGreaterThan(-4);
        expect(slope('pink')).toBeLessThan(-2);
        expect(slope('brown')).toBeGreaterThan(-7);
        expect(slope('brown')).toBeLessThan(-5);
    });

    it('rain is brightest in the middle, with some weight below', () => {
        const sound = rain(RATE * 20);

        expect(db(near(sound, 2000))).toBeGreaterThan(db(near(sound, 15000)));
        expect(db(near(sound, 80))).toBeGreaterThan(db(near(sound, 2000)) - 15);
    });

    it('rain comes to the same loudness as the others', () => {
        expect(db(power(rain(RATE * 8)))).toBeCloseTo(NOISE_LEVEL, 0);
    });

    it('rain does not fall into step again for many minutes', () => {
        const [wash, patter] = partsOf('rain');
        const together = (a: number, b: number): number =>
            b ? together(b, a % b) : a;

        expect(
            (wash.seconds * patter.seconds) /
                together(wash.seconds, patter.seconds),
        ).toBeGreaterThan(600);
    });

    it.each(KINDS)('%s goes round with no jump or dip at the join', (kind) => {
        const length = RATE * 4;
        const sound = noiseChannel(kind, length, RATE, 5);
        const biggest = sound.reduce(
            (most, sample, i) =>
                i ? Math.max(most, Math.abs(sample - sound[i - 1])) : 0,
            0,
        );

        // No bigger a step than it takes anywhere else
        expect(Math.abs(sound[0] - sound[length - 1])).toBeLessThanOrEqual(
            biggest,
        );

        // As loud around the join as elsewhere
        const around = Float32Array.from([
            ...sound.subarray(length - RATE / 4),
            ...sound.subarray(0, RATE / 4),
        ]);
        expect(Math.abs(db(power(around)) - NOISE_LEVEL)).toBeLessThan(1.5);
    });
});
