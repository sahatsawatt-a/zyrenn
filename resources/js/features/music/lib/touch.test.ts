import { describe, expect, it } from 'vitest';
import { GRAND_TOUCH, PLAYED_TOUCH, cutoffFor, gainFor } from './touch';

describe('touch', () => {
    it('darkens a note the softer it is played, and leaves a firm one', () => {
        for (const touch of [GRAND_TOUCH, PLAYED_TOUCH]) {
            const cuts = [0.1, 0.3, 0.5, 0.7].map((v) =>
                cutoffFor(touch, v, 60)!,
            );

            expect(cuts).toEqual([...cuts].sort((a, b) => a - b));
            expect(cutoffFor(touch, 0.9, 60)).toBeNull();
            expect(cutoffFor(touch, 1, 60)).toBeNull();
        }
    });

    it('lands on the cutoffs fitted to the real grand', () => {
        expect(cutoffFor(GRAND_TOUCH, 0.24, 60)).toBeCloseTo(950);
        expect(cutoffFor(GRAND_TOUCH, 0.38, 60)).toBeCloseTo(1700);
        expect(cutoffFor(GRAND_TOUCH, 0.6, 60)).toBeCloseTo(3400);
    });

    it('moves between them by ratio, never below the lowest', () => {
        const between = cutoffFor(GRAND_TOUCH, 0.31, 60)!;

        expect(between).toBeCloseTo(Math.sqrt(950 * 1700), 0);
        expect(cutoffFor(GRAND_TOUCH, 0, 60)).toBe(600);
    });

    it('keeps a high note, as the real grand does when soft', () => {
        // Fitted on the real layers: about 2 x C7, 4 x C8
        expect(cutoffFor(GRAND_TOUCH, 0.24, 96)).toBeCloseTo(2093 * 2, -1);
        expect(cutoffFor(GRAND_TOUCH, 0.24, 108)).toBeCloseTo(4186 * 4, -2);
        // Nor does a very soft C6 lose its own pitch
        expect(cutoffFor(GRAND_TOUCH, 0.1, 84)).toBeCloseTo(1046.5, 0);
        // And never loses the note on the others
        expect(cutoffFor(PLAYED_TOUCH, 0.1, 96)).toBeCloseTo(2093 * 2, -1);
    });

    it('gives the grand the gains its softer layers measure', () => {
        const db = (v: number) =>
            20 *
            Math.log10(gainFor(GRAND_TOUCH, v) / gainFor(GRAND_TOUCH, 0.85));

        // Measured from the hard layer: -5, -8.5 and -14.5 dB
        expect(Math.abs(db(0.6) + 5)).toBeLessThan(1.5);
        expect(Math.abs(db(0.38) + 8.5)).toBeLessThan(1.5);
        expect(Math.abs(db(0.24) + 14.5)).toBeLessThan(1.5);
    });
});
