// The most a song's sound may reach: untouched up to 0.9, then bending over
// so it never passes 1, rather than clipping harshly at the speakers. No
// look-ahead, so it adds no delay. The same curve is on live play (a wave
// shaper) and on an export (each sample), so the two sound alike.

const KNEE = 0.9;

export function ceiling(sample: number): number {
    const size = Math.abs(sample);

    return size <= KNEE
        ? sample
        : Math.sign(sample) *
              (KNEE + (1 - KNEE) * Math.tanh((size - KNEE) / (1 - KNEE)));
}

/** How far a wave shaper's curve reaches: its input halved to fit -1 to 1. */
export const CEILING_REACH = 2;

/** The curve for a wave shaper fed a signal divided by CEILING_REACH. */
export const ceilingCurve = (value: number) => ceiling(value * CEILING_REACH);
