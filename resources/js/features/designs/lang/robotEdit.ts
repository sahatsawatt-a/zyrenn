// A robot's lines written back into a design's text, as the Robot view
// changes them: a move keyed on the timeline, a joint made from picked parts,
// the base bolted down or let free. Each line keeps its place in the text.
import type { Keyframe, Tracks } from '@/features/animation/timeline';
import { sorted } from '@/features/animation/timeline';
import { written } from './edit';
import { parseDesign } from './parse';
import type { Base, JointLine, MoveLine, SensorLine, TipLine } from './robot';

/** "shoulder: joint hinge z at 0, 0, 10 from -90 to 90 parts upper" */
export function writeJoint(
    joint: Omit<JointLine, 'line' | 'by'> & { by?: string[] },
): string {
    const words = [
        `${joint.name}: joint ${joint.kind} ${joint.axis} at ${joint.at.join(', ')}`,
    ];

    if (joint.from !== null && joint.to !== null) {
        words.push(`from ${joint.from} to ${joint.to}`);
    }

    words.push(`parts ${joint.parts.join(', ')}`);

    if (joint.on) {
        words.push(`on ${joint.on}`);
    }

    if (joint.motor !== (joint.kind === 'wheel' ? 'dc' : 'servo')) {
        words.push(`motor ${joint.motor}`);
    }

    if (joint.torque !== null) {
        words.push(`torque ${joint.torque}`);
    }

    if (joint.speed !== null) {
        words.push(`speed ${joint.speed}`);
    }

    if (joint.by?.length) {
        words.push(`by ${joint.by.join(', ')}`);
    }

    return words.join(' ');
}

/** "sonar: sensor distance at 30, 0, 20 facing 1, 0, 0 to 400" */
export function writeSensor(sensor: Omit<SensorLine, 'line'>): string {
    const words = [
        `${sensor.name}: sensor ${sensor.kind} at ${sensor.at.join(', ')}`,
        `facing ${sensor.facing.join(', ')}`,
    ];

    if (sensor.to !== null) {
        words.push(`to ${sensor.to}`);
    }

    if (sensor.on) {
        words.push(`on ${sensor.on}`);
    }

    return words.join(' ');
}

/** "gripper: tip at 0, 0, 120 on wrist" (#164) */
export function writeTip(tip: Omit<TipLine, 'line'>): string {
    return `${tip.name}: tip at ${tip.at.join(', ')}${tip.on ? ` on ${tip.on}` : ''}`;
}

/** A key as written: "1.5s 45", "1.5s 45 ease-out". */
const keyOf = (key: Keyframe) =>
    `${written(key.at)}s ${written(key.value)}${key.ease && key.ease !== 'smooth' ? ` ${key.ease}` : ''}`;

/** "wave: move shoulder 0s 0, 1s 45; elbow 0s 0, 1s 90" from tracks by joint. */
export function writeMove(name: string, tracks: Tracks): string {
    const written = Object.entries(tracks)
        .filter(([, keys]) => keys.length)
        .map(
            ([joint, keys]) => `${joint} ${sorted(keys).map(keyOf).join(', ')}`,
        );

    return `${name}: move ${written.join('; ')}`;
}

/** A move's keys as numbers, by joint, given what its formulas come to. */
export function tracksOf(
    move: MoveLine,
    value: (formula: string) => number,
): Tracks {
    return Object.fromEntries(
        move.tracks.map((track) => [
            track.joint,
            track.keys.map((key) => ({
                at: Number(key.at),
                value: value(key.value),
                ...(key.ease ? { ease: key.ease } : {}),
            })),
        ]),
    );
}

/** The line a robot line `name` is on, 1 up; 0 when there is none. */
function lineNamed(source: string, name: string): number {
    const { joints, sensors, moves } = parseDesign(source).robot;

    return (
        [...joints, ...sensors, ...moves].find((line) => line.name === name)
            ?.line ?? 0
    );
}

/** The text with line `name` put in the place of the one there, or added at the end. */
export function setRobotLine(
    source: string,
    name: string,
    line: string,
): string {
    const at = lineNamed(source, name);

    if (!at) {
        return `${source.replace(/\s*$/, '')}\n${line}\n`;
    }

    const lines = source.split('\n');
    lines[at - 1] = line;

    return lines.join('\n');
}

/** The text without robot line `name`. */
export function removeRobotLine(source: string, name: string): string {
    const at = lineNamed(source, name);

    if (!at) {
        return source;
    }

    const lines = source.split('\n');
    lines.splice(at - 1, 1);

    return lines.join('\n');
}

/** The text with its base said: "base: free". Fixed, the default, is left unsaid. */
export function setBase(source: string, base: Base): string {
    const lines = source.split('\n');
    const at = lines.findIndex((line) =>
        /^\s*base\s*:\s*(fixed|free)\s*(\/\/.*)?$/.test(line),
    );

    if (at >= 0) {
        lines[at] = `base: ${base}`;

        return lines.join('\n');
    }

    if (base === 'fixed') {
        return source;
    }

    const first = parseDesign(source).parts[0]?.line ?? lines.length + 1;
    lines.splice(first - 1, 0, `base: ${base}`);

    return lines.join('\n');
}

/**
 * The text with part `from` called `to` in every joint that carries it by
 * name ("arm_*" stays as it is): renaming a part keeps it on its joint.
 */
export function renameInJoints(
    source: string,
    from: string,
    to: string,
): string {
    const read = parseDesign(source);
    const lines = source.split('\n');

    for (const joint of read.robot.joints) {
        if (joint.parts.includes(from)) {
            lines[joint.line - 1] = writeJoint({
                ...joint,
                parts: joint.parts.map((part) => (part === from ? to : part)),
            });
        }
    }

    return lines.join('\n');
}
