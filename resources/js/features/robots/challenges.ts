// The robot challenges shown on /demo/robots (#165): once round the line,
// stop short of the wall, and stack a block -- each a robot from the
// examples, a world, a goal and the blocks it may use.
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import type { Challenge } from './challenge';
import { examplesFor } from './program/examples';
import type { BlockState, Workspace } from './program/types';
import { rigOf } from './rig';
import { SAMPLES } from './samples';
import { WORLDS } from './worlds';

const sample = (key: string) =>
    SAMPLES.find((each) => each.key === key)!.source;

/** Blocks for a car: drive, read, decide, repeat, wait. */
const CAR_BLOCKS = [
    'robot_forever',
    'robot_wait',
    'robot_drive',
    'robot_stop',
    'robot_sensor',
    'robot_print',
    'robot_time',
    'controls_if',
    'controls_repeat_ext',
    'controls_whileUntil',
    'logic_compare',
    'logic_operation',
    'logic_negate',
    'logic_boolean',
    'math_arithmetic',
    'variables_get',
    'variables_set',
];

const rigFor = (key: string) => {
    const text = parseDesign(sample(key));

    return rigOf(text, evaluateDesign(text));
};

let made = 0;
const block = (
    type: string,
    fields: Record<string, unknown> = {},
    inputs: Record<string, BlockState> = {},
): BlockState => ({
    type,
    id: `answer_${type}_${made++}`,
    fields,
    inputs: Object.fromEntries(
        Object.entries(inputs).map(([name, each]) => [name, { block: each }]),
    ),
});
const number = (NUM: number) => block('math_number', { NUM });

/** Stopping short: drive slowly while the sonar reads more than 6 cm, else stop. */
function stopAnswer(): Workspace {
    const choose = block(
        'controls_if',
        {},
        {
            IF0: block(
                'logic_compare',
                { OP: 'LT' },
                { A: block('robot_sensor', { SENSOR: 'sonar' }), B: number(6) },
            ),
            DO0: block('robot_stop'),
            ELSE: block(
                'robot_drive',
                {},
                { AHEAD: number(0.35), TURN: number(0) },
            ),
        },
    );
    choose.extraState = { hasElse: true };

    return {
        blocks: {
            languageVersion: 0,
            blocks: [
                {
                    ...block('robot_start'),
                    x: 20,
                    y: 20,
                    next: { block: block('robot_forever', {}, { DO: choose }) },
                },
            ],
        },
    };
}

/** A program that does it: shown on the examples page, never in an exercise. */
export const ANSWERS: Record<string, () => Workspace> = {
    lap: () =>
        examplesFor(rigFor('real_car')).find((each) => each.key === 'line')!
            .blocks,
    stop: stopAnswer,
    stack: () =>
        examplesFor(rigFor('gripper'), WORLDS.blocks).find(
            (each) => each.key === 'pick',
        )!.blocks,
};

export const CHALLENGES: (Challenge & { key: string })[] = [
    {
        key: 'lap',
        title: 'Once round the line',
        task: 'Drive the car once round the taped loop within 30 s, never leaving the line for more than a moment. Its two line sensors say when they are over the tape.',
        robot: sample('real_car'),
        world: 'track',
        goal: { kind: 'lap' },
        seconds: 30,
        blocks: CAR_BLOCKS,
    },
    {
        key: 'stop',
        title: 'Stop short of the wall',
        task: 'Drive at the wall and stop no more than 5 cm from it, without touching it. The sonar says how far the wall is, in cm.',
        robot: sample('real_car'),
        world: 'box',
        goal: { kind: 'stop', within: 5 },
        seconds: 20,
        blocks: CAR_BLOCKS,
    },
    {
        key: 'stack',
        title: 'Stack the red block',
        task: 'Pick the red block up and set it down on the blue one, by moving the hand to places: "move hand to x y z", and the fingers with their joints.',
        robot: sample('gripper'),
        world: 'blocks',
        goal: { kind: 'stack', top: 0, on: 1 },
        seconds: 30,
        blocks: [
            'robot_tip',
            'robot_joint',
            'robot_wait',
            'robot_sensor',
            'controls_repeat_ext',
            'math_arithmetic',
        ],
    },
];
