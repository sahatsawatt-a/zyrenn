// Programs to start from (#153), made for the robot at hand out of its own
// joints and sensors: a car with two line sensors follows a line, one with
// a distance sensor keeps off walls, anything with moves plays them, any
// sensor is printed. The same as the example page's small programs
// (autopilots.ts), as blocks.
import { gripsOf } from '../handDrive';
import { chainOf, reach } from '../ik';
import type { Rig, Vec3 } from '../rig';
import { restOf, sidesOf } from '../rig';
import type { World } from '../worlds';
import type { BlockState, Workspace } from './types';

export type ProgramExample = {
    key: string;
    label: string;
    blocks: Workspace;
};

let made = 0;
const id = (what: string) => `${what}_${(made++).toString(36)}`;

const number = (v: number) => ({
    block: { type: 'math_number', id: id('n'), fields: { NUM: v } },
});
const sensor = (name: string): BlockState => ({
    type: 'robot_sensor',
    id: id('sensor'),
    fields: { SENSOR: name },
});
const compare = (a: BlockState, op: string, b: number): BlockState => ({
    type: 'logic_compare',
    id: id('compare'),
    fields: { OP: op },
    inputs: { A: { block: a }, B: number(b) },
});
const both = (a: BlockState, b: BlockState): BlockState => ({
    type: 'logic_operation',
    id: id('and'),
    fields: { OP: 'AND' },
    inputs: { A: { block: a }, B: { block: b } },
});
const drive = (ahead: number, turn: number): BlockState => ({
    type: 'robot_drive',
    id: id('drive'),
    inputs: { AHEAD: number(ahead), TURN: number(turn) },
});
/** Blocks one under the next. */
const stack = (blocks: BlockState[]): BlockState | undefined =>
    blocks.reduceRight<BlockState | undefined>(
        (next, block) => (next ? { ...block, next: { block: next } } : block),
        undefined,
    );
const program = (body: BlockState[]): Workspace => ({
    blocks: {
        languageVersion: 0,
        blocks: [
            {
                type: 'robot_start',
                id: id('start'),
                x: 20,
                y: 20,
                ...(body.length ? { next: { block: stack(body)! } } : {}),
            },
        ],
    },
});
const setJoint = (name: string, value: number): BlockState => ({
    type: 'robot_joint',
    id: id('joint'),
    fields: { JOINT: name },
    inputs: { VALUE: number(value) },
});
const wait = (seconds: number): BlockState => ({
    type: 'robot_wait',
    id: id('wait'),
    inputs: { SECONDS: number(seconds) },
});
const tipTo = (tip: string, [x, y, z]: Vec3): BlockState => ({
    type: 'robot_tip',
    id: id('tip'),
    fields: { TIP: tip },
    inputs: { X: number(x), Y: number(y), Z: number(z) },
});
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Picking up the world's first block and setting it down on its second, by
 * the tip (#164): above it, down, close, up, across, down, open, up. The
 * places are the world's, in the design's units; a hand turned about its
 * own upright (a wrist) is turned square to the block first.
 */
function pickAndPlace(rig: Rig, world: World): BlockState[] | null {
    const tip = rig.tips[0];
    const grips = tip ? gripsOf(rig, tip) : [];
    const [from, onto] = world.things;

    if (!tip || !grips.length || !from || !onto || rig.base !== 'fixed') {
        return null;
    }

    const units = 1000 / (rig.mm || 1);
    const at = (thing: typeof from, z: number): Vec3 => [
        round1(thing.at[0] * units),
        round1(thing.at[1] * units),
        round1(z),
    ];
    const top = (thing: typeof from) =>
        (thing.at[2] + thing.size[2] / 2) * units;
    const high = from.size[2] * units * 0.4;
    // Clear of both, so what it carries passes over
    const above = (thing: typeof from) => top(thing) + 25 / (rig.mm || 1);
    const grasp = at(from, top(from) - from.size[2] * units + high);
    const setDown = at(onto, top(onto) + high);

    // The upright hinges that carry it: the last one is its wrist, turned back by what the others turned
    const chain = chainOf(rig, tip.on);
    const upright = chain.filter(
        (joint) => joint.kind === 'hinge' && joint.axis === 'z',
    );
    const wrist = upright.length >= 3 ? upright.at(-1)! : null;
    const square = (place: Vec3): BlockState[] => {
        if (!wrist) {
            return [];
        }

        const got = reach(rig, tip, place, restOf(rig));
        const turned = upright
            .slice(0, -1)
            .reduce((sum, joint) => sum + (got.values[joint.name] ?? 0), 0);

        return [setJoint(wrist.name, round1(-turned))];
    };
    const close = grips.map((grip) => setJoint(grip.name, grip.closed * 0.87));
    const open = grips.map((grip) => setJoint(grip.name, grip.open));

    return [
        ...open,
        tipTo(tip.name, at(from, above(from))),
        ...square(grasp),
        wait(1.2),
        tipTo(tip.name, grasp),
        wait(1),
        ...close,
        wait(0.8),
        tipTo(tip.name, at(from, above(from))),
        wait(1),
        tipTo(tip.name, at(onto, above(onto))),
        ...square(setDown),
        wait(1.5),
        tipTo(tip.name, setDown),
        wait(1),
        ...open,
        wait(0.8),
        tipTo(tip.name, at(onto, above(onto))),
    ];
}

const forever = (body: BlockState[]): BlockState => ({
    type: 'robot_forever',
    id: id('forever'),
    ...(body.length ? { inputs: { DO: { block: stack(body)! } } } : {}),
});

export function examplesFor(rig: Rig, world?: World): ProgramExample[] {
    const out: ProgramExample[] = [];
    const picking = world ? pickAndPlace(rig, world) : null;

    if (picking) {
        out.push({
            key: 'pick',
            label: 'Pick up and stack, by its tip',
            blocks: program(picking),
        });
    }
    const wheels = rig.joints.some((joint) => joint.kind === 'wheel');
    const { left, right } = sidesOf(rig);
    const lines = rig.sensors
        .filter((each) => each.kind === 'line')
        // Its left (+y) first
        .sort((a, b) => b.at[1] - a.at[1]);
    const distance = rig.sensors.find((each) => each.kind === 'distance');

    if (wheels && left.length && right.length && lines.length >= 2) {
        const [l, r] = [lines[0].name, lines[lines.length - 1].name];
        out.push({
            key: 'line',
            label: 'Follow a line',
            blocks: program([
                forever([
                    {
                        type: 'controls_if',
                        id: id('if'),
                        extraState: { elseIfCount: 1, hasElse: true },
                        inputs: {
                            IF0: {
                                block: both(
                                    compare(sensor(l), 'EQ', 1),
                                    compare(sensor(r), 'EQ', 0),
                                ),
                            },
                            DO0: { block: drive(0.3, 0.25) },
                            IF1: {
                                block: both(
                                    compare(sensor(r), 'EQ', 1),
                                    compare(sensor(l), 'EQ', 0),
                                ),
                            },
                            DO1: { block: drive(0.3, -0.25) },
                            ELSE: { block: drive(0.45, 0) },
                        },
                    },
                ]),
            ]),
        });
    }

    if (wheels && distance) {
        out.push({
            key: 'avoid',
            label: 'Keep off walls',
            blocks: program([
                forever([
                    {
                        type: 'controls_if',
                        id: id('if'),
                        extraState: { hasElse: true },
                        inputs: {
                            IF0: {
                                block: compare(sensor(distance.name), 'LT', 30),
                            },
                            DO0: { block: drive(0, 0.4) },
                            ELSE: { block: drive(0.6, 0) },
                        },
                    },
                ]),
            ]),
        });
    }

    if (rig.moves.length) {
        out.push({
            key: 'moves',
            label: 'Play its moves',
            blocks: program([
                forever([
                    ...rig.moves.map((move) => ({
                        type: 'robot_play',
                        id: id('play'),
                        fields: { MOVE: move.name },
                    })),
                    {
                        type: 'robot_wait',
                        id: id('wait'),
                        inputs: { SECONDS: number(1) },
                    },
                ]),
            ]),
        });
    }

    if (rig.sensors.length) {
        const first = rig.sensors[0].name;
        out.push({
            key: 'print',
            label: 'Say what it senses',
            blocks: program([
                forever([
                    {
                        type: 'robot_print',
                        id: id('print'),
                        inputs: {
                            TEXT: {
                                block: {
                                    type: 'text_join',
                                    id: id('join'),
                                    extraState: { itemCount: 2 },
                                    inputs: {
                                        ADD0: {
                                            block: {
                                                type: 'text',
                                                id: id('text'),
                                                fields: { TEXT: `${first}: ` },
                                            },
                                        },
                                        ADD1: { block: sensor(first) },
                                    },
                                },
                            },
                        },
                    },
                    {
                        type: 'robot_wait',
                        id: id('wait'),
                        inputs: { SECONDS: number(0.5) },
                    },
                ]),
            ]),
        });
    }

    return out;
}
