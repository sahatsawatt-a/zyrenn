import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { blockTypes, notAllowed, Trial } from './challenge';
import answers from '../../../../tests/fixtures/robot-answers.json';
import { ANSWERS } from './answers';
import { CHALLENGES } from './challenges';
import { examplesFor } from './program/examples';
import type { BlockState, Workspace } from './program/types';
import { rigOf } from './rig';
import { WORLDS } from './worlds';

// Robot challenges (#165): a program run in the physics, judged as it goes,
// to a pass or a fail, a share of the marks and what happened in a line.

const challenge = (key: string) => CHALLENGES.find((each) => each.key === key)!;
const rigOf_ = (source: string) => {
    const text = parseDesign(source);

    return rigOf(text, evaluateDesign(text));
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
const program = (first: BlockState): Workspace => ({
    blocks: {
        languageVersion: 0,
        blocks: [{ ...b('robot_start'), next: { block: first } }],
    },
});
const forever = (body: BlockState) => b('robot_forever', {}, { DO: body });
const drive = (ahead: number, turn = 0) =>
    b('robot_drive', {}, { AHEAD: n(ahead), TURN: n(turn) });

const run = async (key: string, blocks: Workspace) => {
    const trial = await Trial.make(challenge(key), blocks);
    const outcome = trial.run();
    trial.dispose();

    return outcome;
};

describe('robot challenges', () => {
    it('passes a line follower once round the loop, and fails a car driving straight off it', async () => {
        const lap = challenge('lap');
        const follower = examplesFor(rigOf_(lap.robot)).find(
            (each) => each.key === 'line',
        )!.blocks;

        const good = await run('lap', follower);
        expect(good.passed, good.story).toBe(true);
        expect(good.score).toBe(1);
        expect(good.story).toMatch(/^Once round the line in \d+\.\d s\.$/);

        const straight = await run('lap', program(forever(drive(0.5))));
        expect(straight.passed).toBe(false);
        expect(straight.story).toMatch(
            /^It left the line at \d+\.\d s, \d+% of the way round\.$/,
        );
        expect(straight.score).toBeLessThan(0.5);
    }, 120000);

    it('passes a car that slows and stops near the wall, and fails one that drives into it', async () => {
        const careful = program(
            forever(
                b(
                    'controls_if',
                    {},
                    {
                        IF0: b(
                            'logic_compare',
                            { OP: 'LT' },
                            {
                                A: b('robot_sensor', { SENSOR: 'sonar' }),
                                B: n(6),
                            },
                        ),
                        DO0: b('robot_stop'),
                    },
                ),
            ),
        );
        // Else drive slowly: an if with an else
        const ifElse =
            careful.blocks!.blocks![0].next!.block!.inputs!.DO.block!;
        ifElse.extraState = { hasElse: true };
        ifElse.inputs!.ELSE = { block: drive(0.35) };

        const good = await run('stop', careful);
        expect(good.passed, good.story).toBe(true);
        expect(good.story).toMatch(
            /^Stopped \d+\.\d cm from the wall at \d+\.\d s\.$/,
        );

        const reckless = await run('stop', program(forever(drive(0.6))));
        expect(reckless.passed).toBe(false);
        expect(reckless.score).toBe(0);
        expect(reckless.story).toMatch(/^It touched the wall at \d+\.\d s\.$/);
    }, 120000);

    it('passes the pick-and-place arm stacking by tip places, and half-marks one that never sets it down', async () => {
        const stack = challenge('stack');
        const pick = examplesFor(rigOf_(stack.robot), WORLDS.blocks).find(
            (each) => each.key === 'pick',
        )!.blocks;

        expect(notAllowed(stack, pick)).toEqual([]);
        const good = await run('stack', pick);
        expect(good.passed, good.story).toBe(true);
        expect(good.story).toMatch(
            /^The red block sat on the blue block at \d+\.\d s\.$/,
        );

        const never = await run(
            'stack',
            program(b('robot_wait', {}, { SECONDS: n(1) })),
        );
        expect(never.passed).toBe(false);
        expect(never.story).toBe('It never picked the red block up.');
    }, 180000);

    it('refuses a block the challenge doesn’t allow, before anything runs', async () => {
        const blocks = program(drive(1));

        expect(blockTypes(blocks)).toEqual([
            'robot_start',
            'robot_drive',
            'math_number',
        ]);
        const refused = await run('stack', blocks);
        expect(refused).toEqual({
            passed: false,
            score: 0,
            story: "It uses a block this challenge doesn't allow: robot_drive.",
            at: 0,
        });
    });

    // The program the exercise suite hands in for the stop challenge
    // (tests/e2e/exercise-robot.mjs), kept as it is made here
    it('keeps the fixture of the stop challenge’s answer as it is made', () => {
        expect(JSON.parse(JSON.stringify(ANSWERS.stop()))).toEqual(
            answers.stop,
        );
    });
});
