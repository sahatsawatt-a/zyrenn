import { describe, expect, it } from 'vitest';
import { chainOf, reach, tipAt } from './ik';
import type { Rig, RigJoint } from './rig';

// A two-link arm on a turntable: base turns about z, shoulder and elbow
// about y; 100 mm and 80 mm links, the tip at the end of the second
const joint = (over: Partial<RigJoint> & Pick<RigJoint, 'name'>): RigJoint => ({
    kind: 'hinge',
    axis: 'y',
    at: [0, 0, 0],
    from: -150,
    to: 150,
    parent: null,
    parts: [],
    motor: 'servo',
    torque: 1.8,
    speed: 600,
    ...over,
});

const arm = (limits: Partial<RigJoint> = {}): Rig => ({
    base: 'fixed',
    mm: 1,
    joints: [
        joint({ name: 'turn', axis: 'z', from: -180, to: 180 }),
        joint({ name: 'shoulder', parent: 'turn', at: [0, 0, 20] }),
        joint({
            name: 'elbow',
            parent: 'shoulder',
            at: [0, 0, 120],
            ...limits,
        }),
        joint({
            name: 'wheel',
            kind: 'wheel',
            axis: 'y',
            from: -Infinity,
            to: Infinity,
        }),
    ],
    sensors: [],
    moves: [],
    tips: [{ name: 'tip', at: [0, 0, 200], on: 'elbow' }],
    bodies: [],
});

const rest = { turn: 0, shoulder: 0, elbow: 0, wheel: 0 };
const distance = (a: number[], b: number[]) =>
    Math.hypot(...a.map((v, i) => v - b[i]));

describe('an arm moved by its tip', () => {
    it('knows the joints that carry its tip, from the base out, wheels left out', () => {
        expect(chainOf(arm(), 'elbow').map((j) => j.name)).toEqual([
            'turn',
            'shoulder',
            'elbow',
        ]);
        expect(chainOf(arm(), null)).toEqual([]);
    });

    it('puts its tip where it can reach, within half a millimetre', () => {
        const rig = arm();
        const tip = rig.tips[0];
        expect(tipAt(rig, tip, rest)).toEqual([0, 0, 200]);

        for (const target of [
            [80, 0, 150],
            [60, 60, 120],
            [-50, 70, 90],
            [120, -40, 60],
        ] as [number, number, number][]) {
            const got = reach(rig, tip, target, rest);
            expect(got.reached, `to ${target.join(', ')}: off ${got.off}`).toBe(
                true,
            );
            expect(distance(tipAt(rig, tip, got.values), target)).toBeLessThan(
                0.5,
            );
            expect(got.values.wheel).toBe(0);
        }
    });

    it("keeps each joint within its ends, and says when it can't get there", () => {
        const rig = arm({ from: -20, to: 20 });
        const tip = rig.tips[0];
        const got = reach(rig, tip, [40, 0, 30], rest);

        expect(got.values.elbow).toBeGreaterThanOrEqual(-20);
        expect(got.values.elbow).toBeLessThanOrEqual(20);
        expect(got.reached).toBe(false);

        // Out of reach altogether: as near as it gets, pointing that way
        const far = reach(arm(), tip, [500, 0, 20], rest);
        expect(far.reached).toBe(false);
        expect(far.at[0]).toBeGreaterThan(170);
    });

    it('moves a little for a little: an arm bent one way stays bent that way', () => {
        const rig = arm();
        const tip = rig.tips[0];
        const first = reach(rig, tip, [100, 0, 100], rest);
        const next = reach(rig, tip, [102, 0, 100], first.values);

        expect(next.reached).toBe(true);
        expect(Math.sign(next.values.elbow)).toBe(
            Math.sign(first.values.elbow),
        );
        expect(Math.abs(next.values.elbow - first.values.elbow)).toBeLessThan(
            5,
        );
    });
});
