import { describe, expect, it } from 'vitest';
import { SLEEPS, averageDraw, lasting, sleepyLife } from './sleepy';

describe('a battery for a circuit that sleeps between readings', () => {
    it('averages the draw over a wake and a sleep', () => {
        // 120 mA for 5 s of every 300 s, 10 µA the rest
        const average = averageDraw(0.12, SLEEPS);

        expect(average).toBeCloseTo(0.12 * (5 / 300) + 10e-6 * (295 / 300), 9);
        expect(average * 1000).toBeCloseTo(2.01, 2);
    });

    it('lasts as long as its charge does at that average', () => {
        // 2500 mAh at 120 mA always on: 20.8 h
        const always = 2.5 / 0.12;

        expect(sleepyLife(always, 0.12, SLEEPS)).toBeCloseTo(
            2.5 / averageDraw(0.12, SLEEPS),
            6,
        );
        // About 52 days instead of under a day
        expect(sleepyLife(always, 0.12, SLEEPS) / 24).toBeCloseTo(51.9, 0);
    });

    it('is always on when it never sleeps', () => {
        expect(
            sleepyLife(10, 0.05, { awake: 60, every: 1, asleep: 10 }),
        ).toBeCloseTo(10, 6);
        expect(
            sleepyLife(10, 0.05, { awake: 120, every: 1, asleep: 10 }),
        ).toBeCloseTo(10, 6);
    });

    it('says hours, days, months and years as a person would', () => {
        expect(lasting(9.25)).toBe('9.3 h');
        expect(lasting(30)).toBe('30 h');
        expect(lasting(24 * 52)).toBe('52 days');
        expect(lasting(24 * 200)).toBe('7 months');
        expect(lasting(24 * 900)).toBe('2.5 years');
        expect(lasting(Infinity)).toBe('as long as the battery keeps');
    });
});
