import { describe, expect, it } from 'vitest';
import {
    DEFAULT_COMP,
    DEFAULT_EQ,
    DEFAULT_LIMIT,
    MasterChain,
    masteringOn,
} from './masterChain';
import { measureLoudness } from './loudness';

const RATE = 48000;

const tone = (seconds: number, frequency: number, size: number) => {
    const samples = new Float32Array(Math.round(seconds * RATE));

    for (let i = 0; i < samples.length; i++) {
        samples[i] = size * Math.sin((2 * Math.PI * frequency * i) / RATE);
    }

    return samples;
};

const through = (settings: object, sound: Float32Array) => {
    const left = sound.slice();
    const right = sound.slice();
    new MasterChain(RATE, settings).processWhole(left, right);

    return left;
};

const rmsDb = (samples: Float32Array, from = 0) => {
    const part = samples.subarray(from);

    return (
        10 * Math.log10(part.reduce((sum, x) => sum + x * x, 0) / part.length)
    );
};

describe('with nothing switched on', () => {
    it('isn’t in the path, and passes the sound as it is if asked', () => {
        expect(masteringOn(undefined)).toBe(false);
        expect(
            masteringOn({
                eq: DEFAULT_EQ,
                comp: DEFAULT_COMP,
                limit: DEFAULT_LIMIT,
            }),
        ).toBe(false);

        const sound = tone(0.5, 440, 0.5);
        const out = through(
            { eq: DEFAULT_EQ, comp: DEFAULT_COMP, limit: DEFAULT_LIMIT },
            sound,
        );

        expect(out).toEqual(sound);
    });
});

describe('the EQ', () => {
    const eq = (changes: object) => ({
        eq: { ...DEFAULT_EQ, on: true, ...changes },
    });

    it('with every band flat leaves the sound as it is', () => {
        const sound = tone(0.5, 440, 0.5);
        const out = through(eq({}), sound);

        out.forEach((sample, at) => expect(sample).toBeCloseTo(sound[at], 5));
    });

    it('raises what its band covers by what it says, and leaves the rest', () => {
        const low = tone(1, 50, 0.1);
        const high = tone(1, 5000, 0.1);
        const settings = eq({ low: 6, lowFreq: 200 });
        const skip = RATE / 2;

        expect(
            rmsDb(through(settings, low), skip) - rmsDb(low, skip),
        ).toBeCloseTo(6, 0);
        expect(
            Math.abs(rmsDb(through(settings, high), skip) - rmsDb(high, skip)),
        ).toBeLessThan(0.2);
    });

    it('cuts the highs, and the middle at its own frequency', () => {
        const high = tone(1, 15000, 0.1);
        const middle = tone(1, 1000, 0.1);
        const skip = RATE / 2;

        expect(
            rmsDb(through(eq({ high: -6, highFreq: 4000 }), high), skip) -
                rmsDb(high, skip),
        ).toBeCloseTo(-6, 0);
        expect(
            rmsDb(through(eq({ mid: 6, midFreq: 1000 }), middle), skip) -
                rmsDb(middle, skip),
        ).toBeCloseTo(6, 0);
    });
});

describe('the compressor', () => {
    const comp = (changes: object) => ({
        comp: {
            ...DEFAULT_COMP,
            on: true,
            knee: 0,
            attack: 1,
            release: 50,
            ...changes,
        },
    });
    const skip = RATE;

    it('brings down what is over the threshold, by the ratio', () => {
        // Peaks at -6 dB, 12 over a threshold of -18: at 4 to 1, 9 dB off its peak
        const sound = tone(2, 200, 10 ** (-6 / 20));
        const down =
            rmsDb(sound, skip) -
            rmsDb(through(comp({ threshold: -18, ratio: 4 }), sound), skip);

        expect(down).toBeGreaterThan(7);
        expect(down).toBeLessThan(10);
    });

    it('leaves what is under the threshold alone', () => {
        const sound = tone(1, 200, 10 ** (-30 / 20));

        expect(
            Math.abs(
                rmsDb(through(comp({ threshold: -18, ratio: 4 }), sound)) -
                    rmsDb(sound),
            ),
        ).toBeLessThan(0.01);
    });

    it('adds only the make-up asked for, none of its own', () => {
        const sound = tone(1, 200, 10 ** (-30 / 20));

        expect(
            rmsDb(through(comp({ threshold: -18, makeup: 3 }), sound)) -
                rmsDb(sound),
        ).toBeCloseTo(3, 1);
    });

    it('comes down at the speed asked for', () => {
        const quickly = through(
            comp({ threshold: -30, ratio: 10, attack: 1 }),
            tone(0.5, 200, 0.5),
        );
        const slowly = through(
            comp({ threshold: -30, ratio: 10, attack: 100 }),
            tone(0.5, 200, 0.5),
        );
        const early = Math.round(RATE * 0.02);

        expect(rmsDb(slowly.subarray(0, early))).toBeGreaterThan(
            rmsDb(quickly.subarray(0, early)) + 3,
        );
    });

    it('says how much it takes off', () => {
        const chain = new MasterChain(RATE, comp({ threshold: -18, ratio: 4 }));
        const left = tone(1, 200, 0.5);
        chain.process(left, left.slice(), left.length);

        expect(chain.reduction().comp).toBeGreaterThan(5);
        expect(chain.reduction().limit).toBe(0);
    });
});

describe('the compressor listening to something else', () => {
    const keyed = {
        comp: {
            ...DEFAULT_COMP,
            on: true,
            threshold: -30,
            ratio: 20,
            knee: 0,
            attack: 1,
            release: 20,
        },
    };

    const run = (key: Float32Array | null) => {
        const left = tone(1, 200, 0.5);
        const right = left.slice();
        new MasterChain(RATE, keyed).processWhole(left, right, key, key);

        return left;
    };

    it('comes down only while what it listens to is loud', () => {
        const key = new Float32Array(RATE);
        key.fill(0.5, 0, RATE / 2);
        const out = run(key);
        const during = rmsDb(out.subarray(RATE / 4, RATE / 2));
        const after = rmsDb(out.subarray((RATE * 3) / 4));

        expect(after - during).toBeGreaterThan(10);
    });

    it('leaves the sound alone, however loud, while the key is quiet', () => {
        const sound = tone(1, 200, 0.5);
        const out = run(new Float32Array(RATE));

        expect(Math.abs(rmsDb(out) - rmsDb(sound))).toBeLessThan(0.01);
    });

    it('takes a key shorter than the sound, silence after it', () => {
        expect(run(new Float32Array(100)).length).toBe(RATE);
    });
});

describe('the limiter', () => {
    const limit = (changes: object) => ({
        limit: { ...DEFAULT_LIMIT, on: true, ...changes },
    });

    it('never lets a sample past the ceiling, however hard it is pushed', () => {
        for (const gain of [0, 6, 24]) {
            const out = through(
                limit({ gain, ceiling: -1 }),
                tone(1, 440, 0.9),
            );
            const ceiling = 10 ** (-1 / 20);

            expect(Math.max(...out.map(Math.abs))).toBeLessThanOrEqual(
                ceiling + 1e-5,
            );
        }
    });

    it('stops a sudden peak it sees coming, whole', () => {
        const sound = new Float32Array(RATE).fill(0.01);
        sound[RATE / 2] = 1;
        const out = through(limit({ ceiling: -6 }), sound);

        expect(Math.max(...out.map(Math.abs))).toBeLessThanOrEqual(
            10 ** (-6 / 20) + 1e-5,
        );
    });

    it('lifts the loudness with its gain, keeping true peak near the ceiling', () => {
        const sound = tone(10, 1000, 0.1);
        const out = through(limit({ gain: 12, ceiling: -1 }), sound);
        const before = measureLoudness(sound, sound, RATE);
        const after = measureLoudness(out, out, RATE);

        expect(after.integrated).toBeGreaterThan(before.integrated + 11);
        expect(after.truePeak).toBeLessThan(-0.5);
    });

    it('leaves what is under the ceiling alone, in time with the rest', () => {
        const sound = tone(0.5, 440, 0.2);
        const out = through(limit({ ceiling: -1 }), sound);

        out.forEach((sample, at) => expect(sample).toBeCloseTo(sound[at], 5));
    });

    it('sounds the same block by block as all at once', () => {
        const settings = {
            ...limit({ gain: 12 }),
            eq: { ...DEFAULT_EQ, on: true, low: 3 },
            comp: { ...DEFAULT_COMP, on: true },
        };
        const sound = tone(1, 300, 0.5);
        const whole = sound.slice();
        new MasterChain(RATE, settings).process(
            whole,
            whole.slice(),
            whole.length,
        );

        const chain = new MasterChain(RATE, settings);
        const pieces = sound.slice();
        const right = sound.slice();

        for (let at = 0; at < pieces.length; at += 128) {
            const end = Math.min(pieces.length, at + 128);
            chain.process(
                pieces.subarray(at, end),
                right.subarray(at, end),
                end - at,
            );
        }

        pieces.forEach((sample, at) =>
            expect(sample).toBeCloseTo(whole[at], 3),
        );
    });
});
