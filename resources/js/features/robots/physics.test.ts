import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { buildBodies } from './bodies';
import { poseBodies, poseSensors } from './kinematics';
import { RobotWorld } from './physics';
import { driveOf, rigOf } from './rig';
import { SAMPLES } from './samples';
import type { WorldKey } from './worlds';
import { WORLDS } from './worlds';

const sample = (key: string) =>
    SAMPLES.find((each) => each.key === key)!.source;

async function robot(source: string, world: WorldKey = 'floor') {
    const text = parseDesign(source);
    const worked = evaluateDesign(text);

    expect(text.problems).toEqual([]);

    const rig = rigOf(text, worked);
    const bodies = await buildBodies(rig, worked.parts);

    return RobotWorld.make(rig, bodies.parts, WORLDS[world]);
}

/** Run it on for `seconds`, in frames as a page would. */
const run = (made: RobotWorld, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
        made.advance(1 / 60);
    }
};

describe('a robot arm', () => {
    it('reads its joints, bodies and moves from the text', () => {
        const text = parseDesign(sample('arm'));
        const rig = rigOf(text, evaluateDesign(text));

        expect(rig.joints.map((joint) => [joint.name, joint.parent])).toEqual([
            ['shoulder', null],
            ['elbow', 'shoulder'],
        ]);
        expect(rig.joints[1].at).toEqual([0, 0, 122]);
        expect(rig.bodies.map((body) => body.parts)).toEqual([
            ['foot', 'shoulder_servo'],
            ['shoulder_horn', 'upper', 'elbow_servo'],
            ['fore', 'claw'],
        ]);
        expect(rig.moves[0]).toMatchObject({ name: 'wave', length: 3 });
    });

    it('is posed by its joints: the elbow rides on the shoulder', () => {
        const text = parseDesign(sample('arm'));
        const rig = rigOf(text, evaluateDesign(text));
        const placed = poseBodies(rig, { shoulder: 90, elbow: 0 });
        // The claw's tip, straight up, turned with the shoulder about z
        const tip = [10, 0, 200];
        const elbow = placed.get('elbow')!.elements;
        const x =
            elbow[0] * tip[0] +
            elbow[4] * tip[1] +
            elbow[8] * tip[2] +
            elbow[12];
        const y =
            elbow[1] * tip[0] +
            elbow[5] * tip[1] +
            elbow[9] * tip[2] +
            elbow[13];

        expect(x).toBeCloseTo(0, 5);
        expect(y).toBeCloseTo(10, 5);
    });

    it('holds an angle against gravity with its servos, and gets there at a servo’s speed', async () => {
        const arm = await robot(sample('arm'));
        arm.setJoints({ shoulder: 30, elbow: 45 });
        run(arm, 0.04);
        // 45° at 600° a second is not there yet after 40 ms
        expect(arm.joints().elbow).toBeLessThan(35);
        run(arm, 1.5);

        expect(arm.joints().shoulder).toBeCloseTo(30, 0);
        expect(Math.abs(arm.joints().elbow - 45)).toBeLessThan(2);
        arm.dispose();
    });

    it('a servo too weak for what it holds sags', async () => {
        // The same arm with its forearm a heavy block and a weak servo:
        // 0.12 kg·cm is needed to hold it at 45°, it has 0.02
        const heavy = sample('arm')
            .replace('fore: box 10, 10, 60', 'fore: box 40, 40, 60')
            .replace('on shoulder', 'on shoulder torque 0.02');
        const arm = await robot(heavy);
        arm.setJoints({ elbow: 45 });
        run(arm, 2);

        expect(arm.joints().elbow).toBeGreaterThan(60);
        arm.dispose();
    });
});

describe('a two-wheel car', () => {
    it('drives ahead on its wheels, and turns', async () => {
        const car = await robot(sample('car'));
        const start = car.placed().get('')!.p;
        car.setJoints(driveOf(car.rig, 1, 0));
        run(car, 1);
        const ahead = car.placed().get('')!.p;

        // About 200 turns a minute on 65 mm wheels: 0.68 m a second at most
        expect(ahead[0] - start[0]).toBeGreaterThan(0.3);
        expect(Math.abs(ahead[1] - start[1])).toBeLessThan(0.05);
        expect(car.joints().left).toBeGreaterThan(0.7);

        car.setJoints(driveOf(car.rig, 0, 0.3));
        run(car, 0.2);
        const [x, y, z, w] = car.placed().get('')!.q;
        const heading = Math.atan2(
            2 * (w * z + x * y),
            1 - 2 * (y * y + z * z),
        );

        // Left, and not round past a half turn
        expect(heading).toBeGreaterThan(0.3);
        expect(heading).toBeLessThan(2);
        car.dispose();
    });

    it('sees a wall coming with its sonar, and is stopped by it', async () => {
        const car = await robot(sample('car'), 'box');
        const far = car.sensors().sonar;

        // From the middle of a 2 m box, the wall is a metre ahead, less the
        // sonar's place 72 mm ahead of the middle
        expect(far).toBeGreaterThan(85);
        expect(far).toBeLessThan(95);

        car.setJoints(driveOf(car.rig, 1, 0));
        run(car, 3);

        expect(car.sensors().sonar).toBeLessThan(10);
        // Pressed against the wall, not through it
        expect(car.placed().get('')!.p[0]).toBeLessThan(1);
        car.dispose();
    });

    it('feels the line under it on the track', async () => {
        const car = await robot(sample('car'), 'track');
        // Set down on the line, which runs between its two line sensors
        const { line_l, line_r } = car.sensors();

        expect([line_l, line_r]).toEqual([0, 0]);

        // Moved left a little, the right sensor is over the line
        for (const body of car.bodies.values()) {
            const p = body.translation();
            body.setTranslation({ x: p.x, y: p.y + 0.012, z: p.z }, true);
        }

        expect(car.sensors().line_r).toBe(1);
        car.dispose();
    });
});

describe('what a robot senses of itself, and blocks that move (#154)', () => {
    // The sample car with an IMU and an encoder on its left wheel
    const imu = `${sample('car')}imu: sensor tilt
compass: sensor heading
turns: sensor angle on left
`;

    it('reads its heading as it turns, and how far a wheel has turned', async () => {
        const car = await robot(imu);

        // Level, facing +x, its wheels not turned yet
        const start = car.sensors();
        expect(Math.abs(start.imu)).toBeLessThan(0.5);
        expect(Math.abs(start.compass)).toBeLessThan(0.5);
        expect(Math.abs(start.turns)).toBeLessThan(1);

        car.setJoints(driveOf(car.rig, 1, 0));
        run(car, 0.5);
        const ahead = car.placed().get('')!.p[0];
        const turns = car.sensors().turns;

        // Rolled ahead on a 65 mm wheel: a degree turned is 0.57 mm
        expect(turns).toBeGreaterThan(100);
        expect(((turns * Math.PI) / 180) * 0.0325).toBeCloseTo(ahead, 1);

        car.setJoints(driveOf(car.rig, 0, 0.3));
        run(car, 0.2);

        // Left is anticlockwise seen from above: +
        expect(car.sensors().compass).toBeGreaterThan(15);
        expect(Math.abs(car.sensors().imu)).toBeLessThan(2);
        car.dispose();
    });

    it('leans back driving up the ramp: its tilt is - nose up', async () => {
        const text = parseDesign(imu);
        const worked = evaluateDesign(text);
        const rig = rigOf(text, worked);
        const bodies = await buildBodies(rig, worked.parts);
        // Facing up the ramp from just before its foot
        const car = await RobotWorld.make(rig, bodies.parts, {
            ...WORLDS.blocks,
            start: { x: -0.4, y: -0.4, heading: 0 },
        });
        car.setJoints(driveOf(rig, 0.6, 0));
        run(car, 1);

        expect(car.sensors().imu).toBeLessThan(-7);
        expect(car.sensors().imu).toBeGreaterThan(-13);
        car.dispose();
    });

    it('pushes blocks in its way, and they go back when it is reset', async () => {
        const car = await robot(sample('car'), 'blocks');
        const [, , , big] = WORLDS.blocks.things;
        car.setJoints(driveOf(car.rig, 1, 0));
        run(car, 2.5);

        expect(car.things()[3].p[0]).toBeGreaterThan(big.at[0] + 0.03);

        car.reset();
        expect(car.things()[3].p).toEqual(big.at.map(Math.fround));
        car.dispose();
    });

    it('posed by its joints alone, it reads a joint’s angle and a body’s lean', () => {
        const text =
            parseDesign(`${sample('arm')}upper_angle: sensor angle on shoulder
fore_tilt: sensor tilt on elbow
`);
        const rig = rigOf(text, evaluateDesign(text));
        const values = { shoulder: 30, elbow: 40 };
        const read = poseSensors(rig, poseBodies(rig, values), values);

        // The forearm, turned 40° about y, leans forward: nose down
        expect(read).toEqual({ upper_angle: 30, fore_tilt: 40 });
    });
});
