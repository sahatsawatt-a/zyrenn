import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { rigOf } from './rig';
import { SAMPLES } from './samples';
import { jointsFromCircuit, pairsOf, robotLineOf, withRobotLine } from './twin';

const rigFor = (key: string) => {
    const text = parseDesign(SAMPLES.find((each) => each.key === key)!.source);

    return rigOf(text, evaluateDesign(text));
};

describe('a sketch says which robot it drives', () => {
    it('in a line of its own, with the pairs it sets', () => {
        const sketch = '// robot: 7n08wwyz3o S1=elbow\n#include <Servo.h>\n';

        expect(robotLineOf(sketch)).toEqual({
            ref: '7n08wwyz3o',
            said: { S1: 'elbow' },
        });
        expect(robotLineOf('void setup() {}')).toBeNull();
    });

    it('is added at the top, changed in place, and taken out', () => {
        const added = withRobotLine('void setup() {}', {
            ref: 'abcdefghij',
            said: {},
        });

        expect(added).toBe('// robot: abcdefghij\nvoid setup() {}');
        expect(
            withRobotLine(added, { ref: 'abcdefghij', said: { M1: 'left' } }),
        ).toBe('// robot: abcdefghij M1=left\nvoid setup() {}');
        expect(withRobotLine(added, null)).toBe('void setup() {}');
    });
});

describe('the circuit paired with the robot', () => {
    it('as said, by name, then in order: servos to hinges, motors left first', () => {
        const arm = rigFor('arm');
        const pairs = pairsOf(
            [
                { id: 'a', name: 'S1', kind: 'servo' },
                { id: 'b', name: 'S2', kind: 'servo' },
            ],
            arm,
            { S2: 'shoulder' },
        );

        expect(pairs.map((pair) => [pair.name, pair.to, pair.by])).toEqual([
            ['S1', 'elbow', 'order'],
            ['S2', 'shoulder', 'said'],
        ]);

        const car = rigFor('car');
        const wheels = pairsOf(
            [
                { id: 'm2', name: 'M2', kind: 'motor' },
                { id: 'm1', name: 'M1', kind: 'motor' },
                { id: 'u', name: 'U3', kind: 'distance' },
                { id: 'l', name: 'line_r', kind: 'line' },
                { id: 'p', name: 'P1', kind: 'motion' },
            ],
            car,
        );

        expect(wheels.map((pair) => [pair.name, pair.to])).toEqual([
            ['M2', 'right'],
            ['M1', 'left'],
            ['U3', 'sonar'],
            ['line_r', 'line_r'],
            ['P1', null],
        ]);
    });

    it('a servo’s angle lands on the hinge round its middle; a motor’s speed on its wheel', () => {
        const arm = rigFor('arm');
        const pairs = pairsOf([{ id: 'a', name: 'S1', kind: 'servo' }], arm, {
            S1: 'shoulder',
        });

        expect(
            jointsFromCircuit(
                pairs,
                new Map([['a', { kind: 'servo', angle: 120 }]]),
                arm,
            ),
        ).toEqual({ shoulder: 30 });

        const car = rigFor('car');
        const wheel = pairsOf([{ id: 'm', name: 'M1', kind: 'motor' }], car);

        expect(
            jointsFromCircuit(
                wheel,
                new Map([['m', { kind: 'motor', speed: -0.5 }]]),
                car,
            ),
        ).toEqual({ left: -0.5 });
    });
});
