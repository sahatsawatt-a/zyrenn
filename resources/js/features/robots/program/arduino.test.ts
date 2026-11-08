import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';
import { rigOf } from '../rig';
import { SAMPLES } from '../samples';
import { defaultPins, pinProblems, pinsOf, sketchOf } from './arduino';
import { compileProgram } from './compile';
import { examplesFor } from './examples';
import type { BlockState } from './types';

// The same blocks as an Arduino sketch (#153): the car's parts on an Uno's
// pins, and the line follower's loop in C. That it compiles is checked
// against the arduino service by tests/Feature/Design/DesignProgramTest.php
// when the service is up, and by hand (see the ticket).

const rigFor = (key: string) => {
    const text = parseDesign(SAMPLES.find((each) => each.key === key)!.source);

    return rigOf(text, evaluateDesign(text));
};

describe('an Uno’s pins for the robot', () => {
    it('puts the car’s wheels on PWM and its sensors on what is left, never 0 or 1', () => {
        const pins = defaultPins(rigFor('real_car'));

        expect(pins).toEqual({
            left: { en: '5', in1: '7', in2: '8' },
            right: { en: '6', in1: '4', in2: '2' },
            sonar: { trig: '12', echo: '13' },
            line_l: { pin: 'A0' },
            line_r: { pin: 'A1' },
        });
        expect(pinProblems(rigFor('real_car'), pins)).toEqual([]);
    });

    it('keeps servos on 9 and 10 and wheels’ speed off them', () => {
        const pins = defaultPins(rigFor('real_arm'));

        expect(Object.values(pins).map((each) => each.servo)).toEqual([
            '9',
            '10',
        ]);
    });

    it('takes the person’s own pins, and says when two share one or a speed is off PWM', () => {
        const rig = rigFor('real_car');
        const pins = pinsOf(rig, {
            left: { en: '4' },
            line_l: { pin: '13' },
            gone: { pin: '3' },
        });

        expect(pins.left.en).toBe('4');
        expect(pinProblems(rig, pins)).toEqual([
            'left speed (EN) needs a PWM pin (3, 5, 6, 9, 10 or 11).',
            'right IN1 and left speed (EN) are both on 4.',
            'line_l signal and sonar ECHO are both on 13.',
        ]);
    });
});

describe('the line follower as a sketch', () => {
    const rig = rigFor('real_car');
    const blocks = examplesFor(rig).find((each) => each.key === 'line')!.blocks;
    const sketch = sketchOf({
        title: 'Line car',
        rig,
        compiled: compileProgram(blocks),
        pins: defaultPins(rig),
    });

    it('drives the wheels through a motor driver, its loop in loop()', () => {
        expect(sketch).toContain('const int LEFT_EN = 5;');
        expect(sketch).toContain(
            'analogWrite(LEFT_EN, (int)(fabs(speed) * 255));',
        );
        expect(sketch).toContain(
            'void drive(float ahead, float turn) {\n  set_left(ahead - turn);\n  set_right(ahead + turn);\n}',
        );
        expect(sketch).toContain(
            [
                'void loop() {',
                '  if (((read_line_l() == 1.0) && (read_line_r() == 0.0))) {',
                '    drive(0.3, 0.25);',
                '  } else if (((read_line_r() == 1.0) && (read_line_l() == 0.0))) {',
                '    drive(0.3, -0.25);',
                '  } else {',
                '    drive(0.45, 0.0);',
                '  }',
                '}',
            ].join('\n'),
        );
        expect(sketch).toContain(
            'return digitalRead(LINE_L_PIN) == HIGH ? 1.0 : 0.0;',
        );
    });

    it('has only what it uses: no sonar, no Servo, no Serial', () => {
        expect(sketch).not.toContain('SONAR');
        expect(sketch).not.toContain('Servo');
        expect(sketch).not.toContain('Serial');
    });

    it('reads an HC-SR04 by pulseIn, prints, and leaves an IMU as a TODO', () => {
        const avoid = sketchOf({
            title: 'Avoider',
            rig,
            compiled: compileProgram(
                examplesFor(rig).find((each) => each.key === 'avoid')!.blocks,
            ),
            pins: defaultPins(rig),
        });

        expect(avoid).toContain(
            'unsigned long echo = pulseIn(SONAR_ECHO, HIGH, 30000UL);',
        );

        const printing = sketchOf({
            title: 'Says',
            rig,
            compiled: compileProgram(
                examplesFor(rig).find((each) => each.key === 'print')!.blocks,
            ),
            pins: defaultPins(rig),
        });

        expect(printing).toContain(
            '  Serial.print("sonar: ");\n  Serial.println(read_sonar());\n  delay((unsigned long)(0.5 * 1000));',
        );
        expect(printing).toContain('Serial.begin(9600);');

        const leaning = parseDesign(
            'base: free\nbody: box 10, 10, 10\nlean: sensor tilt\n',
        );
        const leanRig = rigOf(leaning, evaluateDesign(leaning));
        const imu = sketchOf({
            title: 'Lean',
            rig: leanRig,
            compiled: compileProgram({
                blocks: {
                    blocks: [
                        {
                            type: 'robot_start',
                            next: {
                                block: {
                                    type: 'robot_print',
                                    inputs: {
                                        TEXT: {
                                            block: {
                                                type: 'robot_sensor',
                                                fields: { SENSOR: 'lean' },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    ],
                },
            }),
            pins: defaultPins(leanRig),
        });

        expect(imu).toContain('// TODO: read the tilt here, in degrees');
        expect(imu).toContain('// Its blocks have all run: nothing more to do');
    });

    it('plays a move key by key, its servos on Servo', () => {
        const arm = rigFor('real_arm');
        const moves = examplesFor(arm).find((each) => each.key === 'moves')!;
        const out = sketchOf({
            title: 'Arm',
            rig: arm,
            compiled: compileProgram(moves.blocks),
            pins: defaultPins(arm),
        });

        expect(out).toContain('#include <Servo.h>');
        expect(out).toMatch(/void play_\w+\(\) \{\n {2}set_\w+\(/);
        expect(out).toContain(
            '_servo.write((int)constrain(90 + angle, 0, 180));',
        );
    });
});

describe('a tip moved, as a sketch (#164)', () => {
    const rig = rigFor('real_arm');
    const tipTo = (x: BlockState, y: BlockState, z: BlockState) =>
        sketchOf({
            title: 'Pen',
            rig,
            compiled: compileProgram({
                blocks: {
                    blocks: [
                        {
                            type: 'robot_start',
                            next: {
                                block: {
                                    type: 'robot_tip',
                                    fields: { TIP: 'pen_point' },
                                    inputs: {
                                        X: { block: x },
                                        Y: { block: y },
                                        Z: { block: z },
                                    },
                                },
                            },
                        },
                    ],
                },
            }),
            pins: defaultPins(rig),
        });
    const num = (NUM: number) => ({ type: 'math_number', fields: { NUM } });

    it('works a place in numbers out here, and drives the joints that carry the tip there', () => {
        const sketch = tipTo(num(100), num(60), num(40.6));

        expect(sketch).toContain('// pen_point to 100, 60, 40.6');
        expect(sketch).toMatch(/set_shoulder\(-?\d+(\.\d)?\);/);
        expect(sketch).toMatch(/set_elbow\(-?\d+(\.\d)?\);/);
        expect(sketch).not.toContain('as near as it gets');
    });

    it('says a place worked out as it runs can’t go on the Uno', () => {
        const sketch = tipTo(num(100), { type: 'robot_time' }, num(40.6));

        expect(sketch).toContain(
            '// TODO: move pen_point to a place worked out as it runs',
        );
    });
});
