import { describe, expect, it } from 'vitest';
import { withTabs } from './export';
import type { Contour } from './outline';

const square = (x: number, y: number, side: number): Contour => [
    [x, y],
    [x + side, y],
    [x + side, y + side],
    [x, y + side],
];
const length = (run: Contour) =>
    run
        .slice(1)
        .reduce(
            (sum, point, i) =>
                sum + Math.hypot(point[0] - run[i][0], point[1] - run[i][1]),
            0,
        );

describe('holding tabs', () => {
    // A 100 mm square part with a 20 mm square hole in it
    const part = square(0, 0, 100);
    const hole = square(40, 40, 20);

    it('leaves everything whole with no tabs asked for', () => {
        expect(withTabs([hole, part], { count: 0, width: 1 })).toEqual({
            closed: [hole, part],
            open: [],
        });
    });

    it('cuts a part’s outline short in as many places as asked', () => {
        const { closed, open } = withTabs([hole, part], { count: 4, width: 2 });

        // The hole is cut whole, still first
        expect(closed).toEqual([hole]);
        expect(open).toHaveLength(4);
        // 400 mm round, less four 2 mm gaps
        expect(open.reduce((sum, run) => sum + length(run), 0)).toBeCloseTo(
            392,
            6,
        );

        for (const run of open) {
            expect(length(run)).toBeCloseTo(98, 6);
        }
    });

    it('puts the gaps between the runs, each as wide as asked', () => {
        const { open } = withTabs([part], { count: 4, width: 2 });

        for (let i = 0; i < open.length; i++) {
            const end = open[i].at(-1)!;
            const next = open[(i + 1) % open.length][0];

            expect(Math.hypot(next[0] - end[0], next[1] - end[1])).toBeCloseTo(
                2,
                6,
            );
        }
    });

    it('tabs a part inside another part’s hole, not the hole', () => {
        const inner = square(45, 45, 10);
        const { closed, open } = withTabs([inner, hole, part], {
            count: 2,
            width: 1,
        });

        expect(closed).toEqual([hole]);
        expect(open).toHaveLength(4);
    });

    it('leaves a part too small for its tabs whole', () => {
        const tiny = square(0, 0, 2);

        expect(withTabs([tiny], { count: 4, width: 2 }).closed).toEqual([tiny]);
    });
});
