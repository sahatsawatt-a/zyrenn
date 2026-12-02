import { describe, expect, it } from 'vitest';
import { arcFor, onArc } from './curve';

describe('arcFor', () => {
    it('leaves straight words straight', () => {
        expect(arcFor(undefined, 200, 20, 300, 100)).toBeNull();
        expect(arcFor(0, 200, 20, 300, 100)).toBeNull();
        expect(arcFor(50, 0, 20, 300, 100)).toBeNull();
    });

    it('makes the arc as long as the words', () => {
        const arc = arcFor(50, 300, 20, 400, 200)!;
        const turn = 0.5 * 1.9 * Math.PI;

        expect(arc.radius * turn).toBeCloseTo(300);
    });

    it('bends up over the top for a positive curve, and down for a negative', () => {
        const up = arcFor(40, 200, 20, 300, 200)!;
        const down = arcFor(-40, 200, 20, 300, 200)!;

        // The same circle either way, swept the other way round
        expect(up.radius).toBeCloseTo(down.radius);
        expect(up.data).toMatch(/A[\d.]+ [\d.]+ 0 0 1 /);
        expect(down.data).toMatch(/A[\d.]+ [\d.]+ 0 0 0 /);
    });

    it('centres the arc across the box', () => {
        const arc = arcFor(30, 200, 20, 300, 200)!;
        const [, left, , right] = /^M([\d.]+) ([\d.]+) .* ([\d.]+) ([\d.]+)$/
            .exec(arc.data)!
            .map(Number);

        expect((left + right) / 2).toBeCloseTo(150, 1);
    });

    it('takes the long way round past half a circle', () => {
        expect(arcFor(80, 300, 20, 400, 400)!.data).toMatch(/ 0 1 1 /);
        expect(arcFor(-100, 300, 20, 400, 400)!.data).toMatch(/ 0 1 0 /);
    });

    it('walks the arc from its left end to its right, letters turning with it', () => {
        const up = arcFor(50, 300, 20, 400, 300)!;
        const [, left, high] = /^M([\d.]+) ([\d.]+)/.exec(up.data)!.map(Number);
        const start = onArc(up, 0);
        const middle = onArc(up, 150);

        expect(start.x).toBeCloseTo(left, 1);
        expect(start.y).toBeCloseTo(high, 1);
        // The middle of a rainbow is its top, standing straight up
        expect(middle.x).toBeCloseTo(200, 1);
        expect(middle.y).toBeLessThan(high);
        expect(middle.turn).toBeCloseTo(0);
        expect(start.turn).toBeLessThan(0);

        // A smile's middle is its foot; its left end turns the other way
        const down = arcFor(-50, 300, 20, 400, 300)!;

        expect(onArc(down, 150).y).toBeGreaterThan(onArc(down, 0).y);
        expect(onArc(down, 0).turn).toBeGreaterThan(0);
    });
});
