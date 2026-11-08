/**
 * Browser checks: a few steps -- open a page, click, type, press a key, expect
 * to see something, take a picture -- done in a real Chrome, one after the
 * other, each answered with whether it worked, how long it took, and a picture
 * where one was asked for or a step failed.
 *
 * The page is anyone's, so it is kept to the public internet: everything the
 * browser fetches for it (the page, each redirect, what it loads, its
 * websockets) goes through a proxy of the check's own, which connects only to
 * public addresses -- never the app, the database or the other containers.
 * Each check has a context of its own, with no cookies, no service workers and
 * no downloads, always closed.
 *
 * Imports nothing but node's own and its neighbours here (the pointer, from
 * resources/js/features/browser/cursor.js, is mounted beside it as
 * cursor.mjs): the browser is handed in by server.mjs.
 *
 * Its parts are beside it, one job each, as check-*.mjs (the compose command
 * copies the *.mjs here, not folders): a step and its kinds (step, act,
 * plainly), finding what it names (find), the pointer and its ways (pointer,
 * paths), the page and what it meets (page, proxy, journal), what is on it
 * (look, things), films and microphones (media), time limits (limits) and
 * pages built on by clicking (live). Here: a whole check, run or filmed, and
 * stopping one.
 */

import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bare } from './check-journal.mjs';
import {
    CEILING,
    CHECK_MAX,
    limits,
    STEP_MAX,
    within,
} from './check-limits.mjs';
import { foundNow, watchFor } from './check-find.mjs';
import { lookAt } from './check-look.mjs';
import {
    afterCuts,
    asMp4,
    asWav,
    cutsOf,
    LATE_FROM,
    lengthOf,
    microphoneOf,
    MOST_VIDEO,
} from './check-media.mjs';
import { openPage } from './check-page.mjs';
import { letGo } from './check-pointer.mjs';
import {
    doStep,
    linger,
    noteHold,
    paceOf,
    stepsOf,
    waitOf,
} from './check-step.mjs';
import { caption, titleCard } from './pace.mjs';
import { listen } from './sound.mjs';

export { closeLive, openLive, stepLive } from './check-live.mjs';

// The most checks filmed one after another as one
const MOST_CHAPTERS = 50;
// How long each check's name is shown before it starts, in a film of several
const TITLE_HOLD = 2500;

// A check's own browser, launched as the shared one is (server.mjs)
const OWN_ARGS = [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
    // The app on this network, for a check an admin let onto it: a secure
    // page as at its https address -- its microphone, crypto.randomUUID
    '--unsafely-treat-insecure-origin-as-secure=http://web.:8080',
];

const AT_ONCE = 2;

let running = 0;

// Runs asked to stop, by the token each was started with, and when: each
// stops before its next step. Kept a while, so a stop asked for just before a
// check starts still reaches it.
const stops = new Map();
const STOP_KEPT = 3 * 60 * 60 * 1000;

// The tokens of the checks running just now
const inHand = new Set();

/**
 * Asks the check (or film) started with `token` to stop after the step it is
 * doing: it closes its browser and answers with what was done, `halted`.
 * Answers whether such a check is running now.
 */
/**
 * A "see" whose words came and went while the step before was captioned:
 * passed without waiting for them again -- but its own caption still shown,
 * for as long as it says, as a "see" found at once would be.
 */
async function seenEarly(page, step, captions) {
    const began = Date.now();

    if (captions && step.note) {
        await caption(page, String(step.note));
        await page.waitForTimeout(waitOf(step) ?? noteHold(step.note));
    }

    return { ok: true, took: Date.now() - began, seen_early: true };
}

export function stopCheck(token) {
    const now = Date.now();

    for (const [old, at] of stops) {
        if (now - at > STOP_KEPT) {
            stops.delete(old);
        }
    }

    stops.set(token, now);

    return inHand.has(token);
}

/** The token a check names itself by, for stopCheck(), when it has one. */
export const tokenOf = (body) =>
    typeof body?.token === 'string' && /^[\w-]{1,64}$/.test(body.token)
        ? body.token
        : null;

/**
 * A browser's saved state as a sign-in left it (Playwright's storageState:
 * its cookies, and each site's localStorage), or null for none or for one
 * not of that shape.
 */
const stateOf = (given) =>
    given &&
    typeof given === 'object' &&
    Array.isArray(given.cookies) &&
    Array.isArray(given.origins)
        ? { cookies: given.cookies, origins: given.origins }
        : null;

/**
 * Moves the page's browser from one saved state to another -- signed in as
 * someone else, or signed out -- between the checks of one film: its
 * cookies swapped, and each site's localStorage either one knew emptied and
 * filled as the other has it, on a page of its own, off the film. The
 * filmed page, unless the check opens a page first, is loaded again as the
 * one now signed in.
 */
async function switchState(opened, from, to, opensFirst) {
    await opened.context.clearCookies();

    if (to?.cookies.length) {
        await opened.context.addCookies(to.cookies);
    }

    const sites = new Map();

    for (const site of [...(from?.origins ?? []), ...(to?.origins ?? [])]) {
        sites.set(site.origin, []);
    }

    for (const site of to?.origins ?? []) {
        sites.set(site.origin, site.localStorage ?? []);
    }

    const aside = sites.size ? await opened.context.newPage() : null;

    try {
        for (const [origin, items] of sites) {
            try {
                await aside.goto(origin, {
                    waitUntil: 'domcontentloaded',
                    timeout: 15_000,
                });
                await aside.evaluate((items) => {
                    localStorage.clear();

                    for (const { name, value } of items) {
                        localStorage.setItem(name, value);
                    }
                }, items);
            } catch {
                // A site that cannot be reached keeps what it had; the steps say so
            }
        }
    } finally {
        await aside?.close();
    }

    if (!opensFirst && /^https?:/.test(opened.page.url())) {
        await opened.page
            .reload({ waitUntil: 'domcontentloaded', timeout: 15_000 })
            .catch(() => {});
    }
}

/**
 * Runs `steps` in a page of its own and answers with what each one did.
 * Stops at the first that fails; the ones after it are left unrun -- and
 * at the next step, once it is asked to (stopCheck), answering `halted`.
 *
 * `size` is the screen it is drawn on (desktop, tablet, phone); `pace` sets
 * how fast it goes; `captions` writes each step's `note` across the foot of
 * the page while it is done, held long enough to read, and says which step
 * failed and why; `record` films the whole check, answered as
 * `video`, a webm data URL; `look` answers with what is on the page the
 * steps lead to instead (lookAt). The pointer is drawn whenever the check is
 * slowed or filmed.
 */
export function runCheck(browser, body) {
    const asked = body?.limits ?? {};

    return limits.run(
        {
            step: within(asked.step, STEP_MAX, CEILING.step),
            check: within(asked.check, CHECK_MAX, CEILING.check),
        },
        () => checkWith(browser, body),
    );
}

async function checkWith(browser, body) {
    // Several checks one after another in the one page, filmed as one: what
    // one leaves -- signed in, a file added -- the next finds. Each may name
    // whom it starts signed in as (`as`, one of `states`), switched to as it
    // begins
    // Each named once, so two checks as the same person need no switch
    const states = Object.fromEntries(
        Object.entries(
            body?.states && typeof body.states === 'object' ? body.states : {},
        ).map(([name, state]) => [name, stateOf(state)]),
    );
    const chapters = Array.isArray(body?.chapters)
        ? body.chapters.slice(0, MOST_CHAPTERS).map((chapter) => ({
              title: String(chapter?.title ?? ''),
              steps: stepsOf(chapter),
              state:
                  typeof chapter?.as === 'string'
                      ? (states[chapter.as] ?? null)
                      : null,
              as: typeof chapter?.as === 'string' ? chapter.as : null,
          }))
        : [{ title: '', steps: stepsOf(body), state: stateOf(body?.state) }];
    const steps = chapters.flatMap((chapter) => chapter.steps);

    if (!steps.length) {
        throw Object.assign(new Error('A check needs a step.'), {
            status: 400,
        });
    }

    if (running >= AT_ONCE) {
        throw Object.assign(
            new Error('Two checks are running already: try again in a moment.'),
            { status: 429 },
        );
    }

    running++;
    const token = tokenOf(body);

    if (token) {
        inHand.add(token);
    }

    const look = Boolean(body?.look);
    const pace = paceOf(look ? null : body?.pace);
    const captions = !look && Boolean(body?.captions);
    const record = !look && Boolean(body?.record);
    const films = record ? await mkdtemp(join(tmpdir(), 'check-')) : null;
    // A recording the page is to hear as its microphone, when given one
    const given = microphoneOf(body?.microphone);
    const work =
        films ?? (given ? await mkdtemp(join(tmpdir(), 'check-')) : null);
    let opened;
    // Filmed: what its page plays, heard on a sound card of its own by a
    // browser of its own -- the shared one is muted, as Playwright makes it.
    // Given a microphone, a browser of its own too, its microphone that
    // recording: the shared one has none
    let sound = null;
    let own = null;

    try {
        sound = films ? await listen(films, randomUUID()) : null;
        const microphone = given ? await asWav(given, work) : null;

        if (sound || microphone) {
            own = await browser
                .browserType()
                .launch({
                    // Full Chromium, as the shared browser (server.mjs)
                    channel: 'chromium',
                    args: [
                        ...OWN_ARGS,
                        ...(microphone
                            ? [
                                  '--use-fake-ui-for-media-stream',
                                  '--use-fake-device-for-media-stream',
                                  // Heard once, from when the page starts
                                  // listening, then silence
                                  `--use-file-for-fake-audio-capture=${microphone}%noloop`,
                              ]
                            : []),
                    ],
                    ...(sound
                        ? {
                              ignoreDefaultArgs: ['--mute-audio'],
                              env: sound.env,
                          }
                        : {}),
                })
                .catch((error) => {
                    console.error('[check] own browser:', error?.message);

                    return null;
                });
        }

        if (microphone && !own) {
            throw new Error('A browser with that microphone could not start.');
        }

        opened = await openPage(own ?? browser, {
            size: body?.size,
            glide: pace.glide,
            films,
            state: chapters[0].state,
            microphone: Boolean(microphone),
            local: body?.local === true,
        });
        // Whom the browser is signed in as just now, to switch as needed
        let current = chapters[0].state;

        // Each step's own wait on the site, counted as it goes (doStep)
        limits.getStore().stepClock = { waited: 0 };

        // Filmed: its waits on the site noted, to be cut from the film --
        // unless whoever started it wants it all, as it happened
        if (record && body?.cutWaits !== false) {
            limits.getStore().film = {
                from: opened.filmedFrom,
                page: opened.page,
                captions,
                waits: [],
            };
        }
        // A slowed check is given the time its slowing takes, on top
        const typed = steps.reduce(
            (sum, step) => sum + String(step.text ?? '').length,
            0,
        );
        const held = captions
            ? steps.reduce(
                  (sum, step) =>
                      sum +
                      (waitOf(step) ?? (step.note ? noteHold(step.note) : 0)),
                  0,
              )
            : 0;
        const titled = captions && chapters.length > 1;
        const allowed =
            limits.getStore().check +
            steps.length * (pace.glide + 150 + pace.pause) +
            typed * pace.typing +
            held +
            (titled ? chapters.length * TITLE_HOLD : 0);
        const deadline = Date.now() + allowed;
        const done = chapters.map(() => []);
        // What each step met, for the run's log (keepJournal)
        const log = [];
        // Where in the film each check begins, and each step, in ms
        const inFilm = () => Date.now() - opened.filmedFrom;
        // Where steps done but not filmed are in the film, to cut out whole
        const unfilmed = [];
        const starts = [];
        let stopped = false;
        // Asked to stop by whoever started it: the film so far is kept
        let halted = false;

        for (const [at, chapter] of chapters.entries()) {
            if (stopped) {
                break;
            }

            if (token && stops.has(token)) {
                halted = true;
                break;
            }

            // Signed in as someone else, or signed out, for this check
            if (chapter.state !== current) {
                await switchState(
                    opened,
                    current,
                    chapter.state,
                    chapter.steps[0]?.do === 'open',
                );
                current = chapter.state;
            }

            starts[at] = inFilm();

            // Each check's name, across the page, as it starts -- and whom
            // it is done as, so a switch between people is plain to see
            if (titled && chapter.title) {
                await titleCard(
                    opened.page,
                    chapter.title,
                    [
                        `${at + 1} of ${chapters.length}`,
                        chapter.as ? `as ${chapter.as}` : null,
                    ]
                        .filter(Boolean)
                        .join(' · '),
                );
                await opened.page.waitForTimeout(TITLE_HOLD);
                await titleCard(opened.page, null);
            }

            // A "see" whose target was looked for while the step before it
            // was captioned, and whether it showed then
            let ahead = null;

            for (const [index, step] of chapter.steps.entries()) {
                if (token && stops.has(token)) {
                    halted = true;
                    stopped = true;
                    break;
                }

                if (Date.now() > deadline) {
                    done[at].push({
                        ok: false,
                        took: 0,
                        error: `The check ran out of its ${Math.round(allowed / 1000)} seconds.`,
                    });
                    stopped = true;
                    break;
                }

                const began = inFilm();
                const from = opened.journal.now();
                // Done in a demo but not filmed (setting it up): quickly, no
                // caption, no pause, and its time cut from the film whole
                const offFilm =
                    record && (step.unfilmed === true || step.unfilmed === '1');
                const film = limits.getStore().film;

                if (offFilm && film) {
                    film.off = true;
                }
                // At demo pace a step's caption is held, and a pause follows,
                // longer than a short message may stay: the next "see" looks
                // for it from the moment this step's action is done, so a
                // demo sees what a test run sees
                const next = chapter.steps[index + 1];
                let watching = null;
                const result =
                    ahead?.step === step &&
                    ahead.seen &&
                    !(await foundNow(opened.page, step))
                        ? await seenEarly(opened.page, step, captions)
                        : await doStep(opened, step, {
                              pace: offFilm ? paceOf(null) : pace,
                              captions: captions && !offFilm,
                              pictures: !look,
                              onActed:
                                  captions && !offFilm && next?.do === 'see'
                                      ? () => {
                                            watching = watchFor(
                                                opened.page,
                                                next,
                                            );
                                        }
                                      : null,
                          });
                if (offFilm) {
                    unfilmed.push([began, inFilm()]);

                    if (film) {
                        film.off = false;
                    }
                }

                done[at].push(record ? { ...result, at: began } : result);
                // What it met, for the run's log
                log.push({
                    chapter: at,
                    step: done[at].length - 1,
                    from,
                    to: opened.journal.now(),
                    url: bare(opened.page.url()),
                    ...(Number.isFinite(result.waited)
                        ? { waited: result.waited }
                        : {}),
                    lines: opened.journal.take(),
                });

                if (!result.ok) {
                    await watching?.stop();
                    stopped = true;
                    break;
                }

                if (!offFilm) {
                    await linger(opened.page, step, pace, captions);
                }

                ahead = watching
                    ? { step: next, seen: await watching.stop() }
                    : null;
            }

            // Not left held into the next check, however this one ended
            await letGo(opened.page);
        }

        if (look) {
            return { steps: done[0], ...(await lookAt(opened)) };
        }

        // A film ends a moment after the last step, on how it ended
        if (record) {
            await opened.page.waitForTimeout(Math.max(1000, pace.pause));
        }

        const answer = {
            steps: done.flat(),
            ...(Array.isArray(body?.chapters)
                ? { chapters: done, ...(record ? { starts } : {}) }
                : {}),
            url: opened.page.url(),
            title: await opened.page.title().catch(() => ''),
            refused: [...opened.refused],
            ...(halted ? { halted: true } : {}),
            log,
            // A sign-in that went through: the state it leaves, for the
            // checks that start from it. Never kept here
            ...(body?.keepState &&
            !halted &&
            done.flat().length === steps.length &&
            done.flat().every((step) => step.ok)
                ? { state: await opened.context.storageState() }
                : {}),
        };
        let video = null;

        if (record) {
            // The film's own clock, as counted, just before it is closed
            const ended = inFilm();
            await opened.context.close();
            const path = await opened.page.video()?.path();
            // A recording begins at its first frame, which a busy or cold
            // machine may give late: then it is that much shorter than
            // counted, and every moment in it that much earlier
            const length = path ? await lengthOf(path) : null;
            const late =
                length !== null && ended - length > LATE_FROM
                    ? ended - length
                    : 0;
            const onFilm = (at) => Math.max(0, at - late);
            const cuts = cutsOf(limits.getStore().film?.waits ?? [], unfilmed)
                .map(([from, to]) => [onFilm(from), onFilm(to)])
                .filter(([from, to]) => to > from);
            const heard = own ? await sound.stop() : null;
            sound = null;
            const film = path
                ? await asMp4(
                      path,
                      120_000,
                      cuts,
                      heard
                          ? {
                                file: heard.file,
                                after: heard.from - opened.filmedFrom - late,
                            }
                          : null,
                  )
                : null;

            // Cut, or begun late: where each check and step is in the film, moved to match
            if (film?.cut || late) {
                const placed = (at) => afterCuts(onFilm(at), cuts);
                answer.steps = answer.steps.map((step) =>
                    step.at === undefined
                        ? step
                        : { ...step, at: placed(step.at) },
                );

                if (answer.chapters) {
                    answer.chapters = answer.chapters.map((steps) =>
                        steps.map((step) =>
                            step.at === undefined
                                ? step
                                : { ...step, at: placed(step.at) },
                        ),
                    );
                }

                if (answer.starts) {
                    answer.starts = answer.starts.map(placed);
                }

                answer.cut = Math.round(
                    cuts.reduce((sum, [from, to]) => sum + to - from, 0),
                );
            }

            if (late) {
                answer.late = Math.round(late);
            }

            video =
                film && film.bytes.length <= MOST_VIDEO
                    ? `data:${film.type};base64,${film.bytes.toString('base64')}`
                    : null;
        }

        return { ...answer, video };
    } finally {
        running--;
        inHand.delete(token);
        await opened?.close();
        await sound?.stop();
        await own?.close().catch(() => {});

        if (work) {
            await rm(work, { recursive: true, force: true });
        }
    }
}
