// A circuit's parts matched to a robot design's joints and sensors (#146):
// which servo turns which hinge, which motor turns which wheel, which sensor
// on the breadboard reads which sensor of the robot. Said in the sketch's
// own text, on a line of its own, so it goes where the sketch goes:
//
//     // robot: 7n08wwyz3o S1=shoulder M1=left
//
// What the line doesn't pair is paired by name (a servo called "shoulder"),
// then in order: servos to hinges and slides, motors to wheels (left first),
// each sensor to the robot's sensors of its kind.
import type { Actuator, TwinPartKind } from '@/features/circuits/twin';
import type { Rig, RigJoint } from './rig';

export type TwinPart = { id: string; name: string; kind: TwinPartKind };

export type Pair = TwinPart & {
    /** The joint or sensor of the robot it goes with; null for none. */
    to: string | null;
    /** How it was paired. */
    by: 'said' | 'name' | 'order' | null;
};

const LINE = /^[ \t]*\/\/[ \t]*robot:[ \t]*([a-z0-9]{10})([^\n]*)$/m;

/** The robot a sketch drives, and the pairs it says: null when it names none. */
export function robotLineOf(
    sketch: string,
): { ref: string; said: Record<string, string> } | null {
    const found = LINE.exec(sketch);

    if (!found) {
        return null;
    }

    const said = Object.fromEntries(
        found[2]
            .trim()
            .split(/\s+/)
            .filter((pair) => /^[^=\s]+=[^=\s]+$/.test(pair))
            .map((pair) => pair.split('=') as [string, string]),
    );

    return { ref: found[1], said };
}

/** The sketch with its robot line said again (or added at the top; null takes it out). */
export function withRobotLine(
    sketch: string,
    line: { ref: string; said: Record<string, string> } | null,
): string {
    const written = line
        ? `// robot: ${line.ref}${Object.entries(line.said)
              .map(([part, to]) => ` ${part}=${to}`)
              .join('')}`
        : null;

    if (LINE.test(sketch)) {
        return written === null
            ? sketch.replace(new RegExp(`${LINE.source}\\n?`, 'm'), '')
            : sketch.replace(LINE, written);
    }

    return written === null ? sketch : `${written}\n${sketch}`;
}

/** What a breadboard part of a kind may go with on the robot. */
const fits = (rig: Rig, kind: TwinPartKind): string[] => {
    const joints = (keep: (joint: RigJoint) => boolean) =>
        rig.joints.filter(keep).map((joint) => joint.name);

    if (kind === 'servo') {
        return joints(
            (joint) => joint.kind !== 'wheel' && joint.motor !== 'dc',
        );
    }

    if (kind === 'motor') {
        // Left wheels first, as M1 is usually the left motor
        return rig.joints
            .filter((joint) => joint.kind === 'wheel' || joint.motor === 'dc')
            .sort((a, b) => b.at[1] - a.at[1])
            .map((joint) => joint.name);
    }

    const sensor = {
        distance: 'distance',
        line: 'line',
        light: 'light',
        motion: null,
    }[kind];

    return rig.sensors
        .filter((each) => each.kind === sensor)
        .sort((a, b) => b.at[1] - a.at[1])
        .map((each) => each.name);
};

/** Each part paired: as said, by name, then in order; each robot joint or sensor at most once. */
export function pairsOf(
    parts: TwinPart[],
    rig: Rig,
    said: Record<string, string> = {},
): Pair[] {
    const taken = new Set<string>();
    const pairs: Pair[] = parts.map((part) => ({
        ...part,
        to: null,
        by: null,
    }));
    const lower = (name: string) => name.toLowerCase();

    for (const pair of pairs) {
        const to = said[pair.name];

        if (to && fits(rig, pair.kind).includes(to) && !taken.has(to)) {
            pair.to = to;
            pair.by = 'said';
            taken.add(to);
        }
    }

    for (const pair of pairs.filter((each) => !each.to)) {
        const to = fits(rig, pair.kind).find(
            (name) => lower(name) === lower(pair.name) && !taken.has(name),
        );

        if (to) {
            pair.to = to;
            pair.by = 'name';
            taken.add(to);
        }
    }

    const byName = (a: Pair, b: Pair) =>
        a.name.localeCompare(b.name, undefined, { numeric: true });

    for (const pair of pairs.filter((each) => !each.to).sort(byName)) {
        const to = fits(rig, pair.kind).find((name) => !taken.has(name));

        if (to) {
            pair.to = to;
            pair.by = 'order';
            taken.add(to);
        }
    }

    return pairs;
}

/**
 * What the robot's joints are set to by the circuit's servos and motors. A
 * servo's 0 to 180° lands on a hinge whose ends are both 0 or more as it is,
 * and on one round its middle (-90 to 90) less 90.
 */
export function jointsFromCircuit(
    pairs: Pair[],
    actuators: Map<string, Actuator>,
    rig: Rig,
): Record<string, number> {
    const set: Record<string, number> = {};

    for (const pair of pairs) {
        const now = actuators.get(pair.id);
        const joint = rig.joints.find((each) => each.name === pair.to);

        if (!now || !joint) {
            continue;
        }

        if (now.kind === 'servo' && now.angle !== null) {
            set[joint.name] = joint.from >= 0 ? now.angle : now.angle - 90;
        } else if (now.kind === 'motor') {
            set[joint.name] = now.speed;
        }
    }

    return set;
}
