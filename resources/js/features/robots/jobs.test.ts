import { describe, expect, it } from 'vitest';
import { pose } from '@/features/animation/timeline';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import type { Step } from './autopilots';
import { balancer, sorter } from './autopilots';
import { buildBodies } from './bodies';
import { RobotWorld } from './physics';
import { rigOf } from './rig';
import { SAMPLES } from './samples';
import type { WorldKey } from './worlds';
import { WORLDS } from './worlds';

// The robots that do a job (#154), each seen doing it in the physics: an arm
// picks a block up and sets it down on another, four legs walk, two wheels
// keep a tall robot up, rollers and a pusher sort blocks by height.

async function robot(key: string, world: WorldKey) {
    const text = parseDesign(SAMPLES.find((each) => each.key === key)!.source);
    const worked = evaluateDesign(text);

    expect(text.problems).toEqual([]);

    const rig = rigOf(text, worked);
    const bodies = await buildBodies(rig, worked.parts);

    return RobotWorld.make(rig, bodies.parts, WORLDS[world]);
}

/** Run on for `seconds` in frames, as a page does, `each` before each frame. */
const run = (
    made: RobotWorld,
    seconds: number,
    each?: (time: number) => void,
) => {
    for (let frame = 0; frame < seconds * 60; frame++) {
        each?.(frame / 60);
        made.advance(1 / 60);
    }
};

/** A move played round and round from its start, `each` on each frame. */
const play = (
    made: RobotWorld,
    name: string,
    seconds: number,
    each?: (time: number) => void,
) => {
    const move = made.rig.moves.find((one) => one.name === name)!;
    run(made, seconds, (time) => {
        made.setJoints(pose(move.tracks, time % move.length));
        each?.(time);
    });
};

/** A program run as the example page runs it, frame by frame. */
const drive = (
    made: RobotWorld,
    step: Step,
    seconds: number,
    each?: (time: number) => void,
) =>
    run(made, seconds, (time) => {
        made.setJoints(step(made.sensors(), 1 / 60));
        each?.(time);
    });

describe('robots that do a job', () => {
    it('the arm picks the red block up by its grip, carries it and sets it down on the blue one', async () => {
        const arm = await robot('gripper', 'blocks');
        const [red, blue] = WORLDS.blocks.things;
        let felt = 0;
        let highest = 0;

        play(arm, 'stack', 10, (time) => {
            // Lowered round the block, its fingers closing: its palm feels it
            if (time > 2 && time < 2.4) {
                felt = Math.max(felt, arm.sensors().touch);
            }

            highest = Math.max(highest, arm.things()[0].p[2]);
        });

        const [x, y, z] = arm.things()[0].p;

        expect(felt).toBe(1);
        // Held by friction alone, lifted clear of the table: its middle was
        // 15 mm up, carried at 69
        expect(highest).toBeGreaterThan(0.06);
        // Set down on the blue block: its middle a block and a half up
        expect(z).toBeCloseTo(blue.size[2] + red.size[2] / 2, 2);
        expect(Math.hypot(x - blue.at[0], y - blue.at[1])).toBeLessThan(0.015);
        // The blue one stays where it was
        const [bx, by] = arm.things()[1].p;
        expect(Math.hypot(bx - blue.at[0], by - blue.at[1])).toBeLessThan(
            0.005,
        );

        // And back where they were when it is reset
        arm.reset();
        expect(arm.things()[0].p).toEqual(red.at.map(Math.fround));
        arm.dispose();
    }, 20000);

    it('the walker stands still, then walks ahead by its trot', async () => {
        const walker = await robot('walker', 'floor');

        run(walker, 1);
        const [sx, sy] = walker.placed().get('')!.p;

        // Standing on its eight servos, it doesn't creep
        expect(Math.hypot(sx, sy)).toBeLessThan(0.005);

        let leaned = 0;
        play(walker, 'walk', 5, () => {
            leaned = Math.max(leaned, Math.abs(walker.sensors().tilt));
        });
        const [x, y] = walker.placed().get('')!.p;
        const { heading } = walker.sensors();

        // About 2 to 3 cm a second, ahead, not round in a circle, still upright
        expect(x - sx).toBeGreaterThan(0.08);
        expect(Math.abs(y - sy)).toBeLessThan(0.05);
        expect(Math.abs(heading)).toBeLessThan(20);
        expect(leaned).toBeLessThan(15);
        walker.dispose();
    }, 20000);

    it('the balancer falls on its own, and its PID program keeps it up through a push', async () => {
        const fallen = await robot('balancer', 'floor');
        run(fallen, 1.5);

        expect(Math.abs(fallen.sensors().tilt)).toBeGreaterThan(45);
        fallen.dispose();

        const upright = await robot('balancer', 'floor');
        const step = balancer();
        let most = 0;

        drive(upright, step, 3, () => {
            most = Math.max(most, Math.abs(upright.sensors().tilt));
        });
        upright.push(0.4);
        drive(upright, step, 4, () => {
            most = Math.max(most, Math.abs(upright.sensors().tilt));
        });

        // Never further over than a few degrees, and still near home
        expect(most).toBeLessThan(15);
        expect(Math.abs(upright.sensors().tilt)).toBeLessThan(8);
        expect(Math.abs(upright.placed().get('')!.p[0])).toBeLessThan(0.15);
        upright.dispose();
    }, 20000);

    it('the conveyor carries the blocks to its eye; the pusher shoves the tall ones off the side, the short one rides off the end', async () => {
        const line = await robot('conveyor', 'sorting');
        let pushed = 0;

        drive(line, sorter(), 9, () => {
            pushed = Math.min(pushed, line.joints().pusher);
        });

        const [tall, short, tall2] = line.things().map((thing) => thing.p);

        expect(pushed).toBeLessThan(-80);
        expect(tall[1]).toBeLessThan(-0.04);
        expect(tall2[1]).toBeLessThan(-0.04);
        expect(short[0]).toBeGreaterThan(0.25);
        expect(Math.abs(short[1])).toBeLessThan(0.02);
        line.dispose();
    }, 20000);
});
