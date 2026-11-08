import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { avoid, followLine } from './autopilots';
import { buildBodies } from './bodies';
import { RobotWorld } from './physics';
import { rigOf } from './rig';
import { SAMPLES } from './samples';
import { WORLDS, distanceToLine } from './worlds';

async function car(world: 'track' | 'obstacles') {
    const text = parseDesign(
        SAMPLES.find((each) => each.key === 'car')!.source,
    );
    const worked = evaluateDesign(text);
    const rig = rigOf(text, worked);
    const bodies = await buildBodies(rig, worked.parts);

    return RobotWorld.make(rig, bodies.parts, WORLDS[world]);
}

/** Driven by an autopilot for `seconds`, in frames as the page does. */
const drive = (
    made: RobotWorld,
    pilot: typeof followLine,
    seconds: number,
    each?: () => void,
) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
        made.setJoints({ ...pilot(made.sensors()) });
        made.advance(1 / 60);
        each?.();
    }
};

describe('the sample car, driven by what it senses', () => {
    it('follows the line round the track, never far off it', async () => {
        const made = await car('track');
        const line = WORLDS.track.line!.points;
        let farthest = 0;
        let travelled = 0;
        let [lastX, lastY] = made.placed().get('')!.p;

        drive(made, followLine, 8, () => {
            const [x, y] = made.placed().get('')!.p;
            travelled += Math.hypot(x - lastX, y - lastY);
            [lastX, lastY] = [x, y];
            farthest = Math.max(farthest, distanceToLine(line, x, y));
        });

        // Most of the way round a 4 m loop, the car's middle within 6 cm of the tape
        expect(travelled).toBeGreaterThan(2);
        expect(farthest).toBeLessThan(0.06);
        made.dispose();
    });

    it('keeps off the walls among the obstacles', async () => {
        const made = await car('obstacles');
        let nearest = Infinity;

        drive(made, avoid, 10, () => {
            nearest = Math.min(nearest, made.sensors().sonar ?? 400);
        });

        expect(nearest).toBeGreaterThan(5);
        made.dispose();
    });
});
