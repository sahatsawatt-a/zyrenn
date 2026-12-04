import { describe, expect, it } from 'vitest';
import { byCar, latestFor, trainHours } from './estimates';

const at = (hours: number, minutes = 0) => hours * 60 + minutes;
// 17 km in 34 minutes is streets; 50 in 60 is motorway
const streets = (minutes: number) => ({ minutes, km: minutes / 2 });
const motorway = (minutes: number) => ({ minutes, km: (minutes * 50) / 60 });

describe('byCar', () => {
    it('takes the router’s time and the car to get, in an ordinary hour', () => {
        expect(byCar(streets(34), at(11), 'wednesday')).toBe(39);
        expect(byCar(streets(34), at(22), 'wednesday')).toBe(39);
        // No rush at the weekend
        expect(byCar(streets(34), at(8), 'saturday')).toBe(39);
    });

    it('takes longer in the rush of a working day', () => {
        expect(byCar(streets(34), at(17, 15), 'wednesday')).toBeCloseTo(
            5 + 34 * 1.4,
        );
        expect(byCar(streets(34), at(8), null)).toBeCloseTo(5 + 34 * 1.4);
    });

    it('is slowed only for the part driven in it', () => {
        // Off at 6:30: 25 minutes before seven, the other 37 in the rush
        expect(byCar(streets(62), at(6, 30), 'thursday')).toBeCloseTo(
            5 + 25 + 37 * 1.4,
        );
        // Off at 9:15: ten minutes of it, then as ever
        expect(byCar(streets(30), at(9, 15), 'thursday')).toBeCloseTo(
            5 + 10 + (30 - 10 / 1.4),
        );
        // Through both, however long
        expect(byCar(streets(0), at(8), 'monday')).toBe(5);
    });
});

describe('byCar on a motorway', () => {
    it('is little longer in the rush: the router is slow on one already', () => {
        expect(byCar(motorway(60), at(17), 'monday')).toBeCloseTo(5 + 60 * 1.1);
        // Between the two, between the two
        const between = byCar({ minutes: 60, km: 40 }, at(17), 'monday');
        expect(between).toBeCloseTo(5 + 60 * 1.25);
    });
});

describe('latestFor', () => {
    it('counts the rush one would drive through to be there', () => {
        const leaves = latestFor(at(18), (now) =>
            byCar(streets(34), now, 'wednesday'),
        );
        const there = leaves + byCar(streets(34), leaves, 'wednesday');

        expect(there).toBeLessThanOrEqual(at(18) + 0.5);
        expect(there).toBeGreaterThan(at(18) - 2);
        // Earlier than in an ordinary hour
        expect(leaves).toBeLessThan(at(17, 21));
        expect(latestFor(at(18), () => 47)).toBe(at(17, 13));
    });
});

describe('trainHours', () => {
    it('says what to look up at either end of the day', () => {
        expect(trainHours(at(5, 30), 40)).toBe('Check the first train');
        expect(trainHours(at(22, 30), 47)).toBe('Check the last train');
        expect(trainHours(at(24, 30), 40)).toBe('Check the first train');
        expect(trainHours(at(17), 47)).toBeNull();
    });
});
