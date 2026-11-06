import { describe, expect, it } from 'vitest';
import { PARTS, PART_BONES, missBy, partAt } from './parts';
import { REACH } from './person';

// A person standing at the origin, facing the camera at +z
const bones = [
    {
        part: 'head' as const,
        from: [0, 1.5, 0] as [number, number, number],
        to: [0, 1.7, 0] as [number, number, number],
    },
    { part: 'body' as const, from: [0, 0.95, 0], to: [0, 1.45, 0] },
    { part: 'armL' as const, from: [0.19, 1.42, 0], to: [0.25, 0.85, 0] },
    { part: 'armR' as const, from: [-0.19, 1.42, 0], to: [-0.25, 0.85, 0] },
    { part: 'legL' as const, from: [0.1, 0.92, 0], to: [0.1, 0.08, 0] },
    { part: 'legR' as const, from: [-0.1, 0.92, 0], to: [-0.1, 0.08, 0] },
] as {
    part: (typeof PARTS)[number]['key'];
    from: [number, number, number];
    to: [number, number, number];
}[];
const look = (x: number, y: number) => partAt([x, y, 5], [0, 0, -1], bones);

describe('a click on the person, as the part it meant', () => {
    it('finds each part from in front', () => {
        expect(look(0, 1.62)).toBe('head');
        expect(look(0, 1.2)).toBe('body');
        expect(look(0.23, 1.0)).toBe('armL');
        expect(look(-0.23, 1.0)).toBe('armR');
        expect(look(0.1, 0.4)).toBe('legL');
        expect(look(-0.1, 0.4)).toBe('legR');
    });

    it('finds nothing beside the person', () => {
        expect(look(0.8, 1.0)).toBeNull();
        expect(look(0, 2.2)).toBeNull();
    });

    it('measures how near a line passes a bone', () => {
        expect(
            missBy([0, 0, 5], [0, 0, -1], [0.1, -1, 0], [0.1, 1, 0]),
        ).toBeCloseTo(0.1, 5);
    });
});

describe('each part and its tracks', () => {
    it('gives every joint of the body to exactly one part', () => {
        const joints = Object.keys(REACH);
        const owned = PARTS.flatMap((one) => one.tracks);

        for (const joint of joints) {
            expect(owned.filter((one) => one === joint)).toHaveLength(1);
        }
    });

    it('names bones for every part', () => {
        for (const one of PARTS) {
            expect(PART_BONES[one.key].length).toBeGreaterThan(1);
        }
    });
});
