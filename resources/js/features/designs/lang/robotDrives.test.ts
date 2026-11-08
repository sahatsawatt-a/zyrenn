import { describe, expect, it } from 'vitest';
import { SAMPLES } from '@/features/robots/samples';
import { parseDesign } from './parse';
import { undriven } from './robotDrives';

// What moves each joint in the real world (#166): a motor or servo of the
// Parts library named "by", or "motor none" for one moved by hand.

const base = `base: fixed
foot: box 40, 40, 10
arm: box 10, 10, 60 at 0, 0, 10
servo: component system:sg90 at 0, 0, 5
plate: box 5, 5, 5
`;

describe('what moves a robot’s joints', () => {
    it('warns of a joint that moves with nothing real to move it', () => {
        const read = parseDesign(
            `${base}shoulder: joint hinge y at 0, 0, 10 parts arm\n`,
        );

        expect(read.problems).toEqual([]);
        expect(undriven(read)).toEqual([
            {
                line: 6,
                message:
                    'shoulder turns, but nothing real turns it: name its motor or servo, "by shoulder_servo", or say "motor none" if it is moved by hand',
            },
        ]);
    });

    it('is content with a library servo named by, or a joint moved by hand', () => {
        expect(
            undriven(
                parseDesign(
                    `${base}shoulder: joint hinge y at 0, 0, 10 parts arm by servo\n`,
                ),
            ),
        ).toEqual([]);
        expect(
            undriven(
                parseDesign(
                    `${base}shoulder: joint hinge y at 0, 0, 10 parts arm motor none\n`,
                ),
            ),
        ).toEqual([]);
    });

    it('says when what is named isn’t a motor, and when it isn’t there at all', () => {
        expect(
            undriven(
                parseDesign(
                    `${base}shoulder: joint hinge y at 0, 0, 10 parts arm by plate\n`,
                ),
            ),
        ).toEqual([
            {
                line: 6,
                message:
                    "shoulder is moved by plate, which isn't a motor or servo from the Parts library",
            },
        ]);
        expect(
            parseDesign(
                `${base}shoulder: joint hinge y at 0, 0, 10 parts arm by nothing\n`,
            ).problems,
        ).toEqual([
            {
                line: 6,
                message: 'shoulder: there is no part called nothing to move it',
            },
        ]);
    });

    it('every robot example is buildable: each joint that moves has a real part moving it', () => {
        for (const sample of SAMPLES) {
            const read = parseDesign(sample.source);

            expect(read.problems, sample.key).toEqual([]);
            expect(
                undriven(read).map((each) => each.message),
                sample.key,
            ).toEqual([]);
        }
    });
});
