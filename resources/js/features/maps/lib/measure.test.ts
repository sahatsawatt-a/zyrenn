import { describe, expect, it } from 'vitest';
import {
    areaOf,
    distance,
    legs,
    lengthOf,
    perimeterOf,
    said,
    saidArea,
} from './measure';
import type { LngLat } from './measure';

describe('an area on a map', () => {
    it('finds the area inside the points, closed back to the first', () => {
        // A degree square on the equator: R² × 1° in radians × sin 1°
        const R = 6_371_008.8;
        const square: LngLat[] = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
        ];
        const exact = R * R * (Math.PI / 180) * Math.sin(Math.PI / 180);

        expect(areaOf(square) / exact).toBeCloseTo(1, 3);
        // About 12,364 km², whichever way round it is clicked
        expect(areaOf([...square].reverse()) / 1e6).toBeCloseTo(12364, -1);
    });

    it('measures a small plot near Bangkok to within a percent', () => {
        // 100 m each way: a degree of latitude is 111.2 km, of longitude
        // that times cos(13.75°)
        const dLat = 100 / 111_195;
        const dLng = dLat / Math.cos((13.75 * Math.PI) / 180);
        const plot: LngLat[] = [
            [100.5, 13.75],
            [100.5 + dLng, 13.75],
            [100.5 + dLng, 13.75 + dLat],
            [100.5, 13.75 + dLat],
        ];

        expect(areaOf(plot) / 10_000).toBeCloseTo(1, 2);
        expect(perimeterOf(plot)).toBeCloseTo(400, 0);
    });

    it('has none under three points', () => {
        expect(areaOf([])).toBe(0);
        expect(
            areaOf([
                [0, 0],
                [1, 1],
            ]),
        ).toBe(0);
        expect(
            perimeterOf([
                [0, 0],
                [1, 1],
            ]),
        ).toBe(0);
    });

    it('says an area in the words for its size', () => {
        expect(saidArea(850)).toBe('850 m²');
        expect(saidArea(23_500)).toBe('2.35 ha');
        expect(saidArea(3_420_000)).toBe('3.42 km²');
        expect(saidArea(1000, 'mi')).toBe('10,764 ft²');
        expect(saidArea(4046.8564224 * 12.5, 'mi')).toBe('12.5 acres');
        expect(saidArea(1609.344 ** 2 * 2.5, 'mi')).toBe('2.50 mi²');
    });
});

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
