// A battery's life for a circuit that sleeps between readings (a sensor that
// wakes, measures, sends and sleeps again): its draw averaged over a cycle,
// awake at what the bench worked out, asleep at what its board's deep sleep
// takes. A battery that lasts a day always on can last months this way.

export type Sleeps = {
    /** Seconds awake each time it wakes. */
    awake: number;
    /** Minutes from one wake to the next. */
    every: number;
    /** What it draws asleep, in microamps (an ESP32 in deep sleep: about 10). */
    asleep: number;
};

/** A start that suits an ESP32 sensor sending every five minutes. */
export const SLEEPS: Sleeps = { awake: 5, every: 5, asleep: 10 };

/** Its average draw, in amps, from what it draws awake (amps). */
export const averageDraw = (
    awakeAmps: number,
    { awake, every, asleep }: Sleeps,
) => {
    const cycle = Math.max(every * 60, awake);
    const share = cycle > 0 ? Math.min(1, awake / cycle) : 1;

    return awakeAmps * share + (asleep / 1e6) * (1 - share);
};

/**
 * How many hours a battery lasts sleeping between readings, from how long
 * it lasts always on (hours) at what it draws awake (amps): the same charge,
 * spent at the average draw instead.
 */
export const sleepyLife = (
    lasts: number,
    awakeAmps: number,
    sleeps: Sleeps,
) => {
    const charge = lasts * awakeAmps;
    const average = averageDraw(awakeAmps, sleeps);

    return average > 0 ? charge / average : Infinity;
};

/** Hours as a person says them: "9 h", "3 days", "4 months", "2.1 years". */
export const lasting = (hours: number) => {
    if (!Number.isFinite(hours)) {
        return 'as long as the battery keeps';
    }

    if (hours < 48) {
        return `${hours < 10 ? hours.toFixed(1) : Math.round(hours)} h`;
    }

    const days = hours / 24;

    if (days < 60) {
        return `${Math.round(days)} days`;
    }

    const months = days / 30.44;

    return months < 24
        ? `${Math.round(months)} months`
        : `${(days / 365.25).toFixed(1)} years`;
};
