// A key's easing, chosen after it is keyed (#141): how a track leaves that key
// for the next. What it writes is what valueAt in timeline.ts reads -- a
// key's `ease`, and no `ease` at all for "smooth" (valueAt reads a missing
// one as smooth, and keyed() leaves it out too), so a track stays as it would
// be had the key been keyed with that ease in the first place.

import { valueAt } from './timeline';
import type { Easing, Keyframe, Tracks } from './timeline';

export type { Easing };

/** Every easing, in the order a picker shows them. */
export const EASINGS: { ease: Easing; label: string; tip: string }[] = [
    {
        ease: 'smooth',
        label: 'Smooth',
        tip: 'A curve through the keys either side, without stopping at a key',
    },
    { ease: 'linear', label: 'Linear', tip: 'The same speed all the way' },
    { ease: 'ease-in', label: 'Ease in', tip: 'Starts slowly, ends fast' },
    { ease: 'ease-out', label: 'Ease out', tip: 'Starts fast, ends slowly' },
    {
        ease: 'ease-in-out',
        label: 'In-out',
        tip: 'Starts and ends slowly, fast in the middle',
    },
    { ease: 'step', label: 'Step', tip: 'Holds, then jumps at the next key' },
];

/**
 * How near a time must be to a key to mean it: under half a frame at the
 * Lab's 24 fps. The nearest key within it is the one; a time halfway between
 * two keys a frame apart means neither.
 */
export const NEAR = 1 / 48;

// How timeline.ts's sorted() tells times apart: to the millisecond, a later
// key at the same time in the place of an earlier one
const ms = (at: number) => Math.round(at * 1000) / 1000;

/** The index of the key nearest a time on a track, within NEAR; -1 if none. */
function nearest(keys: Keyframe[], at: number): number {
    let found = -1;
    let best = NEAR;

    keys.forEach((key, i) => {
        const off = Math.abs(key.at - at);

        // "<=" so that of keys at one time the later wins, as in sorted()
        if (off < NEAR && off <= best) {
            found = i;
            best = off;
        }
    });

    return found;
}

/**
 * The ease of the key at a time on a track (see NEAR): "smooth" when it has
 * none, null when there is no such key.
 */
export function easeOf(
    tracks: Tracks,
    track: string,
    at: number,
): Easing | null {
    const keys = tracks[track] ?? [];
    const i = nearest(keys, at);

    return i < 0 ? null : (keys[i].ease ?? 'smooth');
}

/**
 * Tracks with the ease of one key set: the key nearest `at` on `track`, within
 * NEAR. "smooth" removes the key's `ease` rather than storing it. Every other
 * key and track is left as it was (the same objects), and the tracks given are
 * not changed. Keys at the same millisecond as the one found all take the ease,
 * so whichever of them valueAt keeps has it. With no such track or key, or the
 * key eased so already, the tracks given come back as they are, the same object.
 */
export function withEase(
    tracks: Tracks,
    track: string,
    at: number,
    ease: Easing,
): Tracks {
    const keys = tracks[track];

    if (!keys) {
        return tracks;
    }

    const i = nearest(keys, at);

    if (i < 0 || (keys[i].ease ?? 'smooth') === ease) {
        return tracks;
    }

    const time = ms(keys[i].at);

    return {
        ...tracks,
        [track]: keys.map((key) => {
            if (ms(key.at) !== time) {
                return key;
            }

            const next: Keyframe = { ...key, ease };

            if (ease === 'smooth') {
                delete next.ease;
            }

            return next;
        }),
    };
}

/**
 * An easing's shape, from 0 to 1 over a span, as valueAt draws it between two
 * keys: points [t, value] for a small picture. A step's jump is drawn upright,
 * by a point just before the end. "smooth" between two keys alone (no keys
 * either side to curve through) starts and ends at rest.
 */
export function easeCurve(ease: Easing, samples = 24): [number, number][] {
    const keys: Keyframe[] = [
        { at: 0, value: 0, ...(ease === 'smooth' ? {} : { ease }) },
        { at: 1, value: 1 },
    ];
    const times = Array.from({ length: samples + 1 }, (_, i) => i / samples);

    times.splice(samples, 0, 1 - 1e-9);

    return times.map((t) => [t, valueAt(keys, t)]);
}
