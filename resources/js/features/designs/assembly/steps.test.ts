import { describe, expect, it } from 'vitest';
import { SAMPLES } from '@/features/robots/samples';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { buildGuide, libraryAbout } from './guide';
import type { Box, GuidePart } from './steps';
import { guideParts, planSteps, plural, sizeOf } from './steps';

const box = (min: Box['min'], max: Box['max']): Box => ({ min, max });

const part = (over: Partial<GuidePart> & { name: string }): GuidePart => ({
    line: 1,
    role: 'made',
    ref: null,
    sized: {},
    title: over.name,
    size: '',
    under: false,
    count: 1,
    boxes: [box([0, 0, 0], [10, 10, 10])],
    ...over,
});

const worked = (source: string) => evaluateDesign(parseDesign(source)).parts;

describe('build steps', () => {
    it('says one thing as many', () => {
        expect(plural('TT gear motor')).toBe('TT gear motors');
        expect(plural('Ball caster, CY-15A')).toBe('Ball casters, CY-15A');
        expect(plural('Flat washer')).toBe('Flat washers');
        expect(plural('Hex standoff')).toBe('Hex standoffs');
        expect(plural('Rod')).toBe('Rods');
        expect(plural('Battery')).toBe('Batteries');
        expect(plural('Box')).toBe('Boxes');
    });

    it('sizes a fastener by the library’s label, else as M d × length', () => {
        const standoff = libraryAbout('system:standoff');
        expect(sizeOf(standoff, { d: 3, length: 10 })).toBe('M3 × 10');
        expect(sizeOf(standoff, { d: 3, length: 22.75 })).toBe('M3 × 22.75');
        expect(sizeOf(standoff, {})).toBe('');
    });

    it('puts what is made first, the biggest of it to start, then motors and what they turn, then boards', () => {
        const steps = planSteps([
            part({
                name: 'wheel',
                role: 'piece',
                ref: 'w',
                title: 'Wheel',
                line: 1,
            }),
            part({
                name: 'motor',
                role: 'motor',
                ref: 'm',
                title: 'Motor',
                line: 2,
            }),
            part({
                name: 'uno',
                role: 'board',
                ref: 'u',
                title: 'Arduino Uno',
                line: 3,
            }),
            part({
                name: 'deck',
                line: 4,
                boxes: [box([0, 0, 40], [170, 96, 43])],
            }),
            part({
                name: 'post',
                line: 5,
                boxes: [box([0, 0, 10], [4, 4, 40])],
            }),
        ]);

        expect(steps.map((step) => step.title)).toEqual([
            'Start with the deck',
            'Fit the post',
            'Fit the Motor',
            'Fit the Wheel',
            'Fit the Arduino Uno',
        ]);
    });

    it('counts copies and one library part placed by several lines as one step', () => {
        const steps = planSteps([
            part({ name: 'base' }),
            part({
                name: 'motors',
                role: 'motor',
                ref: 'system:tt_motor',
                title: 'TT gear motor',
                count: 2,
                boxes: [box([0, 0, 0], [1, 1, 1]), box([5, 0, 0], [6, 1, 1])],
            }),
            part({
                name: 'wheel_l',
                role: 'piece',
                ref: 'w',
                title: 'TT motor wheel',
            }),
            part({
                name: 'wheel_r',
                role: 'piece',
                ref: 'w',
                title: 'TT motor wheel',
            }),
        ]);

        expect(steps.map((step) => [step.title, step.count])).toEqual([
            ['Start with the base', 1],
            ['Fit the TT gear motors (2)', 2],
            ['Fit the TT motor wheels (2)', 2],
        ]);
        expect(steps[2].parts).toEqual(['wheel_l', 'wheel_r']);
    });

    it('puts standoffs just before what sits on them, and screws just after what they hold', () => {
        const steps = planSteps([
            part({ name: 'deck', boxes: [box([0, 0, 0], [100, 100, 3])] }),
            part({
                name: 'board',
                role: 'board',
                ref: 'b',
                title: 'Board',
                line: 2,
                boxes: [box([10, 10, 13], [60, 60, 15])],
            }),
            ...[0, 1].map((i) =>
                part({
                    name: `posts_${i}`,
                    line: 3 + i,
                    role: 'fastener',
                    ref: 'system:standoff',
                    sized: { d: 3, length: 10 },
                    title: 'Hex standoff',
                    size: 'M3 × 10',
                    under: true,
                    count: 2,
                    boxes: [
                        box([10 + i * 40, 10, 3], [14 + i * 40, 14, 13]),
                        box([10 + i * 40, 50, 3], [14 + i * 40, 54, 13]),
                    ],
                }),
            ),
            part({
                name: 'screws',
                line: 6,
                role: 'fastener',
                ref: 'system:socket_screw',
                sized: { d: 3, length: 8 },
                title: 'Socket head cap screw',
                size: 'M3 × 8',
                boxes: [box([95, 95, -5], [98, 98, 6])],
            }),
        ]);

        expect(steps.map((step) => step.title)).toEqual([
            'Start with the deck',
            'Fit 1 × M3 × 8 socket head cap screw',
            'Fit 4 × M3 × 10 hex standoffs',
            'Fit the Board',
        ]);
    });

    it('leaves out holes and ghosts', () => {
        const parts = guideParts(
            worked(
                'case: box 40, 30, 10\ninside: hole box 36, 26, 10 at 0, 0, 2\nboard: box 30, 20, 2 at 0, 0, 3 ghost',
            ),
            {
                case: [box([0, 0, 0], [1, 1, 1])],
                inside: [box([0, 0, 0], [1, 1, 1])],
                board: [box([0, 0, 0], [1, 1, 1])],
            },
            libraryAbout,
        );

        expect(parts.map((p) => p.name)).toEqual(['case']);
    });

    it('builds the real-parts car in a sensible order', async () => {
        const car = SAMPLES.find((each) => each.key === 'real_car')!.source;
        const guide = await buildGuide(worked(car));
        const titles = guide.steps.map((step) => step.title);

        expect(titles[0]).toBe('Start with the chassis');
        expect(titles).toContain('Fit the TT gear motors (2)');
        expect(titles).toContain('Fit the TT motor wheels (2)');
        expect(titles).toContain('Fit the AA cells (4)');
        // The Uno's standoffs just before it
        const uno = titles.indexOf('Fit the Arduino Uno R3');
        expect(titles[uno - 1]).toBe('Fit 4 × M3 × 10 hex standoffs');
        // The caster's standoffs just before the caster
        const caster = titles.findIndex((t) => /ball caster/i.test(t));
        expect(titles[caster - 1]).toMatch(
            /^Fit 2 × M3 × 22\.75 female hex standoffs$/,
        );
        // Boards before motors, motors before the wheels
        // Motors and their wheels under the deck before the boards on top
        expect(titles.indexOf('Fit the TT gear motors (2)')).toBeLessThan(uno);
        expect(titles.indexOf('Fit the TT gear motors (2)')).toBeLessThan(
            titles.indexOf('Fit the TT motor wheels (2)'),
        );
        // Every part in a step, each copy drawn on its own
        expect(guide.steps.flatMap((step) => step.parts).sort()).toEqual(
            worked(car)
                .filter((p) => !p.hole && !p.ghost)
                .map((p) => p.name)
                .sort(),
        );
        expect(
            guide.copies.filter((copy) => copy.part === 'motors'),
        ).toHaveLength(2);
        expect(
            guide.copies.filter((copy) => copy.part === 'cells'),
        ).toHaveLength(2);
        const [left, right] = guide.copies.filter(
            (copy) => copy.part === 'motors',
        );
        // The mirrored motor is on the other side
        expect(Math.sign(left.box.min[1] + left.box.max[1])).toBe(
            -Math.sign(right.box.min[1] + right.box.max[1]),
        );
    }, 30000);
});
