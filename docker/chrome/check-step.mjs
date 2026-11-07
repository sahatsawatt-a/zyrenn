/**
 * A step: the kinds there are, a check's steps read from what it was sent,
 * how fast it goes, and one step done on an open page -- its caption, how
 * long it is held, a picture -- with the pause after it.
 */

import { act } from './check-act.mjs';
import {
    CEILING,
    limits,
    STEP_MAX,
    stepMax,
    waitingOn,
    within,
} from './check-limits.mjs';
import { plainly, TIMED_OUT } from './check-plainly.mjs';
import { caption } from './pace.mjs';

export const KINDS = [
    'open',
    'click',
    'hover',
    'type',
    'paste',
    'choose',
    'upload',
    'press',
    'back',
    'scroll',
    'see',
    'gone',
    'address',
    'shot',
    'down',
    'move',
    'up',
    'drag',
];

/**
 * How long a step's note stays on screen, at least (ms): long enough to see
 * and pause the film on, not to read it all -- 3 s to 8 s, the longer the
 * note the longer. The same sum is in BrowserCheck::noteHold.
 */
export const noteHold = (note) =>
    Math.min(8000, Math.max(3000, 1500 + 15 * String(note ?? '').length));

// Steps nothing is seen to happen in: with no note, a demo goes straight on
const SILENT = ['see', 'gone', 'address', 'shot'];

/**
 * How long a demo stays on a step after it is done, as its writer set it
 * (ms) -- in place of its note's hold, or its pause -- or null for those.
 */
export const waitOf = (step) =>
    step.wait === undefined || step.wait === null || step.wait === ''
        ? null
        : Math.min(30_000, Math.max(0, Number(step.wait) * 1000 || 0));

const MOST_STEPS = 30;

const picture = async (page) =>
    `data:image/jpeg;base64,${(
        await page.screenshot({ type: 'jpeg', quality: 70, timeout: stepMax() })
    ).toString('base64')}`;

/**
 * How fast a check goes, as asked: how long the pointer glides to a thing
 * before pressing it (ms), how long each key takes (ms), and the pause after
 * each step (ms) -- all 0 for as fast as the browser goes. Kept within reason.
 */
export function paceOf(asked) {
    const within = (value, most) =>
        Math.min(most, Math.max(0, Math.round(Number(value) || 0)));

    return {
        glide: within(asked?.glide, 2000),
        typing: within(asked?.typing, 400),
        pause: within(asked?.pause, 5000),
    };
}

/**
 * Does one step on an open page and answers with what came of it: ok, took,
 * and an error -- with a picture -- when it did not; a picture when it was
 * one. `pictures` false for a step done only to get somewhere.
 */
export async function doStep(opened, step, options = {}) {
    // A step may wait for the site longer or less than its suite's steps
    // do: for that step only, the rest of the run as it was
    const own = Number(step.timeout) * 1000;
    // In a run (not a page being built on): how long it waited on the site,
    // and whether it gave up waiting -- what tells how long a step needs
    const clock = limits.getStore()?.stepClock;

    if (clock) {
        clock.waited = 0;
    }

    const result = await (own > 0
        ? limits.run(
              {
                  ...limits.getStore(),
                  step: within(own, STEP_MAX, CEILING.step),
              },
              () => stepWith(opened, step, options),
          )
        : stepWith(opened, step, options));

    return clock
        ? {
              ...result,
              waited: clock.waited,
              ...(!result.ok && TIMED_OUT.test(result.error ?? '')
                  ? { timedOut: true }
                  : {}),
          }
        : result;
}

async function stepWith(
    opened,
    step,
    {
        pace = paceOf(null),
        captions = false,
        pictures = true,
        // Called the moment its action is done, before its note is held
        onActed = null,
    } = {},
) {
    const { page, refused } = opened;
    const began = Date.now();

    // What the check's writer tells whoever watches, if anything: the only
    // caption, besides a step that fails
    const note = captions && step.note ? String(step.note) : null;
    let shown = null;

    try {
        if (captions) {
            // Written before the step, so it is read while it happens; a
            // page about to open would wipe it, so that one waits till after
            if (note && step.do !== 'open') {
                await caption(page, note);
                shown = Date.now();
            } else {
                await caption(page, null);
            }
        }

        await act(page, step, pace);

        if (
            [
                'click',
                'hover',
                'paste',
                'choose',
                'upload',
                'press',
                'back',
            ].includes(step.do)
        ) {
            await waitingOn(() => opened.settled());
        }

        // Somewhere it could not go: a refused tunnel, or no such site
        if (page.url().startsWith('chrome-error://')) {
            throw new Error(
                refused.size
                    ? 'net::ERR_BLOCKED_BY_CLIENT'
                    : 'The page could not be opened.',
            );
        }

        onActed?.();

        if (note) {
            // Again: a page the step changed has lost it
            await caption(page, note);
            const left =
                (waitOf(step) ?? noteHold(note)) -
                (shown ? Date.now() - shown : 0);

            if (left > 0) {
                await page.waitForTimeout(left);
            }
        }

        return {
            ok: true,
            took: Date.now() - began,
            ...(step.do === 'shot' && pictures
                ? { shot: await picture(page) }
                : {}),
        };
    } catch (error) {
        const why = plainly(error, step);

        if (captions) {
            await caption(page, `${step.say ?? ''} -- ${why}`, 'failed');
        }

        return {
            ok: false,
            took: Date.now() - began,
            error: why,
            shot: pictures ? await picture(page).catch(() => null) : null,
        };
    }
}

export function stepsOf(body) {
    const steps = Array.isArray(body?.steps)
        ? body.steps.slice(0, MOST_STEPS)
        : [];

    if (!steps.every((step) => KINDS.includes(step?.do))) {
        throw Object.assign(
            new Error('steps must each do one of: ' + KINDS.join(', ')),
            { status: 400 },
        );
    }

    return steps;
}

/**
 * The pause after a step: as long as its writer said, all told (a note's
 * hold being that already); in a demo, nothing on a still screen with no
 * note; else the pace's pause.
 */
export async function linger(page, step, pace, captions) {
    const wait = captions ? waitOf(step) : null;
    const silent = captions && SILENT.includes(step.do) && !step.note;
    const pause =
        wait === null ? (silent ? 0 : pace.pause) : step.note ? 0 : wait;

    if (pause > 0) {
        await page.waitForTimeout(pause);
    }
}
