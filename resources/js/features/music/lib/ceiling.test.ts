import { describe, expect, it } from 'vitest';
import { CEILING_REACH, ceiling, ceilingCurve } from './ceiling';

describe('the ceiling on a song’s sound', () => {
    it('leaves what is under it alone, on either side', () => {
        for (const sample of [0, 0.1, -0.5, 0.9, -0.9]) {
            expect(ceiling(sample)).toBe(sample);
        }
    });

    it('never lets it pass 1, however loud, and keeps its order', () => {
        const loud = [0.95, 1, 1.1, 1.5, 4].map(ceiling);

        expect(Math.max(...loud)).toBeLessThanOrEqual(1);
        expect([...loud].sort((a, b) => a - b)).toEqual(loud);
        expect(ceiling(-4)).toBeGreaterThanOrEqual(-1);
    });

    it('is the same on a curve fed half the signal', () => {
        expect(ceilingCurve(0.3)).toBeCloseTo(0.3 * CEILING_REACH);
        expect(ceilingCurve(0.6)).toBe(ceiling(1.2));
    });
});
