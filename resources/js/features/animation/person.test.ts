import { describe, expect, it } from 'vitest';
import { REACH, bend } from './person';

describe('a body moves only as far as a body can', () => {
    it('keeps each joint within its range', () => {
        expect(bend(200, 170, 140, 160)).toMatchObject({
            shoulder: 180,
            elbow: 150,
            knee: 135,
            hip: 120,
        });
        expect(bend(-90, -20, -50, -10)).toMatchObject({
            shoulder: -60,
            elbow: 0,
            hip: -30,
            knee: 0,
        });
    });

    it('lifts a straight leg only to 90, more as the knee bends', () => {
        expect(bend(0, 0, 120, 0).hip).toBe(90);
        expect(bend(0, 0, 120, 45).hip).toBe(105);
        expect(bend(0, 0, 120, 90).hip).toBe(120);
    });

    it('keeps the foot level only as far as an ankle turns', () => {
        expect(bend(0, 0, 24, 6).ankle).toBe(18);
        expect(bend(0, 0, -22, 34).ankle).toBe(-20);
        expect(bend(0, 0, 90, 0).ankle).toBe(50);
    });

    it('mirrors the left side as the drawn figure keys it', () => {
        expect(REACH.armL).toEqual([-180, 60]);
        expect(REACH.armR).toEqual([-60, 180]);
        expect(REACH.elbowL).toEqual([-150, 0]);
    });
});
