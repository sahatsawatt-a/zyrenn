// A timeline: for each thing that changes, keyframes in time, and how it eases
// from one to the next. Shared by boards and designs (#141): a joint's angle, a
// position, an opacity, a camera's turn are all a number at a time.

export type Easing =
    | 'smooth'
    | 'linear'
    | 'ease-in'
    | 'ease-out'
    | 'ease-in-out'
    | 'step';

export type Keyframe = { at: number; value: number; ease?: Easing };

/** Keyframes by what they change, e.g. "arm.left", "camera.turn". */
export type Tracks = Record<string, Keyframe[]>;

const EASE: Record<Exclude<Easing, 'smooth'>, (t: number) => number> = {
    linear: (t) => t,
    'ease-in': (t) => t * t * t,
    'ease-out': (t) => 1 - (1 - t) ** 3,
    'ease-in-out': (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
    // Holds, then jumps: a drawing swapped for another, a mouth
    step: () => 0,
};

/** Keyframes in time order, one to a time: a later one at the same time wins. */
export function sorted(keys: Keyframe[]): Keyframe[] {
    const byTime = new Map<number, Keyframe>();

    for (const key of keys) {
        byTime.set(Math.round(key.at * 1000) / 1000, key);
    }

    return [...byTime.values()].sort((a, b) => a.at - b.at);
}

/**
 * How fast a smooth track moves through key i: the same speed either side of
 * it, so motion flows through a key instead of stopping at it -- but none at
 * a turning point or a hold, and never so fast it overshoots a key
 * (Fritsch-Carlson). It starts and ends at rest.
 */
const slope = (list: Keyframe[], i: number) => {
    if (i <= 0 || i >= list.length - 1) {
        return 0;
    }

    const [a, b, c] = [list[i - 1], list[i], list[i + 1]];
    const [h0, h1] = [b.at - a.at, c.at - b.at];
    const [d0, d1] = [(b.value - a.value) / h0, (c.value - b.value) / h1];

    if (d0 * d1 <= 0) {
        return 0;
    }

    return (3 * (h0 + h1)) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1);
};

/**
 * A track's value at a time: held before the first key and after the last,
 * eased between two by the ease of the key it leaves -- "smooth" (the
 * default) a curve through the keys either side too.
 */
export function valueAt(keys: Keyframe[], at: number, otherwise = 0): number {
    const list = sorted(keys);

    if (!list.length) {
        return otherwise;
    }

    if (at <= list[0].at) {
        return list[0].value;
    }

    for (let i = 0; i < list.length - 1; i++) {
        const from = list[i];
        const to = list[i + 1];

        if (at < to.at) {
            const span = to.at - from.at;
            const t = (at - from.at) / span;
            const ease = from.ease ?? 'smooth';

            if (ease === 'smooth') {
                const [m0, m1] = [slope(list, i), slope(list, i + 1)];
                const [t2, t3] = [t * t, t * t * t];

                return (
                    (2 * t3 - 3 * t2 + 1) * from.value +
                    (t3 - 2 * t2 + t) * span * m0 +
                    (-2 * t3 + 3 * t2) * to.value +
                    (t3 - t2) * span * m1
                );
            }

            return from.value + (to.value - from.value) * EASE[ease](t);
        }
    }

    return list[list.length - 1].value;
}

/** Every track's value at a time. */
export const pose = (tracks: Tracks, at: number): Record<string, number> =>
    Object.fromEntries(
        Object.entries(tracks).map(([name, keys]) => [name, valueAt(keys, at)]),
    );

/** A key set at a time on a track: added, or put in the place of one there. */
export function keyed(
    tracks: Tracks,
    name: string,
    at: number,
    value: number,
    ease?: Easing,
): Tracks {
    return {
        ...tracks,
        [name]: sorted([
            ...(tracks[name] ?? []),
            { at, value, ...(ease ? { ease } : {}) },
        ]),
    };
}

/** A whole pose keyed at once: every joint it names, at one time. */
export const keyedPose = (
    tracks: Tracks,
    at: number,
    values: Record<string, number>,
    ease?: Easing,
): Tracks =>
    Object.entries(values).reduce(
        (all, [name, value]) => keyed(all, name, at, value, ease),
        tracks,
    );

/** The frame a time falls in, at a frame rate: what an export draws. */
export const frameAt = (at: number, fps: number) => Math.floor(at * fps + 1e-6);

/** The times of every frame of a length, at a frame rate. */
export const frameTimes = (length: number, fps: number): number[] =>
    Array.from({ length: Math.round(length * fps) }, (_, i) => i / fps);

export type Mouth = 'closed' | 'small' | 'open' | 'wide';

/**
 * A mouth for each moment of a sound, from how loud it is there: keys that
 * step from one drawing to the next. Loudness only, for now; reading the
 * sounds of the words (an "oo" from an "ah") comes later.
 */
export function mouthKeys(
    loudness: number[],
    stepSeconds: number,
    { quiet = 0.02, loud = 0.25 }: { quiet?: number; loud?: number } = {},
): Keyframe[] {
    const shapeOf = (level: number): number => {
        if (level < quiet) {
            return 0;
        }

        const t = Math.min(1, (level - quiet) / (loud - quiet));

        return t < 0.34 ? 1 : t < 0.67 ? 2 : 3;
    };
    const keys: Keyframe[] = [];

    loudness.forEach((level, i) => {
        const shape = shapeOf(level);

        if (keys.at(-1)?.value !== shape) {
            keys.push({ at: i * stepSeconds, value: shape, ease: 'step' });
        }
    });

    return keys.length ? keys : [{ at: 0, value: 0, ease: 'step' }];
}

export const MOUTHS: Mouth[] = ['closed', 'small', 'open', 'wide'];
