import { describe, expect, it } from 'vitest';
import { sunDirection, sunPosition } from './sun';

const BANGKOK = { lat: 13.7563, lng: 100.5018 };
const EQUINOX = new Date(2026, 2, 20);

describe('the sun over a house', () => {
    it('stands about 76° up in the south at noon in Bangkok on the equinox', () => {
        // Highest through the day, by the minute
        let best = { azimuth: 0, elevation: -90, hour: 0 };

        for (let minute = 10 * 60; minute <= 14 * 60; minute++) {
            const sun = sunPosition(
                BANGKOK.lat,
                BANGKOK.lng,
                EQUINOX,
                minute / 60,
            );

            if (sun.elevation > best.elevation) {
                best = { ...sun, hour: minute / 60 };
            }
        }

        // 90° less the latitude, give or take the formula's few tenths
        expect(best.elevation).toBeGreaterThan(75.5);
        expect(best.elevation).toBeLessThan(77);
        expect(best.azimuth).toBeGreaterThan(175);
        expect(best.azimuth).toBeLessThan(185);
        // Bangkok's clocks are UTC+7 (105° E): its noon comes about 25 minutes late
        expect(best.hour).toBeGreaterThan(12.25);
        expect(best.hour).toBeLessThan(12.6);

        const atNoon = sunPosition(BANGKOK.lat, BANGKOK.lng, EQUINOX, 12);
        expect(atNoon.elevation).toBeGreaterThan(74);
        expect(atNoon.elevation).toBeLessThan(77);
    });

    it('rises in the east and sets in the west', () => {
        const morning = sunPosition(BANGKOK.lat, BANGKOK.lng, EQUINOX, 7);
        const evening = sunPosition(BANGKOK.lat, BANGKOK.lng, EQUINOX, 18);

        expect(morning.elevation).toBeGreaterThan(0);
        expect(morning.elevation).toBeLessThan(20);
        expect(Math.abs(morning.azimuth - 90)).toBeLessThan(5);
        expect(evening.elevation).toBeGreaterThan(-5);
        expect(evening.elevation).toBeLessThan(12);
        expect(Math.abs(evening.azimuth - 270)).toBeLessThan(5);
    });

    it('turns with the plan: north up puts the noon sun down the plan (+z)', () => {
        const noon = { azimuth: 180, elevation: 45 };
        const plain = sunDirection(noon, 0);

        expect(plain.x).toBeCloseTo(0);
        expect(plain.z).toBeCloseTo(Math.SQRT1_2);
        expect(plain.y).toBeCloseTo(Math.SQRT1_2);

        // North to the plan's right: the south is to its left (-x)
        const turned = sunDirection(noon, 90);
        expect(turned.x).toBeCloseTo(-Math.SQRT1_2);
        expect(turned.z).toBeCloseTo(0);
    });
});
