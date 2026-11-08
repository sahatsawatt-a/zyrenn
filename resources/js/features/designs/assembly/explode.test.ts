import { describe, expect, it } from 'vitest';
import { explodeOffsets, scaled, stackLevels } from './explode';
import type { Box } from './steps';

const box = (min: Box['min'], max: Box['max']): Box => ({ min, max });

describe('pulled apart', () => {
    const items = [
        { key: 'base', box: box([-50, -50, 0], [50, 50, 5]) },
        { key: 'board', box: box([-20, -20, 5], [20, 20, 7]) },
        { key: 'chip', box: box([-5, -5, 7], [5, 5, 9]) },
        { key: 'wheel', box: box([-10, 50, 0], [10, 60, 20]) },
    ];

    it('counts how many things each sits on', () => {
        const levels = stackLevels(items, 0.5);

        expect(Object.fromEntries(levels)).toEqual({
            base: 0,
            board: 1,
            chip: 2,
            wheel: 0,
        });
    });

    it('moves a part on another up more than that one, and one at the side out to its side', () => {
        const offsets = explodeOffsets(items);
        const [base, board, chip, wheel] = [
            'base',
            'board',
            'chip',
            'wheel',
        ].map((key) => offsets.get(key)!);

        expect(board[2]).toBeGreaterThan(base[2]);
        expect(chip[2]).toBeGreaterThan(board[2]);
        // Stacked in the middle: straight up
        expect(Math.abs(chip[0])).toBeLessThan(1e-9);
        expect(wheel[1]).toBeGreaterThan(20);
        expect(Math.abs(wheel[0])).toBeLessThan(1e-9);
    });

    it('goes smoothly from together to apart', () => {
        const offset = explodeOffsets(items).get('chip')!;

        expect(scaled(offset, 0)).toEqual([0, 0, 0]);
        expect(scaled(offset, 0.5)[2]).toBeCloseTo(offset[2] / 2);
        expect(scaled(offset, 1)).toEqual(offset);
    });
});
