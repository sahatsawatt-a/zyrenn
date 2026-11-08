import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { MATH_GROUPS, putIn } from './mathPalette';

describe('putIn', () => {
    it('puts a template where the cursor is, the cursor in its first box', () => {
        expect(putIn('x = ', 4, 4, '\\frac{}{}')).toEqual({
            text: 'x = \\frac{}{}',
            cursor: 10,
        });
    });

    it('puts what is selected in the first box, the cursor in the next', () => {
        expect(putIn('a + b', 0, 5, '\\frac{}{}')).toEqual({
            text: '\\frac{a + b}{}',
            cursor: 13,
        });
        // A box of one: the cursor just after it
        expect(putIn('x', 0, 1, '\\sqrt{}')).toEqual({
            text: '\\sqrt{x}',
            cursor: 8,
        });
    });

    it('puts a symbol in over what is selected, the cursor after it', () => {
        expect(putIn('2 x 3', 2, 3, '\\times')).toEqual({
            text: '2 \\times 3',
            cursor: 8,
        });
    });

    it('keeps a symbol apart from a letter after it', () => {
        expect(putIn('2r', 1, 1, '\\pi')).toEqual({
            text: '2\\pi r',
            cursor: 5,
        });
        expect(putIn('2(r)', 1, 1, '\\pi').text).toBe('2\\pi(r)');
    });
});

describe('the palette', () => {
    it('draws every piece as KaTeX reads it', () => {
        for (const group of MATH_GROUPS) {
            for (const piece of group.pieces) {
                expect(() =>
                    katex.renderToString(piece.shown, { throwOnError: true }),
                ).not.toThrow();
            }
        }
    });
});
