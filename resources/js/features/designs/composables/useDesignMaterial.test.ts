import { describe, expect, it } from 'vitest';
import { WALLS, printWeight } from './useDesignMaterial';

// A 20 mm cube: 8 cm³, 24 cm² outside
const cube = { cm3: 8, cm2: 24 };

describe('a print’s weight', () => {
    it('is the whole volume when solid', () => {
        expect(printWeight(cube.cm3, cube.cm2, 1.24, 100)).toBeCloseTo(9.92, 5);
    });

    it('keeps the outside solid at low infill', () => {
        // 24 cm² × 0.08 cm = 1.92 cm³ of walls, 6.08 cm³ at 20%
        expect(printWeight(cube.cm3, cube.cm2, 1.24, 20)).toBeCloseTo(
            1.24 * (1.92 + 6.08 * 0.2),
            5,
        );
        // Heavier than scaling the whole volume, as a slicer's would be
        expect(printWeight(cube.cm3, cube.cm2, 1.24, 20)).toBeGreaterThan(
            8 * 1.24 * 0.2,
        );
    });

    it('counts thicker walls as more solid', () => {
        expect(printWeight(8, 24, 1.24, 20, 1.6)).toBeGreaterThan(
            printWeight(8, 24, 1.24, 20, WALLS),
        );
    });

    it('never makes the walls more than the whole of a thin part', () => {
        // A 1 mm sheet, 10 × 10 cm: 10 cm³, 200 cm² outside
        expect(printWeight(10, 200, 1.24, 20)).toBeCloseTo(10 * 1.24, 5);
    });

    it('reads as before with no outside known', () => {
        expect(printWeight(8, 0, 1.24, 50)).toBeCloseTo(8 * 1.24 * 0.5, 5);
    });
});
