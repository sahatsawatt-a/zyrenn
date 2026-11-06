import { describe, expect, it } from 'vitest';
import { gridStep, onGrid, toGrid } from './useSnapGrid';

describe('snapping to a grid', () => {
    it('moves a side to the nearest line of the grid', () => {
        expect(toGrid(47, 20)).toBe(-7);
        expect(toGrid(51, 20)).toBe(9);
        expect(toGrid(-13, 10)).toBe(3);
        expect(toGrid(40, 20)).toBe(0);
    });

    it('leaves it where it is with no grid', () => {
        expect(toGrid(47, 0)).toBe(0);
    });
});

describe('an arrow on a grid', () => {
    it('goes to the next line of it, the way it is pressed', () => {
        expect(gridStep(40, 1, 20)).toBe(20);
        expect(gridStep(40, -1, 20)).toBe(-20);
    });

    it('from between lines, to the nearer one past it', () => {
        expect(gridStep(47, 1, 20)).toBe(13);
        expect(gridStep(47, -1, 20)).toBe(-7);
    });

    it('a big step, five lines on', () => {
        expect(gridStep(40, 1, 20, 5)).toBe(100);
        // From 47 on a 10 grid, five lines back: 40, 30, 20, 10, 0
        expect(gridStep(47, -1, 10, 5)).toBe(-47);
    });
});

describe('a box resized on a grid', () => {
    it('lands with its edges on the nearest lines', () => {
        expect(onGrid({ x: 103, y: 47, width: 131, height: 66 }, 20)).toEqual({
            x: 100,
            y: 40,
            width: 140,
            height: 80,
        });
    });

    it('is never smaller than a step', () => {
        expect(onGrid({ x: 100, y: 100, width: 4, height: 3 }, 20)).toEqual({
            x: 100,
            y: 100,
            width: 20,
            height: 20,
        });
    });

    it('is as it was with no grid', () => {
        const box = { x: 103, y: 47, width: 131, height: 66 };

        expect(onGrid(box, 0)).toEqual(box);
    });
});
