// What the app's players share: the video player and the sound player keep
// the same speeds, skip by the same step, write time the same way, and
// remember one volume and one speed for whatever plays next.

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
export const SKIP = 10;

/** Seconds as a player shows them: 1:05, or 1:02:05 past an hour. */
export const clock = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rest = String(s % 60).padStart(2, '0');

    return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
};

// Per viewer, in this browser: how loud, and how fast
export const remembered = (key: string, fallback: number) => {
    try {
        const value = Number(localStorage.getItem(`player.${key}`));

        return Number.isFinite(value) &&
            localStorage.getItem(`player.${key}`) !== null
            ? value
            : fallback;
    } catch {
        return fallback;
    }
};

export const remember = (key: string, value: number) => {
    try {
        localStorage.setItem(`player.${key}`, String(value));
    } catch {
        // Not kept, in a private window: still set for this one
    }
};
