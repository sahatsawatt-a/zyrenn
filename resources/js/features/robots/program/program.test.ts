import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { buildBodies } from '../bodies';
import { RobotWorld } from '../physics';
import { chainOf, reach } from '../ik';
import { driveOf, restOf, rigOf } from '../rig';
import { SAMPLES } from '../samples';
import type { WorldKey } from '../worlds';
import { WORLDS, distanceToLine } from '../worlds';
import { compileProgram } from './compile';
import { examplesFor } from './examples';
import type { Actor } from './run';
import { Runner } from './run';
import type { BlockState, Workspace } from './types';
import { blockCount } from './types';

// A robot's program as blocks (#153): read without Blockly, stepped a little
// each frame, and -- the ticket's test -- a line follower made of blocks
// drives the car from real parts round the taped track.

const rigFor = (key: string) => {
    const text = parseDesign(SAMPLES.find((each) => each.key === key)!.source);
    const worked = evaluateDesign(text);

    return { rig: rigOf(text, worked), worked };
};

async function world(key: string, at: WorldKey) {
    const { rig, worked } = rigFor(key);
    const bodies = await buildBodies(rig, worked.parts);

    return RobotWorld.make(rig, bodies.parts, WORLDS[at]);
}

/** A robot in a test: what a program sets, kept; what it reads, given. */
const pretend = (readings: Record<string, number> = {}) => {
    const done: string[] = [];
    const actor: Actor = {
        read: (name) => readings[name] ?? 0,
        setJoint: (name, value) => done.push(`${name}=${value}`),
        drive: (ahead, turn) => done.push(`drive ${ahead} ${turn}`),
        play: (name) => (done.push(`play ${name}`), 2),
        print: (line) => done.push(`print ${line}`),
    };

    return { actor, done };
};

let ids = 0;
const b = (
    type: string,
    fields: Record<string, unknown> = {},
    inputs: Record<string, BlockState> = {},
    next?: BlockState,
): BlockState => ({
    type,
    id: `${type}-${ids++}`,
    fields,
    inputs: Object.fromEntries(
        Object.entries(inputs).map(([name, block]) => [name, { block }]),
    ),
    ...(next ? { next: { block: next } } : {}),
});
const n = (v: number) => b('math_number', { NUM: v });
const started = (first: BlockState, vars: Workspace['variables'] = []) => ({
    blocks: {
        languageVersion: 0,
        blocks: [{ ...b('robot_start'), next: { block: first } }],
    },
    variables: vars,
});

describe('a program read from its blocks', () => {
    it('moves a tip to a place worked out as it runs (#164)', () => {
        const asked: string[] = [];
        const program = compileProgram(
            started(
                b(
                    'robot_tip',
                    { TIP: 'hand' },
                    {
                        X: n(100),
                        Y: b(
                            'math_arithmetic',
                            { OP: 'ADD' },
                            { A: n(30), B: n(40) },
                        ),
                        Z: n(30),
                    },
                ),
            ),
            { joints: [], sensors: [], moves: [], tips: ['hand'] },
        );

        expect(program.problems).toEqual([]);
        new Runner(program, {
            ...pretend().actor,
            reach: (tip, at) => asked.push(`${tip} ${at.join(',')}`),
        }).step(0.1);
        expect(asked).toEqual(['hand 100,70,30']);

        expect(
            compileProgram(
                started(
                    b(
                        'robot_tip',
                        { TIP: 'claw' },
                        { X: n(0), Y: n(0), Z: n(0) },
                    ),
                ),
                {
                    joints: [],
                    sensors: [],
                    moves: [],
                    tips: ['hand'],
                },
            ).problems,
        ).toEqual(['It has no tip called “claw”.']);
    });

    it('runs only what hangs under "when it starts", and says so when nothing does', () => {
        expect(compileProgram({}).problems).toEqual([
            'Put blocks under “when it starts” to run them.',
        ]);

        const loose: Workspace = {
            blocks: {
                blocks: [
                    b('robot_print', {}, { TEXT: n(1) }),
                    b('robot_start'),
                ],
            },
        };

        expect(compileProgram(loose).body).toEqual([]);
        expect(compileProgram(loose).started).toBe(true);
    });

    it('names a sensor, joint or move the design hasn’t', () => {
        const { problems } = compileProgram(
            started(b('robot_joint', { JOINT: 'elbow' }, { VALUE: n(1) })),
            { joints: ['left'], sensors: [], moves: [] },
        );

        expect(problems).toEqual(['It has no joint called “elbow”.']);
    });

    it('counts its blocks for the design’s summary', () => {
        expect(blockCount(examplesFor(rigFor('real_car').rig)[0].blocks)).toBe(
            26,
        );
    });
});

describe('a program stepped on the robot', () => {
    it('does if / else if / else, repeats, variables and prints', () => {
        const { actor, done } = pretend({ sonar: 12 });
        const program = started(
            b(
                'variables_set',
                { VAR: { id: 'v1' } },
                { VALUE: n(0) },
                b(
                    'controls_repeat_ext',
                    {},
                    {
                        TIMES: n(3),
                        DO: b(
                            'math_change',
                            { VAR: { id: 'v1' } },
                            { DELTA: n(2) },
                        ),
                    },
                    b(
                        'controls_if',
                        {},
                        {
                            IF0: b(
                                'logic_compare',
                                { OP: 'GT' },
                                {
                                    A: b('robot_sensor', { SENSOR: 'sonar' }),
                                    B: n(30),
                                },
                            ),
                            DO0: b(
                                'robot_print',
                                {},
                                { TEXT: b('text', { TEXT: 'far' }) },
                            ),
                            IF1: b(
                                'logic_compare',
                                { OP: 'LT' },
                                {
                                    A: b('robot_sensor', { SENSOR: 'sonar' }),
                                    B: n(20),
                                },
                            ),
                            DO1: b(
                                'robot_print',
                                {},
                                {
                                    TEXT: b(
                                        'text_join',
                                        {},
                                        {
                                            ADD0: b('text', {
                                                TEXT: 'near, count ',
                                            }),
                                            ADD1: b('variables_get', {
                                                VAR: { id: 'v1' },
                                            }),
                                        },
                                    ),
                                },
                            ),
                            ELSE: b(
                                'robot_print',
                                {},
                                { TEXT: b('text', { TEXT: 'between' }) },
                            ),
                        },
                    ),
                ),
            ),
            [{ name: 'count', id: 'v1' }],
        );
        const ifBlock =
            program.blocks.blocks[0].next!.block!.next!.block!.next!.block!;
        ifBlock.extraState = { elseIfCount: 1, hasElse: true };
        ifBlock.inputs!.DO1.block!.inputs!.TEXT.block!.extraState = {
            itemCount: 2,
        };

        const runner = new Runner(compileProgram(program), actor);
        runner.step(1 / 60);

        expect(done).toEqual(['print near, count 6']);
        expect(runner.done).toBe(true);
    });

    it('waits by the robot’s time, and a played move holds it till it ends', () => {
        const { actor, done } = pretend();
        const program = started(
            b(
                'robot_drive',
                {},
                { AHEAD: n(0.5), TURN: n(0) },
                b(
                    'robot_wait',
                    {},
                    { SECONDS: n(1) },
                    b('robot_play', { MOVE: 'wave' }, {}, b('robot_stop')),
                ),
            ),
        );
        const runner = new Runner(compileProgram(program), actor);

        runner.step(0);
        expect(done).toEqual(['drive 0.5 0']);
        expect(runner.current).toBe(
            program.blocks.blocks[0].next!.block!.next!.block!.id,
        );

        for (let t = 0; t < 0.9; t += 0.1) {
            runner.step(0.1);
        }

        expect(done).toEqual(['drive 0.5 0']);
        runner.step(0.2);
        expect(done).toEqual(['drive 0.5 0', 'play wave']);
        runner.step(1.5);
        expect(done).toHaveLength(2);
        runner.step(0.6);
        expect(done).toEqual(['drive 0.5 0', 'play wave', 'drive 0 0']);
        expect(runner.done).toBe(true);
    });

    it('a loop with no wait in it can’t hold the page up: it stops at its budget each frame', () => {
        const { actor, done } = pretend();
        const program = started(
            b(
                'robot_forever',
                {},
                {
                    DO: b(
                        'math_change',
                        { VAR: { id: 'v1' } },
                        { DELTA: n(1) },
                    ),
                },
            ),
            [{ name: 'x', id: 'v1' }],
        );
        const runner = new Runner(compileProgram(program), actor, 500);
        const began = performance.now();
        runner.step(1 / 60);
        runner.step(1 / 60);

        expect(performance.now() - began).toBeLessThan(50);
        // Two steps a turn: the change and the jump back
        expect(runner.variable('x')).toBe(500);
        expect(runner.done).toBe(false);
        expect(done).toEqual([]);
    });

    it('a wait of nothing still lets the frame go by', () => {
        const { actor } = pretend();
        const program = started(
            b(
                'robot_forever',
                {},
                {
                    DO: b(
                        'math_change',
                        { VAR: { id: 'v1' } },
                        { DELTA: n(1) },
                        b('robot_wait', {}, { SECONDS: n(0) }),
                    ),
                },
            ),
            [{ name: 'x', id: 'v1' }],
        );
        const runner = new Runner(compileProgram(program), actor);
        runner.step(1 / 60);
        runner.step(1 / 60);

        expect(runner.variable('x')).toBe(2);
    });

    it('works out maths and logic as the blocks say', () => {
        const { actor, done } = pretend();
        const say = (e: BlockState, next?: BlockState) =>
            b('robot_print', {}, { TEXT: e }, next);
        const program = started(
            say(
                b('math_arithmetic', { OP: 'POWER' }, { A: n(2), B: n(10) }),
                say(
                    b('math_single', { OP: 'ROOT' }, { NUM: n(16) }),
                    say(
                        b('math_round', { OP: 'ROUNDDOWN' }, { NUM: n(2.7) }),
                        say(
                            b(
                                'math_modulo',
                                {},
                                { DIVIDEND: n(7), DIVISOR: n(3) },
                            ),
                            say(
                                b(
                                    'math_constrain',
                                    {},
                                    { VALUE: n(12), LOW: n(0), HIGH: n(10) },
                                ),
                                say(
                                    b(
                                        'logic_operation',
                                        { OP: 'OR' },
                                        {
                                            A: b('logic_boolean', {
                                                BOOL: 'FALSE',
                                            }),
                                            B: b(
                                                'logic_negate',
                                                {},
                                                {
                                                    BOOL: b('logic_boolean', {
                                                        BOOL: 'FALSE',
                                                    }),
                                                },
                                            ),
                                        },
                                    ),
                                    say(
                                        b(
                                            'math_arithmetic',
                                            { OP: 'DIVIDE' },
                                            { A: n(1), B: n(0) },
                                        ),
                                        say(
                                            b(
                                                'math_arithmetic',
                                                { OP: 'ADD' },
                                                { A: n(0.1), B: n(0.2) },
                                            ),
                                        ),
                                    ),
                                ),
                            ),
                        ),
                    ),
                ),
            ),
        );
        new Runner(compileProgram(program), actor).step(0);

        expect(done.map((line) => line.replace('print ', ''))).toEqual([
            '1024',
            '4',
            '2',
            '1',
            '10',
            '1',
            '0',
            '0.3',
        ]);
    });
});

describe('a line follower made of blocks', () => {
    it('drives the car from real parts round the taped track', async () => {
        const car = await world('real_car', 'track');
        const example = examplesFor(car.rig).find(
            (each) => each.key === 'line',
        )!;
        const compiled = compileProgram(example.blocks, {
            joints: car.rig.joints.map((joint) => joint.name),
            sensors: car.rig.sensors.map((sensor) => sensor.name),
            moves: car.rig.moves.map((move) => move.name),
        });

        expect(compiled.problems).toEqual([]);

        const runner = new Runner(compiled, {
            read: (name) => car.sensors()[name] ?? 0,
            setJoint: (name, value) => car.setJoints({ [name]: value }),
            drive: (ahead, turn) =>
                car.setJoints(driveOf(car.rig, ahead, turn)),
            play: () => 0,
            print: () => {},
        });
        const line = WORLDS.track.line!.points;
        let farthest = 0;
        let travelled = 0;
        let [lastX, lastY] = car.placed().get('')!.p;

        for (let t = 0; t < 8; t += 1 / 60) {
            runner.step(1 / 60);
            car.advance(1 / 60);
            const [x, y] = car.placed().get('')!.p;
            travelled += Math.hypot(x - lastX, y - lastY);
            [lastX, lastY] = [x, y];
            farthest = Math.max(farthest, distanceToLine(line, x, y));
        }

        expect(travelled).toBeGreaterThan(2);
        expect(farthest).toBeLessThan(0.08);
        car.dispose();
    }, 30000);
});

describe('picking up and stacking by its tip (#164)', () => {
    it('the pick-and-place arm sets the red block down on the blue one, by tip places alone', async () => {
        const arm = await world('gripper', 'blocks');
        const example = examplesFor(arm.rig, WORLDS.blocks).find(
            (each) => each.key === 'pick',
        )!;
        const compiled = compileProgram(example.blocks, {
            joints: arm.rig.joints.map((joint) => joint.name),
            sensors: [],
            moves: [],
            tips: arm.rig.tips.map((tip) => tip.name),
        });

        expect(compiled.problems).toEqual([]);

        // What it was set to, as the page keeps it: a tip reached from there
        let set: Record<string, number> = restOf(arm.rig);
        const runner = new Runner(compiled, {
            read: () => 0,
            setJoint: (name, value) => {
                set = { ...set, [name]: value };
                arm.setJoints({ [name]: value });
            },
            reach: (name, at) => {
                const tip = arm.rig.tips.find((each) => each.name === name)!;
                const got = reach(arm.rig, tip, at, set);
                const moved = Object.fromEntries(
                    chainOf(arm.rig, tip.on).map((joint) => [
                        joint.name,
                        got.values[joint.name],
                    ]),
                );
                set = { ...set, ...moved };
                arm.setJoints(moved);
            },
            drive: () => {},
            play: () => 0,
            print: () => {},
        });
        const [, blue] = WORLDS.blocks.things;
        const red = WORLDS.blocks.things[0];
        let highest = 0;

        for (let frame = 0; frame < 16 * 60; frame++) {
            runner.step(1 / 60);
            arm.advance(1 / 60);
            highest = Math.max(highest, arm.things()[0].p[2]);
        }

        const [x, y, z] = arm.things()[0].p;

        // Lifted clear, then set down on the blue block, a block and a half up
        expect(highest).toBeGreaterThan(blue.size[2] + red.size[2] / 2 + 0.005);
        expect(z).toBeCloseTo(blue.size[2] + red.size[2] / 2, 2);
        expect(Math.hypot(x - blue.at[0], y - blue.at[1])).toBeLessThan(0.015);
    }, 60000);
});
