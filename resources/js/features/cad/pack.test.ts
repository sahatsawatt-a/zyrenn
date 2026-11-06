import { describe, expect, it } from 'vitest';
import { makeItem } from '@/features/boards/model/items';
import { arranged, packed } from './pack';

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

    it('takes a turned part by where it really sits, and only the parts chosen when some are', () => {
        // A 40 × 10 box turned a quarter round stands 10 wide and 40 tall
        const turned = Object.assign(makeItem('rect', 200, 200), {
            id: 'turned',
            width: 40,
            height: 10,
            rotation: 90,
        });
        const flat = Object.assign(makeItem('rect', 300, 300), {
            id: 'flat',
            width: 20,
            height: 20,
        });
        const { moves } = arranged(
            [turned, flat],
            { x: 0, y: 0, width: 100, height: 100 },
            undefined,
            2,
        );
        const at = moves.get('turned')!;
        // Its corner moved so the box it shows sits at (2, 2): turned about
        // its corner, the box starts 10 to the corner's left
        expect([Math.round(at.x), Math.round(at.y)]).toEqual([12, 2]);
        expect(moves.get('flat')).toEqual({ x: 14, y: 2 });

        // Chosen: only that one moves
        const only = arranged(
            [turned, flat],
            { x: 0, y: 0, width: 100, height: 100 },
            undefined,
            2,
            ['flat'],
        );
        expect([...only.moves.keys()]).toEqual(['flat']);
        expect(only.moves.get('flat')).toEqual({ x: 2, y: 2 });
    });
});
