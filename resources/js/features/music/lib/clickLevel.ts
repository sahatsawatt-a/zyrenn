/**
 * How loud the metronome is against the song, kept per browser: each a step
 * of 6 dB (half or twice as loud a wave) from how it has always sounded.
 */
export const CLICK_LEVELS = [
    { name: 'quiet', label: 'Quiet', db: -12 },
    { name: 'soft', label: 'Soft', db: -6 },
    { name: 'normal', label: 'Normal', db: 0 },
    { name: 'loud', label: 'Loud', db: 6 },
] as const;

/** The click's own level, in dB, before any step up or down. */
export const CLICK_BASE_DB = -14;

/** A kept value read with care: one of the steps, or Normal. */
export const clickDb = (kept: unknown): number => {
    const db = Number(kept);

    return CLICK_LEVELS.some((level) => level.db === db) ? db : 0;
};
