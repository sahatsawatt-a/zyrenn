/**
 * How long a step waits for the site and a check may take, for the check in
 * hand (`limits`, set by runCheck), and the waits on the site noted as they
 * happen: how long a step waited, and the stretches a film cuts.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

// How long a step waits for the site, and a check may take at full speed (a
// slowed one is given longer): as its suite set them, within these at most
export const STEP_MAX = 10_000;
export const CHECK_MAX = 90_000;
export const CEILING = { step: 300_000, check: 1_800_000 };
export const limits = new AsyncLocalStorage();
export const within = (asked, fallback, most) =>
    Number.isFinite(Number(asked)) && Number(asked) > 0
        ? Math.min(most, Math.max(1000, Number(asked)))
        : fallback;
/** How long a step waits, for the check in hand. */
export const stepMax = () => limits.getStore()?.step ?? STEP_MAX;

// A wait on the site this long or longer is cut from a film; the last moment
// of it is kept, so the page arriving does not jump
export const CUT_FROM = 2500;
export const CUT_KEEP = 1000;

/**
 * Waits on the site -- a page loading, words coming or going, a thing to
 * click turning up -- noted, while a check is filmed, as stretches of the
 * film (ms from its start) to cut once it is made (cutsOf). In a demo, a wait
 * long enough to be cut says so on the page as it ends.
 */
export async function waitingOn(work) {
    const store = limits.getStore();
    const film = store?.film;
    const began = Date.now();

    try {
        return await work();
    } finally {
        const ended = Date.now();

        // How long the step in hand has waited on the site, all told
        if (store?.stepClock) {
            store.stepClock.waited += ended - began;
        }

        // A step not filmed is cut out whole: its waits are not told of
        if (film && !film.off) {
            film.waits.push([began - film.from, ended - film.from]);

            if (film.captions && ended - began >= CUT_FROM) {
                await skippedNote(
                    film.page,
                    Math.round((ended - began - CUT_KEEP) / 1000),
                ).catch(() => {});
            }
        }
    }
}

/**
 * "Waiting for the page -- 20 s skipped", a moment in the top corner: clear of
 * the caption at the foot, and of a player's controls over it.
 */
const skippedNote = (page, seconds) =>
    page.evaluate((seconds) => {
        const note = document.createElement('div');
        note.style.cssText =
            'position:fixed;left:16px;top:16px;z-index:2147483646;pointer-events:none;padding:6px 10px;border-radius:8px;background:rgba(15,23,42,.82);color:#e2e8f0;font:500 13px/1.3 system-ui,sans-serif';
        // Behind a closed shadow root: shown, never found by a step
        note.attachShadow({
            mode: 'closed',
        }).textContent = `Waiting for the page -- ${seconds} s skipped`;
        (document.body ?? document.documentElement).append(note);
        setTimeout(() => note.remove(), 2000);
    }, seconds);
