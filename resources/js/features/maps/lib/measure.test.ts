import { describe, expect, it } from 'vitest';
import { distance, legs, lengthOf, said } from './measure';
import type { LngLat } from './measure';

describe('measuring on a map', () => {
    it('finds the distance over the earth between two points', () => {
        // A degree of latitude is about 111.2 km anywhere
        expect(distance([100, 13], [100, 14]) / 1000).toBeCloseTo(111.2, 0);
        // Bangkok to Chiang Mai, as the crow flies: about 584 km
        const bangkok: LngLat = [100.5018, 13.7563];
        const chiangMai: LngLat = [98.9853, 18.7883];
        expect(distance(bangkok, chiangMai) / 1000).toBeCloseTo(584, -1);
        expect(distance(bangkok, bangkok)).toBe(0);
    });

    it('adds the legs up, in order', () => {
        const points: LngLat[] = [
            [0, 0],
            [0, 1],
            [1, 1],
        ];

        expect(legs(points)).toHaveLength(2);
        expect(lengthOf(points)).toBeCloseTo(
            distance([0, 0], [0, 1]) + distance([0, 1], [1, 1]),
            6,
        );
        expect(lengthOf([[5, 5]])).toBe(0);
        expect(lengthOf([])).toBe(0);
    });

    it('says a length as it is read', () => {
        expect(said(0)).toBe('0 m');
        expect(said(849.6)).toBe('850 m');
        expect(said(3421)).toBe('3.42 km');
        expect(said(42_460)).toBe('42.5 km');
        expect(said(1_234_400)).toBe('1,234 km');
    });

    it('says it in feet and miles too', () => {
        expect(said(152.4, 'mi')).toBe('500 ft');
        expect(said(160.9, 'mi')).toBe('528 ft');
        expect(said(160.94, 'mi')).toBe('0.10 mi');
        expect(said(3428, 'mi')).toBe('2.13 mi');
        // A marathon
        expect(said(42_195, 'mi')).toBe('26.2 mi');
        expect(said(1_609_344, 'mi')).toBe('1,000 mi');
    });
});
