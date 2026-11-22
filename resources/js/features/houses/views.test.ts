import { describe, expect, it } from 'vitest';
import { askedView, ceilingView, footprintOf, roomViews } from './views';

// A 6 × 4 m room, x 0–600, y 0–400 on the board (y down: north is up)
const room = [
    { x: 0, y: 0 },
    { x: 600, y: 0 },
    { x: 600, y: 400 },
    { x: 0, y: 400 },
];

describe('where a house is looked at from', () => {
    it('stands in each corner of a room, looking across it', () => {
        const views = roomViews('Office', room, 'ground');

        expect(views).toHaveLength(4);
        // The north-west corner, 45 cm in, looking south-east
        expect(views[0].at).toEqual([0.37, -0.25]);
        expect(views[0].name).toBe('Office: from its north-west corner');
        expect(views[0].toward).toBe(124);
    });

    it('steps out of whatever stands in a corner', () => {
        const desk = footprintOf({ x: 0, y: 0, width: 150, height: 100 });
        const [view] = roomViews('Office', room, 'ground', [desk]);

        expect(view.at[0]).toBeGreaterThan(1.25);
    });

    it('looks up at the ceiling from the middle, the long way', () => {
        const view = ceilingView('Office', room, 'ground')!;

        expect(view.at).toEqual([3, -2]);
        expect(view.toward).toBe(90);
        expect('walk' in view.shot && view.shot.walk.pitch).toBeGreaterThan(
            0.5,
        );
    });

    it('takes points asked for in metres north-up', () => {
        const view = askedView({ at: [5, 3], toward: 90 }, 'ground', 0);

        expect('walk' in view.shot && view.shot.walk.at).toEqual({
            x: 5,
            y: -3,
        });
        expect('walk' in view.shot && view.shot.walk.yaw).toBeCloseTo(
            -Math.PI / 2,
        );
        expect(view.toward).toBe(90);
    });
});
