// An arm driven by a hand in front of the camera (#164): the tip follows
// the hand from where each was when the hand was first seen -- right and
// left, up and down, nearer and further by how big the hand looks -- and a
// pinch closes the gripper. What it does can be recorded as a move. Kept
// apart from the camera and the model, so it can be tried without either.
import type { Keyframe, Tracks } from '@/features/animation/timeline';
import type { Point } from '@/features/lab/live/hands';
import { palm, pinching, size } from '@/features/lab/live/hands';
import { chainOf } from './ik';
import type { Rig, RigTip, Vec3 } from './rig';
import { within } from './rig';

/** A hand as the drive reads it: its palm across the picture, how big it looks, a pinch. */
export type HandSeen = { x: number; y: number; size: number; pinch: boolean };

/** A hand from its 21 points as shown (mirrored first, as the person sees it). */
export function handOf(points: Point[], wasPinching = false): HandSeen {
    const middle = palm(points);

    return {
        x: middle.x,
        y: middle.y,
        size: size(points),
        pinch: pinching(points, wasPinching),
    };
}

/**
 * The joints a pinch works: those named like a gripper's, not carrying the
 * tip -- each open at rest, closed at its end furthest from rest.
 */
export function gripsOf(
    rig: Rig,
    tip: RigTip,
): { name: string; open: number; closed: number }[] {
    const carrying = new Set(chainOf(rig, tip.on).map((joint) => joint.name));

    return rig.joints
        .filter(
            (joint) =>
                joint.kind !== 'wheel' &&
                !carrying.has(joint.name) &&
                /grip|claw|finger|jaw|gripper|pincer/i.test(joint.name),
        )
        .map((joint) => {
            const open = within(joint, 0);

            return {
                name: joint.name,
                open,
                closed:
                    Math.abs(joint.from - open) > Math.abs(joint.to - open)
                        ? joint.from
                        : joint.to,
            };
        });
}

/**
 * Where the tip should be for the hand: from where the tip was when the hand
 * was first seen, moved as the hand has moved since. The whole picture's
 * width is `reach` in the design's units.
 */
export class HandDrive {
    private anchor: { hand: HandSeen; at: Vec3 } | null = null;
    private smooth: Vec3 | null = null;

    constructor(private reach: number) {}

    /** Lost: the next hand seen starts from where the tip is then. */
    lose(): void {
        this.anchor = null;
        this.smooth = null;
    }

    follow(hand: HandSeen, tipNow: Vec3): Vec3 {
        if (!this.anchor) {
            this.anchor = { hand, at: tipNow };
        }

        const { hand: was, at } = this.anchor;
        const goal: Vec3 = [
            // Nearer the camera, bigger: further out
            at[0] + (hand.size / was.size - 1) * this.reach * 0.6,
            // To the person's right, the arm's right (-y), as it faces them
            at[1] - (hand.x - was.x) * this.reach,
            // Up the picture is up
            at[2] - (hand.y - was.y) * this.reach,
        ];

        // Steady: a hand trembles, the arm needn't
        this.smooth = this.smooth
            ? (this.smooth.map((n, i) => n + (goal[i] - n) * 0.35) as Vec3)
            : goal;

        return this.smooth;
    }
}

/**
 * What the joints do over time, kept as a move: a key for a joint when it
 * has moved on a little since its last one, and every joint at the end.
 */
export class Recorder {
    private tracks: Tracks = {};
    private last: Record<string, { at: number; value: number }> = {};

    constructor(private started: number) {}

    add(now: number, values: Record<string, number>): void {
        const at = Math.round(((now - this.started) / 1000) * 100) / 100;

        for (const [name, value] of Object.entries(values)) {
            const was = this.last[name];

            if (
                !was ||
                (Math.abs(value - was.value) >= 1 && at - was.at >= 0.1)
            ) {
                this.key(name, at, value);
            }
        }
    }

    /** The move: each joint's keys, the last where it ended. */
    finish(now: number, values: Record<string, number>): Tracks {
        const at = Math.round(((now - this.started) / 1000) * 100) / 100;

        for (const [name, value] of Object.entries(values)) {
            if (this.last[name]?.at !== at) {
                this.key(name, at, value);
            }
        }

        return this.tracks;
    }

    seconds(now: number): number {
        return (now - this.started) / 1000;
    }

    private key(name: string, at: number, value: number) {
        const key: Keyframe = { at, value: Math.round(value * 10) / 10 };
        (this.tracks[name] ??= []).push(key);
        this.last[name] = { at, value };
    }
}
