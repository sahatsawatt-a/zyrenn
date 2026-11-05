// Hearing oneself through the page can feed back: speakers into a microphone,
// out of the speakers again, louder each time. What keeps that from hurting.

/** How loud, as a level from 0 to 1, what is heard of the input may ever be. */
export const MONITOR_CEILING = 0.25;

/** How long what is heard takes to come up, so a howl can be stopped early. */
export const MONITOR_FADE_SECONDS = 1.2;

/** How long the input stays that loud before it counts as running away. */
export const RUNAWAY_SECONDS = 1;

// A computer's own microphone, by what the browser calls it
const BUILT_IN =
    /built-?\s?in|internal|default|integrated|microphone array|mic(rophone)? array|macbook|laptop|webcam|ในตัว/i;

/** Whether an input is the computer's own, sitting beside its speakers. */
export function isBuiltInMic(name: string): boolean {
    return BUILT_IN.test(name);
}

/**
 * Soft ceiling: the input as it is while it is quiet, and never past the
 * ceiling however loud. It has no delay, and nothing goes through it to a take.
 */
export function underCeiling(sample: number): number {
    return MONITOR_CEILING * Math.tanh(sample / MONITOR_CEILING);
}

/** The level, in dB, that an input held for a while counts as running away. */
export function runawayLevel(builtIn: boolean): number {
    // A built-in microphone is quiet: a voice from a desk stays far below this
    return builtIn ? -26 : -6;
}

/**
 * Watches the input's level, one reading at a time: true once it has stayed at
 * the level for RUNAWAY_SECONDS, however it began.
 */
export function runawayWatch(builtIn: boolean, readingSeconds: number) {
    const level = runawayLevel(builtIn);
    const needed = Math.ceil(RUNAWAY_SECONDS / readingSeconds);
    let loud = 0;

    return (db: number): boolean => {
        loud = db >= level ? loud + 1 : 0;

        return loud >= needed;
    };
}
