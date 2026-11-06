// The timeline as it is drawn and handled (#141): where a time is on screen and
// back, frames to snap to, keys too close to tell apart drawn as one bar, and
// the tracks after a key is dragged or deleted. Pure, so LabTimeline.vue only
// draws: the parent applies movedKey and withoutKey to its own tracks.

import { NEAR } from './easing';
import type { Keyframe, Tracks } from './timeline';

/** The Lab's frame rate: keys and the playhead land on whole frames of it. */
export const FPS = 24;

/** The shortest and longest an animation can be, in seconds. */
export const SHORTEST = 1;
export const LONGEST = 30;

/** How far the timeline zooms in: 1 fits the whole length in view. */
export const MIN_ZOOM = 1;
export const MAX_ZOOM = 8;

/** Keys closer than this many pixels are drawn as one bar with a count. */
export const MIN_GAP = 4;

// The narrowest the rows' time area is reckoned, however narrow the screen
const MIN_TRACK = 120;

// How sorted() in timeline.ts tells times apart: to the millisecond
const ms = (at: number) => Math.round(at * 1000) / 1000;

/** The last whole frame within a length (s). */
export const lastFrame = (length: number) =>
    Math.floor(length * FPS + 1e-6) / FPS;

/** A time on its nearest whole frame, kept within 0 and the length. */
export const snapped = (at: number, length = Infinity) =>
    Math.min(Math.max(0, Math.round(at * FPS) / FPS), lastFrame(length));

/** A time moved on by `by` seconds, onto a frame, within the length. */
export const stepped = (at: number, by: number, length: number) =>
    snapped(at + by, length);

/** Pixels for each second: the track area's width fits the length at 1x. */
export const pxPerSecond = (trackWidth: number, length: number, zoom = 1) =>
    (Math.max(trackWidth, MIN_TRACK) / length) * zoom;

/** Where a time is from the start of the track area, in px. */
export const timeToPx = (at: number, perSecond: number) => at * perSecond;

/** The frame at a place on the track area (px), within the length. */
export const pxToTime = (px: number, perSecond: number, length: number) =>
    snapped(px / perSecond, length);

/** The time in the middle of a view `view` px wide, scrolled `scroll` px. */
export const timeAtCenter = (
    scroll: number,
    perSecond: number,
    view: number,
    pad = 0,
) => (scroll + view / 2 - pad) / perSecond;

/** How far to scroll a view `view` px wide to put a time in its middle. */
export const centeredScroll = (
    at: number,
    perSecond: number,
    view: number,
    pad = 0,
) => Math.max(0, pad + at * perSecond - view / 2);

/**
 * The index of the key nearest a time on a track, within NEAR (half a frame):
 * -1 if none. Of keys at one time the later wins, as sorted() keeps it --
 * easing.ts finds the key to ease the same way.
 */
export function nearestKey(keys: Keyframe[], at: number): number {
    let found = -1;
    let best = NEAR;

    keys.forEach((key, i) => {
        const off = Math.abs(key.at - at);

        if (off < NEAR && off <= best) {
            found = i;
            best = off;
        }
    });

    return found;
}

/**
 * Tracks with one key moved: the key nearest `from` on `track` (within NEAR)
 * goes to `to`, snapped to a whole frame and kept within 0 and `length`, its
 * value and `ease` as they were. Every other track and key stay the same
 * objects, and the tracks given are not changed.
 *
 * Moved onto a frame another key is on, the moved key wins and the one there
 * goes: what was dragged lands where it was let go, as keyed() puts a new key
 * in the place of one at its time. Keys hidden behind the moved one at its old
 * millisecond (which valueAt never read) go with it, so none shows up there.
 *
 * With no such track or key, or nowhere new to go, the tracks given come back.
 */
export function movedKey(
    tracks: Tracks,
    track: string,
    from: number,
    to: number,
    length = Infinity,
): Tracks {
    const keys = tracks[track];

    if (!keys) {
        return tracks;
    }

    const i = nearestKey(keys, from);

    if (i < 0) {
        return tracks;
    }

    const key = keys[i];
    const at = snapped(to, length);

    if (at === key.at) {
        return tracks;
    }

    const left = keys.filter(
        (other) =>
            ms(other.at) !== ms(key.at) && Math.abs(other.at - at) >= NEAR,
    );

    return {
        ...tracks,
        [track]: [...left, { ...key, at }].sort((a, b) => a.at - b.at),
    };
}

/**
 * Tracks without one key: the key nearest `at` on `track` (within NEAR), and
 * any hidden behind it at the same millisecond. The track stays, empty if that
 * was its last key, and everything else is the same objects. With no such
 * track or key, the tracks given come back.
 */
export function withoutKey(tracks: Tracks, track: string, at: number): Tracks {
    const keys = tracks[track];
    const i = keys ? nearestKey(keys, at) : -1;

    if (!keys || i < 0) {
        return tracks;
    }

    const time = ms(keys[i].at);

    return {
        ...tracks,
        [track]: keys.filter((key) => ms(key.at) !== time),
    };
}

/** How many keys of the tracks named lie past a length. */
export const keysPast = (tracks: Tracks, names: string[], length: number) =>
    names.reduce(
        (count, name) =>
            count +
            (tracks[name] ?? []).filter((key) => key.at > length + 1e-6).length,
        0,
    );

/** A length asked for, within SHORTEST and LONGEST, to the half second. */
export const lengthOf = (seconds: number) =>
    Math.min(LONGEST, Math.max(SHORTEST, Math.round(seconds * 2) / 2));

/** Keys near enough to draw as one: the first and last time, and every one. */
export type Cluster = { from: number; to: number; times: number[] };

/**
 * Times in runs whose neighbours are under `minGap` px apart at a zoom: a run
 * of one is a key drawn on its own, a longer run one bar. Runs chain, so keys
 * a frame apart for a second make one bar however long it is.
 */
export function clusters(
    times: number[],
    perSecond: number,
    minGap = MIN_GAP,
): Cluster[] {
    const runs: Cluster[] = [];

    for (const at of [...times].sort((a, b) => a - b)) {
        const last = runs.at(-1);
        // To a millionth of a pixel, so a gap of exactly minGap is not split
        // by how a float rounds
        const gap = Math.round((at - (last?.to ?? 0)) * perSecond * 1e6) / 1e6;

        if (last && gap < minGap) {
            last.to = at;
            last.times.push(at);
        } else {
            runs.push({ from: at, to: at, times: [at] });
        }
    }

    return runs;
}

/**
 * The zoom that draws a bar's keys apart: the least, to the half step, at
 * which its two nearest keys are minGap px apart -- at least a step more than
 * now, and no more than MAX_ZOOM. `perSecond` is at a zoom of 1.
 */
export function zoomToSeparate(
    times: number[],
    perSecond: number,
    current: number,
    minGap = MIN_GAP,
): number {
    const list = [...times].sort((a, b) => a - b);
    const nearest = list
        .slice(1)
        .reduce((least, at, i) => Math.min(least, at - list[i]), Infinity);
    const needed =
        nearest > 0 && nearest < Infinity
            ? Math.ceil((minGap / (nearest * perSecond)) * 2 - 1e-9) / 2
            : MAX_ZOOM;

    return Math.min(MAX_ZOOM, Math.max(current + 0.5, needed));
}

/**
 * The ruler's marks for a length at a zoom: every half step, the steps
 * labelled -- the least of 1/4, 1/2, 1, 2, 5 and 10 s whose labels are at
 * least `minLabelGap` px apart.
 */
export function ticks(
    length: number,
    perSecond: number,
    minLabelGap = 36,
): { at: number; labelled: boolean }[] {
    const step =
        [0.25, 0.5, 1, 2, 5, 10].find(
            (one) => one * perSecond >= minLabelGap,
        ) ?? 10;
    const half = step / 2;
    const count = Math.floor(length / half + 1e-6);

    return Array.from({ length: count + 1 }, (_, i) => ({
        at: ms(i * half),
        labelled: i % 2 === 0,
    }));
}

/** A time as the timeline says it: "1.50 s". */
export const said = (at: number) => `${at.toFixed(2)} s`;

/**
 * A track's name: the one given, or one made from its key -- "kneeR" as
 * "Right knee", "eyes" as "Eyes".
 */
export function labelOf(key: string, labels?: Record<string, string>): string {
    if (labels?.[key]) {
        return labels[key];
    }

    const side = key.match(/^([a-z]+)([LR])$/);
    const words = (side ? side[1] : key)
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase();

    return side
        ? `${side[2] === 'L' ? 'Left' : 'Right'} ${words}`
        : words.charAt(0).toUpperCase() + words.slice(1);
}
