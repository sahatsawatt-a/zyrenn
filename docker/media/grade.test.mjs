import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
    curve,
    gains,
    isNeutral,
    lutFilter,
    NEUTRAL,
    saturationMatrix,
    tables,
} from './grade.mjs';

const GRADES = {
    exposure: { exposure: 1.2 },
    contrast: { contrast: 1.6 },
    warm: { temperature: 0.6, tint: -0.3 },
    lift: { lift: [0.1, 0, -0.1] },
    gamma: { gamma: [1.8, 1, 0.6] },
    gain: { gain: [1.3, 0.9, 0.7] },
    all: {
        exposure: 0.3,
        contrast: 1.2,
        temperature: 0.2,
        tint: -0.1,
        lift: [0.02, 0.01, 0.03],
        gamma: [1.1, 1.05, 0.95],
        gain: [1, 1.1, 0.9],
    },
};

/** An expression as ffmpeg works it out for a value: lutrgb keeps its whole part. */
// ffmpeg's lutrgb functions, enough to read the expressions back
const HELPERS = {
    clip: (x, least, most) => Math.min(most, Math.max(least, x)),
    pow: Math.pow,
    max: Math.max,
};

/**
 * An expression as a function of `val`, made once: a new sandbox for each of
 * the 256 values of each channel took six seconds and timed the test out.
 */
function evaluator(expression) {
    const run = runInNewContext(`(val) => (${expression})`, HELPERS);

    return (val) => Math.trunc(run(val));
}

describe('a grade', () => {
    it('that changes nothing is neutral', () => {
        expect(isNeutral(null)).toBe(true);
        expect(isNeutral({})).toBe(true);
        expect(isNeutral(NEUTRAL)).toBe(true);
        expect(isNeutral({ gamma: [1, 1, 1], exposure: 0 })).toBe(true);
        expect(isNeutral({ lift: [0, 0, 0.01] })).toBe(false);
        expect(isNeutral({ saturation: 1.1 })).toBe(false);
    });

    it('follows gain * (in + lift * (1 - in)) ^ (1 / gamma)', () => {
        const grade = {
            lift: [0.1, 0, 0],
            gamma: [2, 1, 1],
            gain: [0.8, 1, 1],
        };

        expect(curve(grade, 0, 0.25)).toBeCloseTo(
            0.8 * (0.25 + 0.1 * 0.75) ** 0.5,
            10,
        );
        expect(tables(NEUTRAL)[1][128]).toBeCloseTo(128 / 255, 10);
    });

    it('folds exposure, temperature and tint into the channel gains', () => {
        expect(gains({ exposure: 1 })).toEqual([2, 2, 2]);

        const [red, green, blue] = gains({ temperature: 1 });

        expect(red).toBeGreaterThan(1);
        expect(green).toBe(1);
        expect(blue).toBeLessThan(1);

        const tinted = gains({ tint: 1 });

        expect(tinted[1]).toBeLessThan(1);
        expect(tinted[0]).toBe(tinted[2]);
    });

    it('is drawn by lutrgb with exactly the values of its tables', () => {
        for (const [name, grade] of Object.entries(GRADES)) {
            const filter = lutFilter(grade);
            const [, red, green, blue] = filter.match(
                /^lutrgb=r='(.+)':g='(.+)':b='(.+)'$/,
            );
            const table = tables(grade);

            [red, green, blue].forEach((expression, channel) => {
                const evaluate = evaluator(expression);

                for (let val = 0; val < 256; val++) {
                    expect(
                        evaluate(val),
                        `${name}, channel ${channel}, value ${val}`,
                    ).toBe(Math.round(table[channel][val] * 255));
                }
            });
        }
    });

    it('saturates by luma, as eq does', () => {
        expect(saturationMatrix(1)).toEqual([
            1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0,
        ]);
        // None: every row is the luma weights, so red, green and blue come out equal
        const grey = saturationMatrix(0);

        expect(grey.slice(0, 3)).toEqual(grey.slice(5, 8));
        expect(grey[0] + grey[1] + grey[2]).toBeCloseTo(1, 10);
    });
});
