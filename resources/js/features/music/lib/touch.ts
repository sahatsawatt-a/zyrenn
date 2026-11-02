// How hard a note is played changes more than how loud it is: a hammer or a
// finger that strikes softly excites fewer high partials, so the note is darker
// too. Played from one recording, that is a low-pass that closes as the note
// gets softer, and a gain.

export type Touch = {
    /** Low-pass cutoff in Hz at a velocity, rising; above the last, none. */
    cuts: [number, number][];
    /** Gain is velocity to this power. */
    power: number;
    /** The cutoff never goes below this, in Hz, for a MIDI pitch. */
    floor: (p: number) => number;
};

const hertz = (p: number) => 440 * 2 ** ((p - 69) / 12);

/**
 * Fitted to the Salamander Grand: its real softer layers (MIDI velocity 27-34,
 * 47-50, 73-80), against layer 14 (105-112) through a two-pole low-pass and a
 * gain, on A2, C4, A4 and C6. Velocity^1.3 is within about 1 dB of those gains
 * for all but the hardest layer, which lands within 2 dB. Above C6 its soft
 * layers keep their first few partials, so the cutoff follows the note up:
 * about 2 times its pitch at C7, 3 at F#7, 4 at C8.
 */
export const GRAND_TOUCH: Touch = {
    cuts: [
        [0.05, 600],
        [0.24, 950],
        [0.38, 1700],
        [0.6, 3400],
        [0.85, 20000],
    ],
    power: 1.3,
    // Never below the note itself, or a very soft C6 would all but go
    floor: (p) => hertz(p) * Math.max(1, (p - 84) / 6),
};

/**
 * Other recorded instruments: one take of unknown strength, so left as it is
 * from a firm note up, and darkened less than the grand below that. Not
 * measured against real layers, which these recordings don't have.
 */
export const PLAYED_TOUCH: Touch = {
    cuts: [
        [0.1, 1800],
        [0.4, 4000],
        [0.8, 20000],
    ],
    power: 1,
    // Never so dark that the note itself goes
    floor: (p) => hertz(p) * 2,
};

/** The low-pass for a note of this velocity; null when it needs none. */
export function cutoffFor(
    touch: Touch,
    velocity: number,
    p: number,
): number | null {
    const { cuts } = touch;
    const last = cuts[cuts.length - 1];

    if (velocity >= last[0]) {
        return null;
    }

    return Math.max(touch.floor(p), cutoffAlong(cuts, velocity));
}

function cutoffAlong(cuts: Touch['cuts'], velocity: number): number {
    if (velocity <= cuts[0][0]) {
        return cuts[0][1];
    }

    const above = cuts.findIndex(([at]) => at > velocity);
    const [fromAt, from] = cuts[above - 1];
    const [toAt, to] = cuts[above];

    // Even steps to the ear: a ratio of frequencies, not a difference
    return from * (to / from) ** ((velocity - fromAt) / (toAt - fromAt));
}

/** How loud a note of this velocity is played, 0 to 1. */
export const gainFor = (touch: Touch, velocity: number) =>
    Math.max(0, velocity) ** touch.power;
