/**
 * Live pages, for building a check by clicking: a page kept open, each step
 * done once on it as it is added, answered with what is on the page now.
 */

import { randomUUID } from 'node:crypto';
import { lookAt } from './check-look.mjs';
import { openPage } from './check-page.mjs';
import { doStep, stepsOf } from './check-step.mjs';

// ------------------------------------------------------------ Live pages
// A page kept open while someone builds a check by clicking through it:
// each step is done once, on the page they are looking at, rather than every
// step so far again for each new one. Closed when they are done, or after
// a while of nothing.
const live = new Map();
const LIVE_MOST = 5;
// Left alone this long, a page gives way to one someone wants now
const LIVE_SPARE = 60_000;
const LIVE_IDLE = 5 * 60_000;

setInterval(() => {
    for (const [id, one] of live) {
        if (Date.now() - one.used > LIVE_IDLE) {
            void closeLive(id);
        }
    }
}, 30_000).unref();

/**
 * Opens a live page at `size`, does `steps` on it first (a check being
 * built on), and answers with its id and what is on the page.
 */
export async function openLive(browser, body) {
    const steps = stepsOf(body).filter((step) => step.do !== 'shot');

    if (live.size >= LIVE_MOST) {
        const [id, one] = [...live].sort(([, a], [, b]) => a.used - b.used)[0];

        if (Date.now() - one.used < LIVE_SPARE) {
            throw Object.assign(
                new Error(
                    'Five pages are being built on already: try again in a minute.',
                ),
                { status: 429 },
            );
        }

        await closeLive(id);
    }

    const opened = await openPage(browser, {
        size: body?.size,
        local: body?.local === true,
    });
    const id = randomUUID();
    const one = { opened, used: Date.now(), turn: Promise.resolve() };
    live.set(id, one);

    try {
        const done = [];

        for (const step of steps) {
            const result = await doStep(opened, step, { pictures: false });
            done.push(result);

            if (!result.ok) {
                break;
            }
        }

        return { id, steps: done, ...(await lookAt(opened)) };
    } catch (error) {
        await closeLive(id);
        throw error;
    }
}

/** Does one more step on a live page, and answers with what came of it and the page now. */
export function stepLive(id, body) {
    const one = live.get(id);

    if (!one) {
        return Promise.reject(
            Object.assign(
                new Error('That page has been closed: open it again.'),
                { status: 404 },
            ),
        );
    }

    const [step] = stepsOf({ steps: [body?.step] });
    one.used = Date.now();

    // One step at a time on a page, in the order they were asked
    const next = one.turn.then(async () => {
        const result = await doStep(one.opened, step, { pictures: false });
        one.used = Date.now();

        return { step: result, ...(await lookAt(one.opened)) };
    });
    one.turn = next.catch(() => {});

    return next;
}

export async function closeLive(id) {
    const one = live.get(id);
    live.delete(id);
    await one?.opened.close();
}
