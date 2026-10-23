import { describe, expect, it } from 'vitest';
import {
    arrow,
    fingersUp,
    kept,
    motion,
    palm,
    pinching,
    shown,
    swipe,
} from './hands';
import type { Point, Sample } from './hands';

// A right hand held up, palm to the camera, fingers spread: the 21 points
// MediaPipe gives, wrist at the bottom
const open: Point[] = [
    { x: 0.5, y: 0.8 },
    { x: 0.44, y: 0.74 },
    { x: 0.4, y: 0.68 },
    { x: 0.37, y: 0.63 },
    { x: 0.34, y: 0.58 },
    { x: 0.46, y: 0.6 },
    { x: 0.45, y: 0.5 },
    { x: 0.445, y: 0.44 },
    { x: 0.44, y: 0.38 },
    { x: 0.5, y: 0.59 },
    { x: 0.5, y: 0.48 },
    { x: 0.5, y: 0.41 },
    { x: 0.5, y: 0.35 },
    { x: 0.54, y: 0.6 },
    { x: 0.55, y: 0.5 },
    { x: 0.555, y: 0.44 },
    { x: 0.56, y: 0.39 },
    { x: 0.58, y: 0.62 },
    { x: 0.6, y: 0.55 },
    { x: 0.61, y: 0.51 },
    { x: 0.62, y: 0.47 },
];

// The same hand with the thumb tip brought onto the index tip
const pinch = open.map((p, i) => (i === 4 ? { x: 0.445, y: 0.39 } : p));

const track = (points: [number, number, number][]): Sample[] =>
    points.map(([at, x, y]) => ({ at, x, y }));

describe('hands', () => {
    it('finds the palm and counts the fingers up', () => {
        expect(palm(open).x).toBeCloseTo(0.516, 2);
        expect(palm(open).y).toBeCloseTo(0.642, 2);
        expect(fingersUp(open)).toBe(5);
    });

    it('tells a pinch by how close the tips are for the size of the hand', () => {
        expect(pinching(open)).toBe(false);
        expect(pinching(pinch)).toBe(true);
    });

    it('turns the points round when the picture is mirrored', () => {
        expect(shown(open, true)[0].x).toBeCloseTo(0.5);
        expect(shown(open, true)[4].x).toBeCloseTo(0.66);
        expect(shown(open, false)).toBe(open);
    });

    it('measures speed and direction over the last quarter second', () => {
        const right = motion(
            track([
                [0, 0.2, 0.5],
                [100, 0.3, 0.5],
                [200, 0.4, 0.5],
            ]),
        );
        expect(right.speed).toBeCloseTo(1);
        expect(right.angle).toBeCloseTo(0);
        expect(arrow(right.angle)).toBe('→');
        expect(
            arrow(
                motion(
                    track([
                        [0, 0.5, 0.6],
                        [200, 0.5, 0.4],
                    ]),
                ).angle,
            ),
        ).toBe('↑');
        expect(
            motion(
                track([
                    [0, 0.5, 0.5],
                    [200, 0.5, 0.5],
                ]),
            ).angle,
        ).toBeNull();
    });

    it('calls a fast long move one way a swipe, and a slow or slanting one not', () => {
        expect(
            swipe(
                track([
                    [0, 0.2, 0.5],
                    [150, 0.35, 0.52],
                    [300, 0.55, 0.5],
                ]),
            ),
        ).toBe('right');
        expect(
            swipe(
                track([
                    [0, 0.5, 0.2],
                    [300, 0.5, 0.6],
                ]),
            ),
        ).toBe('down');
        expect(
            swipe(
                track([
                    [0, 0.2, 0.5],
                    [1000, 0.6, 0.5],
                ]),
            ),
        ).toBeNull();
        expect(
            swipe(
                track([
                    [0, 0.2, 0.2],
                    [300, 0.5, 0.5],
                ]),
            ),
        ).toBeNull();
    });

    it('keeps only the newest samples', () => {
        const trail = kept(
            track([
                [0, 0, 0],
                [1000, 0, 0],
            ]),
            { at: 2000, x: 0, y: 0 },
            1500,
        );
        expect(trail.map((s) => s.at)).toEqual([1000, 2000]);
    });
});
