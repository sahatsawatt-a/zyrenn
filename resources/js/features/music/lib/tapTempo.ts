/**
 * A tempo tapped out: each tap's time kept, a pause longer than TAP_GAP
 * starting again, and the tempo the average gap between the last taps makes,
 * within a song's 30 to 300 beats a minute.
 */

/** A pause this long, in ms, starts a new count. */
export const TAP_GAP = 2000;

/** How many of the latest taps the tempo is worked out from. */
export const MOST_TAPS = 8;

/** The taps kept once one more comes at `now` (ms). */
export function tapped(times: number[], now: number): number[] {
    const last = times[times.length - 1];
    const kept = last !== undefined && now - last <= TAP_GAP ? times : [];

    return [...kept, now].slice(-MOST_TAPS);
}

/** The tempo the taps make, in whole beats a minute; null before two taps. */
export function tempoOf(times: number[]): number | null {
    if (times.length < 2) {
        return null;
    }

    const beat = (times[times.length - 1] - times[0]) / (times.length - 1);

    return beat > 0
        ? Math.min(300, Math.max(30, Math.round(60_000 / beat)))
        : null;
}
