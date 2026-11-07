import { describe, expect, it } from 'vitest';
import { MOST_TAPS, TAP_GAP, tapped, tempoOf } from './tapTempo';

const tapAt = (...at: number[]) =>
    at.reduce<number[]>((times, now) => tapped(times, now), []);

describe('tapping a tempo', () => {
    it('works out the tempo the taps make, from the second', () => {
        expect(tempoOf(tapAt(0))).toBeNull();
        expect(tempoOf(tapAt(0, 500))).toBe(120);
        expect(tempoOf(tapAt(0, 500, 1000, 1500))).toBe(120);
        // A little uneven, as hands are: the average
        expect(tempoOf(tapAt(0, 480, 1010, 1500))).toBe(120);
        expect(tempoOf(tapAt(0, 600, 1200))).toBe(100);
    });

    it('starts again after a pause, and keeps only the latest taps', () => {
        const before = tapAt(0, 1000, 2000);
        expect(tempoOf(before)).toBe(60);
        // Longer than the gap: a new count
        const again = tapped(before, 2000 + TAP_GAP + 1);
        expect(again).toHaveLength(1);
        expect(tempoOf(tapped(again, 2000 + TAP_GAP + 401))).toBe(150);

        const many = tapAt(...Array.from({ length: 20 }, (_, n) => n * 500));
        expect(many).toHaveLength(MOST_TAPS);
    });

    it('stays within the tempos a song can have', () => {
        expect(tempoOf(tapAt(0, 100))).toBe(300);
        expect(tempoOf(tapAt(0, 1990))).toBe(30);
    });
});
