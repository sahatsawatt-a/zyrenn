// A tab out of sight a while lets its sockets go, and opens them again the
// moment it is looked at: a tab left open behind others otherwise keeps a
// socket to Reverb pinging every 30s, and a note or board loaded on the
// collaboration server for as long as it is open. Only hidden, not idle: a
// page watched without touching it -- a board others are drawing on, a chat
// waiting for an answer -- stays live. What was said meanwhile is fetched
// again when the socket is back (useSocketState).

// How long out of sight first. A browser running tests sets
// localStorage "rest-after" (ms) to see it sooner.
const restAfter = (): number => {
    try {
        return Number(localStorage.getItem('rest-after')) || 5 * 60_000;
    } catch {
        return 5 * 60_000;
    }
};

/**
 * Calls `rest` once the page has been hidden for a while, and `wake` as soon
 * as it is shown again. While `busy` (something waits to be sent) it keeps
 * going. Returns what stops it.
 */
export function restWhenHidden({
    rest,
    wake,
    busy = () => false,
}: {
    rest: () => void;
    wake: () => void;
    busy?: () => boolean;
}): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resting = false;

    const later = () => {
        if (busy()) {
            timer = setTimeout(later, 30_000);

            return;
        }

        resting = true;
        rest();
    };

    const changed = () => {
        clearTimeout(timer);

        if (document.hidden) {
            timer = setTimeout(later, restAfter());
        } else if (resting) {
            resting = false;
            wake();
        }
    };

    document.addEventListener('visibilitychange', changed);
    // Opened in a tab behind others
    changed();

    return () => {
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', changed);
    };
}
