import { describe, expect, it } from 'vitest';
import { NUMBER_CELL, frozenStyle, frozenThatFit } from './freeze';

describe('frozen columns', () => {
    const widths = [200, 120, 180];

    it('pins each frozen column where the ones before it end', () => {
        expect(frozenStyle(widths, 0, 2)?.left).toBe(`${NUMBER_CELL}px`);
        expect(frozenStyle(widths, 1, 2)?.left).toBe(`${NUMBER_CELL + 200}px`);
        expect(frozenStyle(widths, 1, 2)?.position).toBe('sticky');
    });

    it('lets the rest scroll', () => {
        expect(frozenStyle(widths, 2, 2)).toBeUndefined();
        expect(frozenStyle(widths, 0, 0)).toBeUndefined();
    });
});

describe('frozen columns on a narrow screen', () => {
    const widths = [180, 180, 180];

    it('keeps as many as asked when there is room', () => {
        expect(frozenThatFit(widths, 2, 1400)).toBe(2);
    });

    it('lets go of those past most of the width, so the rest still show', () => {
        // 56 + 180 = 236 fits in 60% of 700 (420); 416 still does; 596 doesn't
        expect(frozenThatFit(widths, 3, 700)).toBe(2);
        // On a phone, 390 wide: 236 is over 234, so none stay frozen
        expect(frozenThatFit(widths, 2, 390)).toBe(0);
    });

    it('keeps what was asked before the width is known', () => {
        expect(frozenThatFit(widths, 2, 0)).toBe(2);
    });
});
