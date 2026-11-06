import { describe, expect, it } from 'vitest';
import { mirrored } from './capture';
import { REACH, bend } from './person';
import { MIRRORED, shownRange, shownValue, storedValue } from './shown';

const TRACKS = Object.keys(REACH) as (keyof typeof REACH)[];
const across = ([low, high]: readonly [number, number]) =>
    Array.from({ length: 21 }, (_, i) => low + ((high - low) * i) / 20);

describe('shown values read the same on both sides', () => {
    it('round-trips every track across its whole reach', () => {
        for (const track of TRACKS) {
            for (const stored of across(REACH[track])) {
                expect(storedValue(track, shownValue(track, stored))).toBe(
                    stored,
                );
                expect(shownValue(track, storedValue(track, stored))).toBe(
                    stored,
                );
            }
        }
    });

    it('mirrors only the left shoulder and elbow', () => {
        expect([...MIRRORED].sort()).toEqual(['armL', 'elbowL']);
        expect(shownValue('armL', -90)).toBe(90);
        expect(shownValue('elbowL', -45)).toBe(45);
        expect(storedValue('armL', 90)).toBe(-90);
        // No -0 shown for a straight arm
        expect(Object.is(shownValue('armL', 0), 0)).toBe(true);
    });

    it('leaves right-side and unmirrored tracks as stored', () => {
        const same = [
            ...TRACKS.filter((track) => !MIRRORED.has(track)),
            'ankleL',
            'ankleR',
            'x',
            'camera',
            'turn',
            'eyes',
            'mouth',
        ];

        for (const track of same) {
            for (const value of [-120, -7.5, 0, 33, 150]) {
                expect(shownValue(track, value)).toBe(value);
                expect(storedValue(track, value)).toBe(value);
            }
        }
    });

    it('shows a pose and its mirror image the same, left for right', () => {
        // The resting pose as gait.ts and the Lab key it, and a raised one
        const poses: Record<string, number>[] = [
            { armL: -4, elbowL: -12, armR: 4, elbowR: 12 },
            {
                armR: 90,
                elbowR: 45,
                outR: 30,
                twistR: 20,
                palmR: 70,
                openR: 100,
                legR: 24,
                kneeR: 6,
            },
        ];

        for (const pose of poses) {
            // capture.ts's mirror: each right key moved to the left as the rig
            // needs it to make the same pose on that side
            const other = mirrored(pose);

            for (const [key, value] of Object.entries(pose)) {
                const twin = key.endsWith('L')
                    ? `${key.slice(0, -1)}R`
                    : `${key.slice(0, -1)}L`;

                expect(shownValue(twin, other[twin])).toBe(
                    shownValue(key, value),
                );
            }
        }
    });

    it('shows a shoulder and elbow as the rig turns them, forward and bent positive', () => {
        // person.ts pose(): bend(sign * -arm, sign * -elbow), sign +1 left, -1 right
        for (const [side, sign] of [
            ['L', 1],
            ['R', -1],
        ] as const) {
            for (const shown of [-60, 0, 45, 90, 150]) {
                const arm = storedValue(`arm${side}`, shown);
                const elbow = storedValue(`elbow${side}`, Math.max(0, shown));
                const turned = bend(sign * -arm, sign * -elbow, 0, 0);

                // (+ 0: the rig's own negation of a straight arm is -0)
                expect(turned.shoulder + 0).toBe(shown);
                expect(turned.elbow + 0).toBe(Math.max(0, shown));
            }
        }
    });
});

describe('shownRange', () => {
    it('is ordered and maps exactly onto REACH', () => {
        for (const track of TRACKS) {
            const [low, high] = shownRange(track);

            expect(low).toBeLessThan(high);
            expect(
                [storedValue(track, low), storedValue(track, high)].sort(
                    (a, b) => a - b,
                ),
            ).toEqual([...REACH[track]]);
        }
    });

    it('gives the left the same range as the right', () => {
        for (const [left, right] of [
            ['armL', 'armR'],
            ['elbowL', 'elbowR'],
            ['outL', 'outR'],
            ['twistL', 'twistR'],
            ['palmL', 'palmR'],
            ['openL', 'openR'],
            ['legL', 'legR'],
            ['kneeL', 'kneeR'],
        ]) {
            expect(shownRange(left)).toEqual(shownRange(right));
        }

        expect(shownRange('armL')).toEqual([-60, 180]);
        expect(shownRange('elbowL')).toEqual([0, 150]);
    });

    it('maps a range it is given, and has none for an unknown track', () => {
        expect(shownRange('armL', [-180, 180])).toEqual([-180, 180]);
        expect(shownRange('elbowL', [-150, 10])).toEqual([-10, 150]);
        expect(shownRange('x', [-160, 160])).toEqual([-160, 160]);
        expect(shownRange('x')).toEqual([-Infinity, Infinity]);
    });
});
