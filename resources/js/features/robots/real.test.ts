import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { followLine } from './autopilots';
import { buildBodies } from './bodies';
import { RobotWorld } from './physics';
import { driveOf, rigOf } from './rig';
import { SAMPLES } from './samples';
import type { WorldKey } from './worlds';
import { WORLDS, distanceToLine } from './worlds';

// The robots built from the Parts library's real parts (#150): servos,
// TT motors and their wheels, a ball caster, an Uno, AA cells, an HC-SR04
async function robot(key: string, world: WorldKey) {
    const text = parseDesign(SAMPLES.find((each) => each.key === key)!.source);
    const worked = evaluateDesign(text);

    expect(text.problems).toEqual([]);

    const rig = rigOf(text, worked);
    const bodies = await buildBodies(rig, worked.parts);

    return RobotWorld.make(rig, bodies.parts, WORLDS[world]);
}

const run = (made: RobotWorld, seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
        each?.();
        made.advance(1 / 60);
    }
};

// Each car builds a whole Uno: given room on a busy machine
describe('robots from real parts', () => {
    it('the SCARA arm turns to where its servos are set', async () => {
        const arm = await robot('real_arm', 'floor');
        arm.setJoints({ shoulder: 40, elbow: -70 });
        run(arm, 1.5);

        expect(arm.joints().shoulder).toBeCloseTo(40, 0);
        expect(arm.joints().elbow).toBeCloseTo(-70, 0);
        arm.dispose();
    });

    it('the car drives on its TT motors, rolls on its ball caster, and its HC-SR04 sees the wall', async () => {
        const car = await robot('real_car', 'box');

        expect(car.sensors().sonar).toBeGreaterThan(85);

        car.setJoints(driveOf(car.rig, 1, 0));
        run(car, 1);

        expect(car.placed().get('')!.p[0]).toBeGreaterThan(0.3);
        expect(car.sensors().sonar).toBeLessThan(50);
        car.dispose();
    }, 15000);

    it('the car follows the taped line by its two line sensors', async () => {
        const car = await robot('real_car', 'track');
        const line = WORLDS.track.line!.points;
        let farthest = 0;

        run(car, 8, () => {
            car.setJoints({ ...followLine(car.sensors()) });
            const [x, y] = car.placed().get('')!.p;
            farthest = Math.max(farthest, distanceToLine(line, x, y));
        });

        expect(farthest).toBeLessThan(0.08);
        car.dispose();
    }, 15000);
});
