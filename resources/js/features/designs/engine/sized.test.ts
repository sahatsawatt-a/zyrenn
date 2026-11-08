import { describe, expect, it } from 'vitest';
import { evaluateDesign } from '../lang/evaluate';
import { parseDesign } from '../lang/parse';
import { buildDesign } from './build';
import type { Components } from './build';

// A design used whole, sized where it is used (#150): "with d = 4" sets its
// own lets, kept inside their sliders' ranges -- one bolt for every size
const BOLT: Components = {
    abcdefghij: {
        title: 'Bolt',
        source: 'let d = 3 from 2 to 8\nlet length = 10 from 3 to 60\nshank: cylinder d, length',
        revision: 1,
    },
};

const build = (source: string) =>
    buildDesign(evaluateDesign(parseDesign(source)).parts, 1, BOLT);

describe('a component sized where it is used', () => {
    it('takes its sizes from "with", formulas of the design it is in', async () => {
        const built = await build(
            'let gap = 4\nb: component abcdefghij with d = 5, length = 16 + gap',
        );

        expect(built.box?.max[2]).toBeCloseTo(20);
        expect(built.box!.max[0] - built.box!.min[0]).toBeCloseTo(5, 1);
    });

    it('as it is when nothing is said, and inside its range when too much is', async () => {
        const plain = await build('b: component abcdefghij');
        const big = await build('b: component abcdefghij with length = 500');

        expect(plain.box?.max[2]).toBeCloseTo(10);
        expect(big.box?.max[2]).toBeCloseTo(60);
    });

    it('says a size it has not got', async () => {
        const built = await build('b: component abcdefghij with width = 4');

        expect(built.problems[0]?.message).toContain(
            'has no size called width',
        );
    });

    it('the same component at two sizes in one design', async () => {
        const built = await build(
            'a: component abcdefghij with length = 10\nb: component abcdefghij with length = 30 at 20, 0, 0',
        );

        expect(built.box?.max[2]).toBeCloseTo(30);
        expect(built.box?.min[2]).toBeCloseTo(0);
    });
});
