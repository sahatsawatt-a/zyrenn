// A design's robot lines worked out into numbers (#144): its bodies -- the
// base, and the parts each joint carries -- its joints in the order they
// hang from each other, its sensors and its moves. Everything here is in the
// design's own units (mm unless it says), angles in degrees.
import type { Tracks } from '@/features/animation/timeline';
import { compile } from '@/features/notes/plot/expression';
import type { Scope } from '@/features/notes/plot/expression';
import type { Worked } from '@/features/designs/lang/evaluate';
import type { Axis, DesignText } from '@/features/designs/lang/parse';
import { UNITS } from '@/features/designs/lang/parse';
import type {
    Base,
    JointKind,
    Motor,
    SensorKind,
} from '@/features/designs/lang/robot';
import { carries } from '@/features/designs/lang/robot';
import { tracksOf } from '@/features/designs/lang/robotEdit';

export type Vec3 = [number, number, number];

export type RigJoint = {
    name: string;
    kind: JointKind;
    axis: Axis;
    at: Vec3;
    /** A hinge's ends in degrees, a slide's in the design's units; a wheel's are ±Infinity. */
    from: number;
    to: number;
    /** The joint it hangs from; null for one on the base. */
    parent: string | null;
    /** The parts it carries, by name. */
    parts: string[];
    motor: Motor;
    /** How strong: kg·cm for a hinge or wheel, kg (of force) for a slide. */
    torque: number;
    /** How fast at most: degrees a second, or the design's units a second for a slide. */
    speed: number;
};

export type RigSensor = {
    name: string;
    kind: SensorKind;
    at: Vec3;
    /** The way it faces, one long. */
    facing: Vec3;
    /** How far a distance sensor sees, in cm. */
    to: number;
    /** The joint whose parts it rides on; null for the base. */
    on: string | null;
};

export type RigMove = { name: string; tracks: Tracks; length: number };

/** The point an arm reaches with (#164): where on its joint's parts, at rest. */
export type RigTip = {
    name: string;
    at: Vec3;
    /** The joint whose parts it is on; null for the base. */
    on: string | null;
};

export type Rig = {
    base: Base;
    /** Millimetres to the design's unit. */
    mm: number;
    /** Parents before the joints that hang from them. */
    joints: RigJoint[];
    sensors: RigSensor[];
    moves: RigMove[];
    tips: RigTip[];
    /** Each body's parts: "" the base, else the joint that carries it. */
    bodies: { key: string; parts: string[] }[];
};

/**
 * What a joint is unless its line says: a hobby servo (an SG90: 1.8 kg·cm,
 * 60° in 0.1 s), a small geared DC motor (a TT motor: 0.8 kg·cm, about 200
 * turns a minute), a slide pushing 2 kg at 50 mm a second.
 */
export const DEFAULTS = {
    hinge: { torque: 1.8, speed: 600, from: -90, to: 90 },
    wheel: { torque: 0.8, speed: 1200 },
    slide: { torque: 2, speed: 50 },
} as const;

/** Whether a design moves: it has a joint, a sensor or a move. */
export const isRobot = (text: DesignText) =>
    text.robot.joints.length > 0 || text.robot.sensors.length > 0;

/** The robot in a design's text, given its sizes worked out. */
export function rigOf(text: DesignText, worked: Worked): Rig {
    const scope: Scope = Object.fromEntries(
        worked.sizes.map((size) => [size.name, size.value]),
    );
    const value = (formula: string | null, otherwise: number) => {
        if (formula === null) {
            return otherwise;
        }

        try {
            const worked = compile(formula).value(scope);

            return Number.isFinite(worked) ? worked : otherwise;
        } catch {
            return otherwise;
        }
    };
    const triple = (three: string[]): Vec3 => [
        value(three[0] ?? '0', 0),
        value(three[1] ?? '0', 0),
        value(three[2] ?? '0', 0),
    ];
    const partNames = worked.parts.map((part) => part.name);
    const lines = new Map(
        text.robot.joints.map((joint) => [joint.name, joint]),
    );

    // Parents first: each joint after the one it hangs from
    const ordered: string[] = [];
    const place = (name: string, seen: Set<string>) => {
        if (ordered.includes(name) || seen.has(name)) {
            return;
        }

        seen.add(name);
        const parent = lines.get(name)?.on;

        if (parent && lines.has(parent)) {
            place(parent, seen);
        }

        ordered.push(name);
    };

    lines.forEach((_, name) => place(name, new Set()));

    const joints: RigJoint[] = ordered.map((name) => {
        const line = lines.get(name)!;
        const said = DEFAULTS[line.kind];
        const ends =
            line.kind === 'wheel'
                ? [-Infinity, Infinity]
                : [
                      value(line.from, 'from' in said ? said.from : 0),
                      value(line.to, 'to' in said ? said.to : 0),
                  ];

        return {
            name,
            kind: line.kind,
            axis: line.axis,
            at: triple(line.at),
            from: Math.min(ends[0], ends[1]),
            to: Math.max(ends[0], ends[1]),
            parent: line.on && lines.has(line.on) ? line.on : null,
            parts: partNames.filter((part) => carries(line.parts, part)),
            motor: line.motor,
            torque: Math.max(0, value(line.torque, said.torque)),
            speed: Math.max(0, value(line.speed, said.speed)),
        };
    });

    const carried = new Set(joints.flatMap((joint) => joint.parts));
    const bodies = [
        { key: '', parts: partNames.filter((part) => !carried.has(part)) },
        ...joints.map((joint) => ({ key: joint.name, parts: joint.parts })),
    ];

    const sensors: RigSensor[] = text.robot.sensors.map((sensor) => {
        const facing = triple(sensor.facing);
        const long = Math.hypot(...facing) || 1;

        return {
            name: sensor.name,
            kind: sensor.kind,
            at: triple(sensor.at),
            facing: facing.map((each) => each / long) as Vec3,
            to: value(sensor.to, sensor.kind === 'distance' ? 400 : 3),
            on: sensor.on && lines.has(sensor.on) ? sensor.on : null,
        };
    });

    const moves: RigMove[] = text.robot.moves.map((move) => {
        const tracks = tracksOf(move, (formula) => value(formula, 0));
        const length = Math.max(
            0,
            ...Object.values(tracks).flatMap((keys) =>
                keys.map((key) => key.at),
            ),
        );

        return { name: move.name, tracks, length };
    });

    return {
        base: text.robot.base,
        mm: UNITS[text.settings.units],
        joints,
        sensors,
        moves,
        tips: text.robot.tips.map((tip) => ({
            name: tip.name,
            at: triple(tip.at),
            on: tip.on && lines.has(tip.on) ? tip.on : null,
        })),
        bodies,
    };
}

/** A joint's value kept inside its ends: a wheel's speed inside -1 to 1. */
export const within = (joint: RigJoint, value: number) =>
    joint.kind === 'wheel'
        ? Math.max(-1, Math.min(1, value))
        : Math.max(joint.from, Math.min(joint.to, value));

/** Where each joint rests: 0 when its ends allow, else the nearer end. */
export const restOf = (rig: Rig): Record<string, number> =>
    Object.fromEntries(
        rig.joints.map((joint) => [joint.name, within(joint, 0)]),
    );

/** A unit along an axis. */
export const axisOf = (axis: Axis): Vec3 =>
    axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1];

/**
 * A car's wheels: those on its left (+y of their middle line) and right,
 * so keys can drive it. A wheel turning forward rolls a robot ahead (+x)
 * when its axis is y.
 */
export function sidesOf(rig: Rig): { left: string[]; right: string[] } {
    const wheels = rig.joints.filter((joint) => joint.kind === 'wheel');

    return {
        left: wheels.filter((wheel) => wheel.at[1] > 0).map((w) => w.name),
        right: wheels.filter((wheel) => wheel.at[1] <= 0).map((w) => w.name),
    };
}

/**
 * Wheels' speeds for driving: ahead -1 to 1, and turning left (+) or
 * right (-), the outer side faster.
 */
export function driveOf(
    rig: Rig,
    ahead: number,
    turn: number,
): Record<string, number> {
    const { left, right } = sidesOf(rig);
    const clamp = (n: number) => Math.max(-1, Math.min(1, n));

    return Object.fromEntries([
        ...left.map((name) => [name, clamp(ahead - turn)]),
        ...right.map((name) => [name, clamp(ahead + turn)]),
    ]);
}
