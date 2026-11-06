import { describe, expect, it } from 'vitest';
import { packed } from './pack';

const sheet = { x: 0, y: 0, width: 100, height: 70 };
const overlap = (
    a: { x: number; y: number; width: number; height: number },
    b: typeof a,
) =>
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height;

describe('parts arranged on the sheet', () => {
    it('puts the tallest first, in rows, a gap apart and in from the edges', () => {
        const pieces = [
            { id: 'small', x: 500, y: 500, width: 20, height: 10 },
            { id: 'tall', x: 300, y: 0, width: 30, height: 40 },
            { id: 'wide', x: 0, y: 300, width: 50, height: 20 },
            { id: 'next', x: 0, y: 0, width: 40, height: 15 },
        ];
        const { at, over } = packed(pieces, sheet, 2);

        expect(over).toEqual([]);
        expect(at.get('tall')).toEqual({ x: 2, y: 2 });
        expect(at.get('wide')).toEqual({ x: 34, y: 2 });
        // The row is full: the next goes under the tallest
        expect(at.get('next')).toEqual({ x: 2, y: 44 });
        expect(at.get('small')).toEqual({ x: 44, y: 44 });

        const placed = pieces.map((piece) => ({
            ...piece,
            ...at.get(piece.id)!,
        }));
        for (const a of placed) {
            expect(
                a.x >= 2 &&
                    a.y >= 2 &&
                    a.x + a.width <= 98 &&
                    a.y + a.height <= 68,
            ).toBe(true);
            for (const b of placed) {
                expect(a === b || !overlap(a, b)).toBe(true);
            }
        }
    });

    it('leaves where it was, and names, a part too wide or with no room left', () => {
        const { at, over } = packed(
            [
                { id: 'huge', x: 0, y: 0, width: 120, height: 10 },
                { id: 'a', x: 0, y: 0, width: 90, height: 30 },
                { id: 'b', x: 0, y: 0, width: 90, height: 30 },
            ],
            { x: 10, y: 20, width: 100, height: 60 },
            2,
        );

        // Tallest first: b finds no room below a; huge is wider than the sheet
        expect(over).toEqual(['b', 'huge']);
        // On a sheet that starts at (10, 20)
        expect(at.get('a')).toEqual({ x: 12, y: 22 });
    });
});
