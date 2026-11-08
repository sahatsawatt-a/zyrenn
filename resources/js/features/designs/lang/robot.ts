// A design that moves, as a robot does: its joints, what it senses and the
// moves it makes, each a line of its text beside its parts (#144).
//
//     base: fixed
//     shoulder: joint hinge z at 0, 0, 10 from -90 to 90 parts upper, elbow_*
//     elbow: joint hinge y at 0, 0, 90 from 0 to 135 parts fore on shoulder
//     left: joint wheel y at 0, 40, 15 parts left_wheel motor dc
//     sonar: sensor distance at 30, 0, 20 facing 1, 0, 0 to 400
//     wave: move shoulder 0s 0, 1s 45, 2s 0; elbow 0s 0, 1s 90 ease-out, 2s 0
//
// A joint carries its parts (by name, "arm_*" for all that start so) round
// its point: a hinge turns between its ends in degrees, a slide moves
// between them in mm (the design's units), a wheel turns for ever. "on"
// puts one joint on another's parts, as an elbow is on a shoulder. What
// drives it: a servo holds an angle, a DC motor turns at a speed, none lets
// it swing; "torque" (kg·cm) and "speed" (degrees, or mm, a second) say how
// strong and fast. "base: fixed" bolts the parts no joint carries to the
// ground; "free" lets it roll about, as a car does.
//
// A sensor reads the world from its point, facing a way: a distance (cm, as
// far as "to" says), a line under it (0 light, 1 dark), a touch (0 or 1),
// light (0 to 1). A move is keys in time for each joint it moves.
//
// Read by hand, as the rest of the text is; App\Support\Design\DesignText
// reads the same lines, tested on tests/fixtures/designs.json.
import type { Easing } from '@/features/animation/timeline';
import type { Axis, Problem } from './parse';
import { NAME, clauses, formulaProblem, list } from './parse';

export const JOINTS = ['hinge', 'slide', 'wheel'] as const;
export type JointKind = (typeof JOINTS)[number];

export const MOTORS = ['servo', 'dc', 'none'] as const;
export type Motor = (typeof MOTORS)[number];

export const SENSORS = [
    'distance',
    'line',
    'touch',
    'light',
    // An IMU's lean (degrees forward and back, about y), which way it faces
    // (degrees about z), a joint's own angle (an encoder): #154
    'tilt',
    'heading',
    'angle',
] as const;

/** Sensors read where their body is, needing no point of their own. */
export const POINTLESS: SensorKind[] = ['tilt', 'heading', 'angle'];
export type SensorKind = (typeof SENSORS)[number];

export const BASES = ['fixed', 'free'] as const;
export type Base = (typeof BASES)[number];

const EASES: Easing[] = [
    'smooth',
    'linear',
    'ease-in',
    'ease-out',
    'ease-in-out',
    'step',
];

type Triple = [string, string, string];

export type JointLine = {
    line: number;
    name: string;
    kind: JointKind;
    axis: Axis;
    at: Triple;
    /** A hinge's or slide's ends; null for a wheel. */
    from: string | null;
    to: string | null;
    /** The parts it carries, as written: names, or "arm_*". */
    parts: string[];
    /** The joint whose parts it sits on; null for one on the base. */
    on: string | null;
    motor: Motor;
    torque: string | null;
    speed: string | null;
    /** The parts that drive it in the real world (#166): its servo or motor, by name. */
    by: string[];
};

export type SensorLine = {
    line: number;
    name: string;
    kind: SensorKind;
    at: Triple;
    /** The way it faces; down for a line sensor, ahead (+x) otherwise. */
    facing: Triple;
    /** How far a distance sensor sees, in cm. */
    to: string | null;
    on: string | null;
};

/** The point an arm reaches with (#164), on a joint's parts: what its tip is moved by. */
export type TipLine = {
    line: number;
    name: string;
    at: Triple;
    on: string | null;
};

export type MoveKey = { at: string; value: string; ease: Easing | null };

export type MoveLine = {
    line: number;
    name: string;
    tracks: { joint: string; keys: MoveKey[] }[];
};

export type RobotText = {
    joints: JointLine[];
    sensors: SensorLine[];
    moves: MoveLine[];
    tips: TipLine[];
    base: Base;
};

export const emptyRobot = (): RobotText => ({
    joints: [],
    sensors: [],
    moves: [],
    tips: [],
    base: 'fixed',
});

/** Whether a part's line is one of these: "name: joint ...", and so on. */
export const ROBOT_LINE = /^(joint|sensor|move|tip)(\s|$)/;

/** What the line says, given its name and what follows the colon. */
export function readRobotLine(
    robot: RobotText,
    line: number,
    name: string,
    body: string,
    known: Set<string>,
    problem: (message: string) => void,
): void {
    const check = (formula: string, what: string) => {
        const wrong = formulaProblem(formula, known);

        if (wrong) {
            problem(`${name}'s ${what}: ${wrong}`);
        }
    };
    const triple = (value: string, what: string): Triple | null => {
        const three = list(value);

        if (three.length !== 3) {
            problem(`${name}: "${what}" takes three numbers, x, y, z`);

            return null;
        }

        three.forEach((formula, i) => check(formula, `${what} ${'xyz'[i]}`));

        return three as Triple;
    };
    const [kind] = /^[a-z]+/.exec(body) ?? [''];
    const rest = body.slice(kind.length).trim();

    if (kind === 'move') {
        robot.moves.push(readMove(line, name, rest, check, problem));

        return;
    }

    // "gripper: tip at 0, 0, 120 on wrist" (#164)
    if (kind === 'tip') {
        const pieces = clauses(rest, ['at', 'on']);
        const said: Record<string, string> = {};

        if ((pieces[0][1] ?? '').trim() !== '') {
            problem(`${name}: a tip is "tip at 0, 0, 120 on wrist"`);
        }

        for (const [word, value] of pieces.slice(1)) {
            if (word && said[word] !== undefined) {
                problem(`${name}: "${word}" is said twice`);
            }

            said[word ?? ''] = value;
        }

        const tip: TipLine = {
            line,
            name,
            at: ['0', '0', '0'],
            on: said.on ?? null,
        };

        if (said.at !== undefined) {
            tip.at = triple(said.at, 'at') ?? tip.at;
        } else {
            problem(`${name}: a tip needs its point, "at 0, 0, 120"`);
        }

        if (tip.on === null) {
            problem(`${name}: a tip is on a joint's parts, "on wrist"`);
        }

        robot.tips.push(tip);

        return;
    }

    const words =
        kind === 'joint'
            ? [
                  'at',
                  'from',
                  'to',
                  'parts',
                  'on',
                  'motor',
                  'torque',
                  'speed',
                  'by',
              ]
            : ['at', 'facing', 'to', 'on'];
    const pieces = clauses(rest, words);
    const [what, axisWord] = (pieces[0][1] ?? '').split(/\s+/);
    const said: Record<string, string> = {};

    for (const [word, value] of pieces.slice(1)) {
        if (word && said[word] !== undefined) {
            problem(`${name}: "${word}" is said twice`);
        }

        said[word ?? ''] = value;
    }

    if (kind === 'joint') {
        if (!(JOINTS as readonly string[]).includes(what)) {
            problem(
                `${name}: a joint is a hinge, slide or wheel, "joint hinge z at 0, 0, 10"`,
            );

            return;
        }

        if (!['x', 'y', 'z'].includes(axisWord ?? '')) {
            problem(`${name}: a joint turns or slides along x, y or z`);

            return;
        }

        const joint: JointLine = {
            line,
            name,
            kind: what as JointKind,
            axis: axisWord as Axis,
            at: ['0', '0', '0'],
            from: said.from ?? null,
            to: said.to ?? null,
            parts: said.parts ? list(said.parts) : [],
            on: said.on ?? null,
            motor:
                (said.motor as Motor | undefined) ??
                (what === 'wheel' ? 'dc' : 'servo'),
            torque: said.torque ?? null,
            speed: said.speed ?? null,
            by: said.by ? list(said.by) : [],
        };

        if (said.at === undefined) {
            problem(`${name}: a joint needs its point, "at 0, 0, 10"`);
        } else {
            joint.at = triple(said.at, 'at') ?? joint.at;
        }

        if (joint.kind === 'wheel') {
            if (joint.from !== null || joint.to !== null) {
                problem(`${name}: a wheel turns for ever, with no ends`);
            }
        } else if (joint.kind === 'slide') {
            if (joint.from === null || joint.to === null) {
                problem(`${name}: a slide needs its ends, "from 0 to 40"`);
            }
        } else if ((joint.from === null) !== (joint.to === null)) {
            problem(`${name}: a hinge needs both "from" and "to"`);
        }

        for (const end of ['from', 'to', 'torque', 'speed'] as const) {
            if (joint[end] !== null) {
                check(joint[end], end);
            }
        }

        if (!joint.parts.length) {
            problem(`${name}: a joint carries parts, "parts arm, hand_*"`);
        }

        joint.parts.forEach((part) => {
            if (!NAME.test(part.replace(/\*$/, '') || 'x')) {
                problem(`${name}: "${part}" can't name a part`);
            }
        });

        if (!(MOTORS as readonly string[]).includes(joint.motor)) {
            problem(`${name}: its motor is a servo, dc or none`);
        }

        if (joint.on !== null && !NAME.test(joint.on)) {
            problem(`${name}: "on" names another joint`);
        }

        robot.joints.push(joint);

        return;
    }

    if (!(SENSORS as readonly string[]).includes(what)) {
        problem(
            `${name}: a sensor reads a distance, line, touch, light, tilt, heading or angle, "sensor distance at 30, 0, 20"`,
        );

        return;
    }

    if (axisWord) {
        problem(`${name}: "${axisWord}" has nothing to go with`);
    }

    const sensor: SensorLine = {
        line,
        name,
        kind: what as SensorKind,
        at: ['0', '0', '0'],
        facing: what === 'line' ? ['0', '0', '-1'] : ['1', '0', '0'],
        to: said.to ?? null,
        on: said.on ?? null,
    };

    if (said.at !== undefined) {
        sensor.at = triple(said.at, 'at') ?? sensor.at;
    } else if (!POINTLESS.includes(sensor.kind)) {
        problem(`${name}: a sensor needs its point, "at 30, 0, 20"`);
    }

    if (sensor.kind === 'angle' && sensor.on === null) {
        problem(
            `${name}: an angle sensor reads a joint, "sensor angle on shoulder"`,
        );
    }

    if (said.facing !== undefined) {
        sensor.facing = triple(said.facing, 'facing') ?? sensor.facing;
    }

    if (sensor.to !== null) {
        check(sensor.to, 'to');
    }

    robot.sensors.push(sensor);
}

/** "shoulder 0s 0, 1s 45 ease-out, 2s 0; elbow 0s 0, 1s 90" */
function readMove(
    line: number,
    name: string,
    rest: string,
    check: (formula: string, what: string) => void,
    problem: (message: string) => void,
): MoveLine {
    const move: MoveLine = { line, name, tracks: [] };

    if (rest === '') {
        problem(`${name}: a move keys its joints, "move arm 0s 0, 1s 45"`);

        return move;
    }

    for (const track of list(rest, ';')) {
        const joint = /^[^\s]+/.exec(track)?.[0] ?? '';
        const keys: MoveKey[] = [];

        if (!NAME.test(joint)) {
            problem(`${name}: each joint's keys start with its name`);
            continue;
        }

        for (const key of list(track.slice(joint.length))) {
            const read = /^(\d+(?:\.\d+)?)s\s+(.+)$/.exec(key);

            if (!read) {
                problem(
                    `${name}: a key is a time and where the joint is then, "1.5s 45"`,
                );
                continue;
            }

            const [, at, said] = read;
            // An easing, when the last word is one: "1s 45 ease-out"
            const last = /\s([a-z-]+)$/.exec(said)?.[1];
            const ease =
                last && EASES.includes(last as Easing)
                    ? (last as Easing)
                    : null;
            const value = ease ? said.slice(0, -ease.length).trim() : said;

            check(value, `${joint} at ${at}s`);
            keys.push({ at, value, ease });
        }

        if (!keys.length) {
            problem(`${name}: ${joint} has no keys`);
        }

        move.tracks.push({ joint, keys });
    }

    return move;
}

/** Whether a part, by its name, is one of those a joint names. */
export const carries = (names: string[], part: string) =>
    names.some((name) =>
        name.endsWith('*') ? part.startsWith(name.slice(0, -1)) : name === part,
    );

/**
 * What only the whole text can say: a joint naming parts there aren't, a
 * part carried by two, a joint on one that isn't or round in a ring, a move
 * of a joint there isn't.
 */
export function robotProblems(robot: RobotText, parts: string[]): Problem[] {
    const problems: Problem[] = [];
    const joints = new Map(robot.joints.map((joint) => [joint.name, joint]));
    const carrier = new Map<string, string>();

    for (const joint of robot.joints) {
        for (const name of joint.parts) {
            const found = parts.filter((part) => carries([name], part));

            if (!found.length) {
                problems.push({
                    line: joint.line,
                    message: `${joint.name}: there is no part called ${name}`,
                });
            }

            for (const part of found) {
                const other = carrier.get(part);

                if (other && other !== joint.name) {
                    problems.push({
                        line: joint.line,
                        message: `${joint.name}: ${part} is carried by ${other} already`,
                    });
                }

                carrier.set(part, joint.name);
            }
        }

        if (joint.on !== null && !joints.has(joint.on)) {
            problems.push({
                line: joint.line,
                message: `${joint.name}: there is no joint called ${joint.on}`,
            });
        }

        for (const name of joint.by) {
            if (!parts.includes(name)) {
                problems.push({
                    line: joint.line,
                    message: `${joint.name}: there is no part called ${name} to move it`,
                });
            }
        }

        // Up its chain, never back to itself
        const seen = new Set([joint.name]);

        for (
            let up = joint.on ? joints.get(joint.on) : undefined;
            up;
            up = up.on ? joints.get(up.on) : undefined
        ) {
            if (seen.has(up.name)) {
                problems.push({
                    line: joint.line,
                    message: `${joint.name}: its joints go round in a ring`,
                });
                break;
            }

            seen.add(up.name);
        }
    }

    for (const sensor of robot.sensors) {
        if (sensor.on !== null && !joints.has(sensor.on)) {
            problems.push({
                line: sensor.line,
                message: `${sensor.name}: there is no joint called ${sensor.on}`,
            });
        }
    }

    for (const tip of robot.tips) {
        if (tip.on !== null && !joints.has(tip.on)) {
            problems.push({
                line: tip.line,
                message: `${tip.name}: there is no joint called ${tip.on}`,
            });
        }
    }

    for (const move of robot.moves) {
        for (const track of move.tracks) {
            if (!joints.has(track.joint)) {
                problems.push({
                    line: move.line,
                    message: `${move.name}: there is no joint called ${track.joint}`,
                });
            }
        }
    }

    return problems;
}
