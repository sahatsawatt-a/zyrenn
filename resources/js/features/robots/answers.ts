// A program that does each robot challenge (challenges.ts): shown on
// /demo/robots, never in an exercise. Apart from the challenges themselves,
// for it needs the design language and each robot's rig.
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { sample } from './challenges';
import { examplesFor } from './program/examples';
import type { BlockState, Workspace } from './program/types';
import { rigOf } from './rig';
import { WORLDS } from './worlds';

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
