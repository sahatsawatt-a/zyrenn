// The robot challenges shown on /demo/robots (#165): once round the line,
// stop short of the wall, and stack a block -- each a robot from the
// examples, a world, a goal and the blocks it may use.
//
// Only what each is: a note's challenge block lists them without the 3D,
// the physics or the design language. A program that does each is in
// answers.ts.
import type { Challenge } from './challenge';
import { SAMPLES } from './samples';

export const sample = (key: string) =>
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
