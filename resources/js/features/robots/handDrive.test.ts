import { describe, expect, it } from 'vitest';
import type { Point } from '@/features/lab/live/hands';
import { gripsOf, handOf, HandDrive, Recorder } from './handDrive';
import { rigOf } from './rig';
import { SAMPLES } from './samples';
import { evaluateDesign } from '@/features/designs/lang/evaluate';
import { parseDesign } from '@/features/designs/lang/parse';

const rigFor = (key: string) => {
    const text = parseDesign(SAMPLES.find((each) => each.key === key)!.source);

    return rigOf(text, evaluateDesign(text));
};

/** A hand's 21 points: its palm about (x, y), as big as `span`, thumb and index apart or touching. */
const handAt = (x: number, y: number, span: number, pinch = false): Point[] => {
    const points: Point[] = Array.from({ length: 21 }, () => ({ x, y }));
    points[0] = { x, y: y + span / 2 };
    points[9] = { x, y: y - span / 2 };
    points[5] = points[13] = points[17] = { x, y };
    points[4] = { x: x - (pinch ? 0.01 : span), y };
    points[8] = { x: x + (pinch ? 0.01 : span), y };

    return points;
};

describe('an arm driven by a hand', () => {
    it('reads a hand: its palm, how big it looks, a pinch', () => {
        const open = handOf(handAt(0.5, 0.5, 0.2));
        expect(open.pinch).toBe(false);
        expect(open.size).toBeCloseTo(0.2, 2);
        expect(handOf(handAt(0.5, 0.5, 0.2, true)).pinch).toBe(true);
    });

    it('moves the tip as the hand moves, from where each was when it was first seen', () => {
        const drive = new HandDrive(300);
        const start = drive.follow(handOf(handAt(0.5, 0.5, 0.2)), [160, 0, 59]);
        expect(start).toEqual([160, 0, 59]);

        // Right a tenth, up a tenth, a quarter bigger: right (-y), up, further out
        let at = start;
        for (let i = 0; i < 30; i++) {
            at = drive.follow(handOf(handAt(0.6, 0.4, 0.25)), [0, 0, 0]);
        }
        expect(at[0]).toBeCloseTo(160 + 0.25 * 300 * 0.6, 0);
        expect(at[1]).toBeCloseTo(-30, 0);
        expect(at[2]).toBeCloseTo(89, 0);

        // Lost and seen again: it starts from where the tip is then
        drive.lose();
        expect(drive.follow(handOf(handAt(0.2, 0.8, 0.1)), [1, 2, 3])).toEqual([
            1, 2, 3,
        ]);
    });

    it('closes the pick-and-place arm’s fingers with a pinch, and nothing that carries the hand', () => {
        const rig = rigFor('gripper');
        const tip = rig.tips.find((each) => each.name === 'hand')!;

        expect(gripsOf(rig, tip)).toEqual([
            { name: 'grip_l', open: 0, closed: -15 },
            { name: 'grip_r', open: 0, closed: 15 },
        ]);
        expect(gripsOf(rigFor('arm'), rigFor('arm').tips[0])).toEqual([]);
    });

    it('records what the joints do as a move: a key when one moves on, all at the end', () => {
        const recorder = new Recorder(1000);
        recorder.add(1000, { shoulder: 0, elbow: 0 });
        recorder.add(1050, { shoulder: 5, elbow: 0 }); // too soon after the last
        recorder.add(1200, { shoulder: 5.04, elbow: 0.3 });
        recorder.add(1500, { shoulder: 20, elbow: 0.4 });

        expect(recorder.finish(2000, { shoulder: 20, elbow: 10 })).toEqual({
            shoulder: [
                { at: 0, value: 0 },
                { at: 0.2, value: 5 },
                { at: 0.5, value: 20 },
                { at: 1, value: 20 },
            ],
            elbow: [
                { at: 0, value: 0 },
                { at: 1, value: 10 },
            ],
        });
    });
});
