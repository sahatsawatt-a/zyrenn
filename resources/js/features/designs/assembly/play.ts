// A build guide played (#156), on the shared timeline: a track for each
// step that goes from 0 (not in yet, out where it comes from) to 1 (in its
// place), easing out as it lands. The steps go one after another, each held
// a moment once in so it is seen before the next comes.
import { valueAt } from '@/features/animation/timeline';
import type { Tracks } from '@/features/animation/timeline';
import type { Vec3 } from './steps';

export type Pace = {
    /** Before the first step, seconds. */
    lead: number;
    /** A step's parts flying in. */
    fly: number;
    /** Held once in. */
    hold: number;
    /** After the last. */
    tail: number;
};

/** How fast a guide plays, by name: a video's pace too. */
export const PACES: Record<'slow' | 'normal' | 'fast', Pace> = {
    slow: { lead: 0.6, fly: 1.4, hold: 1.2, tail: 1.5 },
    normal: { lead: 0.5, fly: 0.9, hold: 0.7, tail: 1.2 },
    fast: { lead: 0.2, fly: 0.35, hold: 0.25, tail: 0.5 },
};

export type Played = {
    tracks: Tracks;
    /** When each step starts. */
    starts: number[];
    /** How long the whole plays. */
    length: number;
};

export const stepTrack = (i: number) => `step.${i}`;

/** The tracks of a guide of `steps` steps at a pace. */
export function guideTracks(steps: number, pace: Pace): Played {
    const tracks: Tracks = {};
    const starts: number[] = [];

    for (let i = 0; i < steps; i++) {
        const start = pace.lead + i * (pace.fly + pace.hold);
        starts.push(start);
        tracks[stepTrack(i)] = [
            { at: start, value: 0, ease: 'ease-out' },
            { at: start + pace.fly, value: 1 },
        ];
    }

    return {
        tracks,
        starts,
        length: pace.lead + steps * (pace.fly + pace.hold) + pace.tail,
    };
}

/** How far in a step is at a time: 0 not yet, 1 in place. */
export const progressAt = (played: Played, step: number, at: number) =>
    valueAt(played.tracks[stepTrack(step)] ?? [], at, 1);

/** The step being fitted at a time: the last begun; -1 before the first. */
export const stepAt = (played: Played, at: number) =>
    played.starts.findLastIndex((start) => start <= at + 1e-9);

/** When a step is all in, to show the build up to it. */
export const doneAt = (played: Played, step: number, pace: Pace) =>
    (played.starts[step] ?? 0) + pace.fly;

/**
 * Where a step's part comes in from, as an offset from its place: out the
 * way it is pulled apart, else from above, `far` away.
 */
export function flyFrom(apart: Vec3, far: number): Vec3 {
    const long = Math.hypot(...apart);

    if (long < far * 0.05) {
        return [0, 0, far];
    }

    return [
        (apart[0] / long) * far,
        (apart[1] / long) * far,
        // Always a little from above: it is put on, not slid in from below
        Math.max((apart[2] / long) * far, far * 0.35),
    ];
}
