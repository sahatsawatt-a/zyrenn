import { describe, expect, it } from 'vitest';
import { aligned, spaced } from './alignment';
import type { Item } from './items';

const box = (id: string, x: number, y: number, more: Partial<Item> = {}) =>
    ({
        id,
        kind: 'rect',
        x,
        y,
        width: 100,
        height: 50,
        rotation: 0,
        locked: false,
        ...more,
    }) as Item;

const moved = (moves: Map<string, { dx: number; dy: number }>, id: string) =>
    moves.get(id) ?? { dx: 0, dy: 0 };

describe('aligned', () => {
    const items = [box('a', 0, 0), box('b', 300, 80), box('c', 150, 200)];

    it('brings left edges to the leftmost', () => {
        const moves = aligned(items, 'left');

        expect(moves.has('a')).toBe(false);
        expect(moved(moves, 'b')).toEqual({ dx: -300, dy: 0 });
        expect(moved(moves, 'c')).toEqual({ dx: -150, dy: 0 });
    });

    it('brings right edges to the rightmost', () => {
        const moves = aligned(items, 'right');

        expect(moved(moves, 'a')).toEqual({ dx: 300, dy: 0 });
        expect(moves.has('b')).toBe(false);
    });

    it('brings middles to the middle of them all', () => {
        const moves = aligned(items, 'middle-down');

        // All of them span 0 to 250: the middle is 125, each 50 high
        expect(moved(moves, 'a').dy).toBe(100);
        expect(moved(moves, 'b').dy).toBe(20);
        expect(moved(moves, 'c').dy).toBe(-100);
    });

    it('moves a group as one', () => {
        const moves = aligned(
            [
                box('a', 0, 0),
                box('g1', 300, 0, { group: 'g' }),
                box('g2', 500, 0, { group: 'g' }),
            ],
            'left',
        );

        expect(moved(moves, 'g1').dx).toBe(-300);
        expect(moved(moves, 'g2').dx).toBe(-300);
    });

    it('leaves out what is locked, and does nothing with one thing', () => {
        const locked = box('l', -500, 0, { locked: true });

        expect(moved(aligned([locked, ...items], 'left'), 'b').dx).toBe(-300);
        expect(aligned([items[0], locked], 'left').size).toBe(0);
    });
});

describe('spaced', () => {
    it('makes the gaps the same, the ends staying', () => {
        const moves = spaced(
            [box('a', 0, 0), box('c', 700, 0), box('b', 100, 0)],
            'across',
        );

        // 800 across, 300 taken: gaps of 250, so b goes to 350
        expect(moves.has('a')).toBe(false);
        expect(moves.has('c')).toBe(false);
        expect(moved(moves, 'b')).toEqual({ dx: 250, dy: 0 });
    });

    it('takes different sizes into account, going down', () => {
        const moves = spaced(
            [
                box('a', 0, 0),
                box('b', 0, 60, { height: 100 }),
                box('c', 0, 300),
            ],
            'down',
        );

        // 350 down, 200 taken: gaps of 75, so b starts at 125
        expect(moved(moves, 'b')).toEqual({ dx: 0, dy: 65 });
    });

    it('needs three', () => {
        expect(spaced([box('a', 0, 0), box('b', 500, 0)], 'across').size).toBe(
            0,
        );
    });
});
