import { describe, expect, it } from 'vitest';
import fixtures from '../../../../../tests/fixtures/designs.json';
import { evaluateDesign } from './evaluate';
import { parseDesign } from './parse';

// The same cases as tests/Unit/DesignTextTest.php, read the same way
describe('parseDesign', () => {
    it.each(fixtures.cases.map((c) => [c.title, c] as const))('%s', (_, c) => {
        const read = parseDesign(c.source);

        expect(read.sizes).toMatchObject(c.sizes);
        expect(read.parts).toMatchObject(c.parts);
        expect([...new Set(read.problems.map((p) => p.line))]).toEqual(
            c.problems,
        );

        if ('robot' in c) {
            expect(read.robot).toEqual(c.robot);
        }
    });

    it('says what is wrong in words', () => {
        const { problems } = parseDesign('lid: box 10, 10, q');

        expect(problems[0].message).toContain(
            '"q" is not a size of this design',
        );
    });
});

describe('evaluateDesign', () => {
    const source = fixtures.cases[0].source;

    it('works out sizes and places from the formulas', () => {
        const { sizes, parts, problems } = evaluateDesign(parseDesign(source));

        expect(problems).toEqual([]);
        expect(sizes.map((s) => [s.name, s.value])).toEqual([
            ['wall', 2],
            ['w', 60],
            ['d', 40],
        ]);
        expect(sizes[1].range).toEqual({ from: 30, to: 150, step: 5 });
        expect(parts[1]).toMatchObject({
            name: 'inside',
            hole: true,
            shape: { kind: 'box', width: 56, depth: 36, height: 25 },
            at: [0, 0, 2],
        });
        expect(parts[2].repeat).toEqual([
            { count: 2, every: 44, along: 'x' },
            { count: 2, every: 24, along: 'y' },
        ]);
    });

    it('takes what a slider set, inside its range', () => {
        const moved = evaluateDesign(parseDesign(source), { w: 90, wall: 9 });

        expect(moved.sizes[0].value).toBe(4);
        expect(moved.parts[0].shape).toMatchObject({ width: 90 });
    });

    it('a slider gets a round step when none is said', () => {
        const { sizes } = evaluateDesign(parseDesign('let r = 3 from 0 to 7'));

        expect(sizes[0].range?.step).toBe(0.1);
    });

    it('refuses a part with no size, or too many copies', () => {
        const { parts, problems } = evaluateDesign(
            parseDesign(
                'let n = 0\na: box n, 1, 1\nb: box 1, 1, 1 repeat 30 every 2 along x repeat 30 every 2 along y\nc: cylinder 3, 3 hole 4',
            ),
        );

        expect(parts).toEqual([]);
        expect(problems.map((p) => p.line)).toEqual([2, 3, 4]);
        expect(problems[0].message).toContain('width comes to 0');
    });
});
