import { describe, expect, it } from 'vitest';
import { clearAhead, openWay, slide } from './walk';
import type { Segment } from './build';

// A 4 × 3 m room, plan metres (y down), with a 0.9 m doorway in its bottom wall
const room: Segment[] = [
    [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
    ],
    [
        { x: 4, y: 0 },
        { x: 4, y: 3 },
    ],
    [
        { x: 4, y: 3 },
        { x: 2.45, y: 3 },
    ],
    [
        { x: 1.55, y: 3 },
        { x: 0, y: 3 },
    ],
    [
        { x: 0, y: 3 },
        { x: 0, y: 0 },
    ],
];

describe('starting a walk', () => {
    it('faces into the room, not out of its open door', () => {
        const middle = { x: 2, y: 1.5 };
        // Straight down runs out of the doorway: 20 m clear
        expect(clearAhead(middle, Math.PI, room)).toBe(20);

        const way = openWay(middle, room);
        expect(way).not.toBeCloseTo(Math.PI);
        // Its longest way inside: towards a far corner, over 2 m off
        expect(clearAhead(middle, way, room)).toBeGreaterThanOrEqual(2);
        expect(clearAhead(middle, way, room)).toBeLessThan(20);
    });

    it('is stopped by a wall and let through the doorway', () => {
        const stopped = slide({ x: 3, y: 1.5 }, { x: 3, y: 5 }, room);
        expect(stopped.y).toBeCloseTo(3 - 0.25, 2);

        const through = slide({ x: 2, y: 1.5 }, { x: 2, y: 5 }, room);
        expect(through.y).toBeCloseTo(5, 2);
    });
});
