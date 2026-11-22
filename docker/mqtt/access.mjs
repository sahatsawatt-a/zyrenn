// What the broker decides by itself, apart from aedes and the network, so it
// can be tested alone (access.test.mjs): which topics a login may use, which
// thing a topic is, and how often what a thing says is passed on to the app.

/** The most a message may be, in bytes: a board's readings are far smaller. */
export const MOST_BYTES = 16 * 1024;

/** What the app may publish to: a thing's own "in". */
const IN = /^things\/([a-z0-9]{1,16})\/in$/;

/** What a thing says on: its own "out". */
const OUT = /^things\/([a-z0-9]{1,16})\/out$/;

/**
 * Whether a topic is one of those a login was given -- by name, exactly: no
 * wildcards, so nobody hears more than their own things.
 */
export const topicAllowed = (topics, topic) =>
    Array.isArray(topics) &&
    typeof topic === 'string' &&
    topics.includes(topic);

/** The thing a topic is what it says on, or null. */
export const saidBy = (topic) => OUT.exec(topic ?? '')?.[1] ?? null;

/** Whether the app may publish here: some thing's "in". */
export const toldTo = (topic) => IN.test(topic ?? '');

/** A message as JSON, an object, or null when it is not one. */
export const readMessage = (payload) => {
    if (!payload || payload.length === 0 || payload.length > MOST_BYTES) {
        return null;
    }

    try {
        const read = JSON.parse(payload.toString('utf8'));

        return read && typeof read === 'object' && !Array.isArray(read)
            ? read
            : null;
    } catch {
        return null;
    }
};

/**
 * Where it is and what it reads -- joints, sensors, a relay's state, what
 * a board says many times a second. Only a message with an "event" (a
 * button pressed, "done") is news.
 */
export const isReadings = (message) => !Object.hasOwn(message, 'event');

/**
 * Passes what things say on to the app: news at once; readings at most once
 * every `every` ms for each thing, and never while the last of them is still
 * on its way -- the latest of them, so the app always ends up with where it
 * is now, and a slow app isn't asked again and again at once. `send` may
 * answer a promise: the thing's next readings wait for it to settle.
 */
export function relay({
    every = 1000,
    send,
    now = () => Date.now(),
    later = setTimeout,
    cancel = clearTimeout,
}) {
    const things = new Map();

    const sendNow = (ref, message) => {
        const thing = things.get(ref) ?? {
            at: -Infinity,
            waiting: null,
            timer: null,
            busy: false,
        };

        thing.at = now();
        thing.waiting = null;

        if (thing.timer !== null) {
            cancel(thing.timer);
            thing.timer = null;
        }

        things.set(ref, thing);

        const answer = send(ref, message);

        if (typeof answer?.then === 'function') {
            thing.busy = true;
            Promise.resolve(answer)
                .catch(() => {})
                .finally(() => {
                    thing.busy = false;

                    if (things.get(ref) === thing) {
                        wait(ref, thing);
                    }
                });
        }
    };

    // Its turn for what waits: once `every` has gone by since the last
    const wait = (ref, thing) => {
        if (thing.waiting === null || thing.timer !== null) {
            return;
        }

        thing.timer = later(
            () => {
                thing.timer = null;

                if (thing.waiting !== null && !thing.busy) {
                    sendNow(ref, thing.waiting);
                }
            },
            Math.max(0, every - (now() - thing.at)),
        );
    };

    return {
        hear(ref, message) {
            const thing = things.get(ref);

            if (
                !isReadings(message) ||
                !thing ||
                (!thing.busy && now() - thing.at >= every)
            ) {
                sendNow(ref, message);

                return;
            }

            // Kept until its turn comes, a newer one taking its place
            thing.waiting = message;

            if (!thing.busy) {
                wait(ref, thing);
            }
        },
        /** A thing gone: nothing of it waits any more. */
        forget(ref) {
            const thing = things.get(ref);

            if (thing?.timer != null) {
                cancel(thing.timer);
            }

            things.delete(ref);
        },
    };
}
