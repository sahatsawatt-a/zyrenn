// What every board suite shares: signing in, reading the canvas back, and
// saying what passed. A suite should hold only what is particular to it.
//
// These drive the real app in a real browser, because a canvas can type-check
// perfectly and still refuse to draw. Run them against `composer dev`:
//
//     node tests/e2e/board.mjs          # quietly, no window (the default)
//     HEADED=1 node tests/e2e/board.mjs # watch it happen -- only when someone means to look
//     HEADED=1 FULL=1 SLOWMO=600 node tests/e2e/inbox.mjs # full screen, slow enough to watch, a
//                                                # cursor drawn, and up for LINGER (5) seconds at the end
//     HEADED=1 FULL=1 SLOWMO=800 READ=2 node ... # and each check written on the page, held 2s to read
//     E2E_VIDEO=1 node tests/e2e/board.mjs # filmed: an MP4 in E2E_SHOTS/<suite>/, said as "VIDEO <path>"
import { execFileSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { caption, glideTo, typeInto } from '../../docker/chrome/pace.mjs';
import { drawCursor } from '../../resources/js/features/browser/cursor.js';

// tests/e2e/.env (git-ignored): values a run may need that stay on this
// machine -- the real-services account's password, say. What the shell sets
// wins over it.
try {
    for (const line of readFileSync(
        join(dirname(fileURLToPath(import.meta.url)), '.env'),
        'utf8',
    ).split('\n')) {
        const found = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);

        if (
            found &&
            !line.trim().startsWith('#') &&
            process.env[found[1]] === undefined
        ) {
            process.env[found[1]] = found[2].replace(/^(['"])(.*)\1$/, '$2');
        }
    }
} catch {
    // No such file: nothing more to read
}

// E2E_ACCOUNT=real: the account kept for real services (E2E_REAL_*), for
// this run alone -- never by itself, so no suite strays onto it
if (process.env.E2E_ACCOUNT === 'real') {
    if (!process.env.E2E_REAL_PASSWORD) {
        throw new Error(
            'E2E_ACCOUNT=real needs E2E_REAL_PASSWORD, in tests/e2e/.env',
        );
    }

    process.env.E2E_EMAIL =
        process.env.E2E_REAL_EMAIL ?? 'zyrenn.dev@gmail.com';
    process.env.E2E_PASSWORD = process.env.E2E_REAL_PASSWORD;
}

const APP = process.env.APP_URL ?? 'http://127.0.0.1:8001';

// The seeded user, so `php artisan db:seed` is all the setup there is
const WHO = {
    email: process.env.E2E_EMAIL ?? 'test@example.com',
    password: process.env.E2E_PASSWORD ?? 'password',
};

export const SHOTS = process.env.E2E_SHOTS ?? '/tmp/zyrenn-e2e';

// What one run leaves for the next -- who is signed in, how long each suite
// took -- kept with the app, where a restart of the machine doesn't lose it
export const KEPT =
    process.env.E2E_KEPT ??
    join(
        dirname(fileURLToPath(import.meta.url)),
        '../../storage/framework/testing/e2e',
    );

// ---- room in memory ----
//
// A suite's Chrome runs on this desktop beside everything else on it: on a
// machine already short, one more crashed the user's own Chrome (earlyoom
// stops Chrome first at 10% left). So a suite starts only when there is room
// for it, leaving the rest of the machine a margin; how much each suite
// takes at its height is learned from its runs, as how long it takes is.

const NEEDS = join(KEPT, 'memory.json');

/** What a suite never measured is taken to need, in MB. */
const FIRST_NEED = Number(process.env.E2E_SUITE_MB ?? 900);

/**
 * The machine's memory now, in MB: what can still be had, and swap. Null
 * where there is no /proc to read it from.
 */
export function memoryNow() {
    try {
        const said = Object.fromEntries(
            readFileSync('/proc/meminfo', 'utf8')
                .split('\n')
                .map((line) => /^(\w+):\s+(\d+)/.exec(line))
                .filter(Boolean)
                .map(([, key, kb]) => [key, Number(kb) / 1024]),
        );
        const swapFull =
            said.SwapTotal > 0 && said.SwapFree < said.SwapTotal * 0.05;

        return {
            total: said.MemTotal,
            available: said.MemAvailable,
            swapFull,
            // Left for everything else: 3 GB or a fifth, and a GB more when
            // swap is full, as nothing can be pushed out to make room
            keep: Math.max(3072, said.MemTotal * 0.2) + (swapFull ? 1024 : 0),
        };
    } catch {
        return null;
    }
}

/** What there is to spare now, in MB, after what the machine keeps. */
export const spareNow = (now = memoryNow()) =>
    now ? now.available - now.keep : Infinity;

/** `now` in words: what is free, and what is kept for the rest. */
export const memorySaid = (now = memoryNow()) =>
    now
        ? `${Math.round(now.available)} MB free of ${Math.round(now.total)}${now.swapFull ? ', swap full' : ''}; ${Math.round(now.keep)} MB is kept for the rest of the machine`
        : 'memory unknown';

/** Each suite's height in memory, in MB, as runs have measured it. */
export function readNeeds() {
    try {
        return JSON.parse(readFileSync(NEEDS, 'utf8'));
    } catch {
        return {};
    }
}

/** What `name` is taken to need: its measured height, or the first guess. */
export const needOf = (name, needs = readNeeds()) => needs[name] ?? FIRST_NEED;

/** Keeps `name`'s height in memory for next time, rounded up to 50 MB. */
export function keepNeed(name, mb) {
    const needs = readNeeds();
    needs[name] = Math.ceil(mb / 50) * 50;
    mkdirSync(KEPT, { recursive: true });
    writeFileSync(NEEDS, `${JSON.stringify(needs, null, 4)}\n`);
}

/**
 * What the process `pid` and all it started take now, in MB (their
 * resident memory; shared pages counted for each, so it errs high).
 */
export function memoryOf(pid) {
    const parentOf = new Map();
    const rss = new Map();

    for (const entry of readdirSync('/proc')) {
        if (!/^\d+$/.test(entry)) {
            continue;
        }

        try {
            const status = readFileSync(`/proc/${entry}/status`, 'utf8');
            parentOf.set(
                Number(entry),
                Number(/PPid:\s+(\d+)/.exec(status)?.[1]),
            );
            rss.set(
                Number(entry),
                Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0),
            );
        } catch {
            // Gone while being read
        }
    }

    const ours = new Set([pid]);
    let grew = true;

    while (grew) {
        grew = false;

        for (const [child, parent] of parentOf) {
            if (!ours.has(child) && ours.has(parent)) {
                ours.add(child);
                grew = true;
            }
        }
    }

    return [...ours].reduce((sum, one) => sum + (rss.get(one) ?? 0), 0) / 1024;
}

/**
 * Waits until there is room for `mb` more, saying why while it waits, for
 * up to E2E_ROOM_WAIT seconds (default 120). Answers whether there is.
 */
export async function waitForRoom(mb, { said = console.log } = {}) {
    const until = Date.now() + Number(process.env.E2E_ROOM_WAIT ?? 120) * 1000;
    let told = false;

    while (spareNow() < mb) {
        if (Date.now() > until) {
            return false;
        }

        if (!told) {
            said(
                `Waiting for room in memory: this needs about ${Math.round(mb)} MB. ${memorySaid()}.`,
            );
            told = true;
        }

        await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    return true;
}

/**
 * A suite run on its own -- not by run.mjs, which sees to room itself --
 * waits for room for its browser, or stops before starting one. The suite
 * is the script being run. E2E_FORCE=1 starts it anyway.
 */
export async function roomForThisSuite() {
    if (process.env.E2E_ROOM === 'seen' || process.env.E2E_FORCE === '1') {
        return;
    }

    const name = basename(process.argv[1] ?? '', '.mjs');

    if (!(await waitForRoom(needOf(name)))) {
        console.error(
            `Not started: no room in memory for ${name} (about ${Math.round(needOf(name))} MB). ${memorySaid()}. Close something, or E2E_FORCE=1 to start it anyway.`,
        );
        process.exit(3);
    }

    process.env.E2E_ROOM = 'seen';
}

/**
 * Asks `read` again and again until it answers something true, and answers
 * with that -- or, when `timeout` runs out, with the last thing it said. For
 * whatever arrives when it arrives: a save, an upload, the other person's
 * change. A fixed wait is either too long or, on a busy machine, too short.
 */
export async function until(read, { timeout = 8000, every = 100 } = {}) {
    const end = Date.now() + timeout;

    for (;;) {
        let answer;

        try {
            answer = await read();
        } catch {
            // Not there to be read yet
        }

        if (answer || Date.now() >= end) {
            return answer;
        }

        await new Promise((resolve) => setTimeout(resolve, every));
    }
}

/**
 * Asks `read` until it answers the same thing twice running, and answers with
 * that: for something still finding its place -- a picture taking its size,
 * a board fitting itself to the window.
 */
export async function steady(read, { timeout = 8000, every = 150 } = {}) {
    let before;

    return until(
        async () => {
            const now = await read();
            const same =
                now != null && JSON.stringify(now) === JSON.stringify(before);
            before = now;

            return same ? now : null;
        },
        { timeout, every },
    );
}

/**
 * A page that works hard as it opens -- a design building its shape -- can
 * hold up the live socket's first handshake long enough that it is cut off
 * and made again: not what a suite is about, so left out of its problems --
 * those already there, and any that come later.
 */
export const quiet = ({ problems }) => {
    const cut = (problem) => /failed: WebSocket is closed/.test(problem);

    problems.splice(0, problems.length, ...problems.filter((one) => !cut(one)));

    // And from now on: the socket is often cut off as the page is closed at
    // the end, after the suite has had its say
    const push = problems.push.bind(problems);

    problems.push = (...more) => push(...more.filter((one) => !cut(one)));
};

// Drawn, and Vue's: a page drawn on the server takes no clicks until Vue has
// taken it over
const isUp = () => {
    const app = document.getElementById('app');

    return app?.childElementCount > 0 && Boolean(app.__vue_app__);
};

/** The page's app is up: its first screen is drawn, and can be clicked. */
export const mounted = (page) => page.waitForFunction(isUp);

// What Chrome says of every request in flight when the machine's network
// changes under it -- a container restarted, as bin/deploy restarts them:
// the page's own scripts are cut off and its app never starts. Not the app
// going wrong: the page is asked for again (open)
const NETWORK_CHANGED = /ERR_NETWORK_CHANGED/;

/**
 * Opens `url` and waits for the app to be up -- not for the network to fall
 * quiet, which is half a second of nothing after every page.
 */
export async function open(page, url) {
    for (let cuts = 0; ; cuts++) {
        // Whether its loads were cut off by the network changing (see
        // NETWORK_CHANGED): then it is asked for again, not waited on
        let cut = false;
        const cutOff = (request) => {
            if (NETWORK_CHANGED.test(request.failure()?.errorText ?? '')) {
                cut = true;
            }
        };

        page.on('requestfailed', cutOff);

        try {
            // While the network goes on changing (a few seconds, as
            // containers come back), asked for again until it settles
            const settled = Date.now() + 20000;

            for (let tries = 1; ; tries++) {
                try {
                    await page.goto(url, { waitUntil: 'load' });
                    break;
                } catch (error) {
                    // The page it was on went somewhere of its own just then
                    // -- the dashboard reloads itself when the lists it
                    // shows change, as making a project or a board behind
                    // the scenes does -- and took the visit with it: ask for
                    // it again
                    if (
                        tries < 3 &&
                        /interrupted by another navigation/.test(error.message)
                    ) {
                        continue;
                    }

                    if (
                        NETWORK_CHANGED.test(error.message) &&
                        Date.now() < settled
                    ) {
                        await new Promise((done) => setTimeout(done, 250));
                        continue;
                    }

                    throw error;
                }
            }

            const state = await until(
                async () =>
                    cut ? 'cut' : (await page.evaluate(isUp)) ? 'up' : null,
                { timeout: 30000 },
            );

            if (state === 'cut' && cuts < 10) {
                continue;
            }
        } finally {
            page.off('requestfailed', cutOff);
        }

        // Up -- or, if not by now, said so as before
        await mounted(page);

        return;
    }
}

/** The same, for the page it is already on. */
export async function reopen(page) {
    await page.reload({ waitUntil: 'load' });
    await mounted(page);
}

/** A board's items as the app itself has them kept, by id. */
export const boardKept = (page, ref) =>
    page.evaluate(async (ref) => {
        const board = await (
            await fetch(`/boards/${ref}/content`, {
                headers: { Accept: 'application/json' },
            })
        ).json();

        return Object.fromEntries(
            (board.items ?? []).map((item) => [item.id, item]),
        );
    }, ref);

/**
 * Types a slash command into the note and takes what the menu finds for it,
 * once the menu has caught up with the typing. `title` is what the menu calls
 * it, where that is not the word typed ("pagebreak" finds "Page break").
 */
export async function slash(page, word, title = word) {
    await page.keyboard.type(`/${word}`);

    const found = page.locator(
        '.notion-dropdown .dropdown-item.is-active .item-title',
    );
    await found.waitFor();
    await until(
        async () =>
            (await found.innerText())
                .toLowerCase()
                .includes(title.toLowerCase()),
        { timeout: 600, every: 30 },
    );
    await page.keyboard.press('Enter');
}

/**
 * Waits for the note, board or table on the page to say it is saved: enough
 * before leaving the page or loading it again. Call it once the page shows
 * the change itself.
 *
 * A note or board the collaboration server keeps says "Saved" when that
 * server has the change, and the app is given it a couple of seconds later --
 * so whatever then reads what the app has kept (boardKept(), MCP, tinker, a
 * board shown in a note) asks until() it is there.
 */
export async function saved(page, timeout = 15000) {
    await page.evaluate(
        () =>
            new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(resolve)),
            ),
    );
    await page
        .locator(
            '[data-test="note-status"], [data-test="board-status"], [data-test="table-status"], [data-save-status]',
        )
        .filter({ hasText: /^\s*Saved/ })
        .first()
        .waitFor({ timeout });
}

// What Chrome says of itself, never of the app: its graphics drawing without a
// GPU, headless, the dev server's font preloads on a busy machine, and its
// autoplay rule for a page whose sound waits for a click (the Music studio)
// (with MediaPipe's own logs, which it writes to the console as it starts)
const BROWSER_NOISE =
    /GL Driver Message|GPU stall due to ReadPixels|WebGL: CONTEXT_LOST_WEBGL: loseContext|__laravel_vite_plugin__\/fonts\/.* was preloaded using link preload but not used|The AudioContext was not allowed to start|\b[WIE]\d{4} [\d:.]+ +\d+ [\w.]+\.cc:\d+\]|^INFO: Created TensorFlow Lite/;

// What Chrome says when a page is left while its live socket (Echo) is still
// connecting -- the page going, not the socket failing: a real failure says
// it was refused, or how the handshake went wrong
const LEFT_NOISE =
    /WebSocket connection to .* failed: WebSocket is closed before the connection is established/;

// What the dev server's own client says when a file is edited while a suite
// runs -- someone else at work in the same checkout, not the app going wrong
const DEV_SERVER_NOISE = /\/@vite\/client|^\[vite\] /;

// A pointer drawn on the page where the mouse is, moving there rather than
// jumping, and a ring where it presses: so someone watching a headed run can
// follow what the suite does. On by itself whenever the browser is shown
// (CURSOR=0 leaves it out); never in a headless run. It takes no clicks.
const SHOW_CURSOR =
    process.env.HEADED === '1' && (process.env.CURSOR ?? '1') !== '0';

// FULL=1 with the browser shown: Chrome opens maximized and the page fills
// the whole window, for someone watching, rather than a set 1500x950. Off
// by itself, since some suites go by where things are on a page that size.
const FULL = process.env.HEADED === '1' && process.env.FULL === '1';

// How long a full-screen run leaves the window up after its last step, in
// seconds (LINGER), so whoever watches sees where it ended. Not a wait for
// anything: the suite is done by then.
const LINGER = FULL ? Number(process.env.LINGER ?? 5) : 0;

// READ=n on a full-screen run: each check is written across the foot of the
// page and held there n seconds, for whoever watches to read what was just
// checked and the screen it was checked on. Like LINGER, not a wait for
// anything, and off unless asked for.
const READ = FULL ? Number(process.env.READ ?? 0) : 0;

// Each check across the foot of the page (docker/chrome/pace.mjs, as the browser checks write theirs)
const showCheck = (page, label, passed) =>
    caption(page, label, passed ? 'ok' : 'failed');

// E2E_VIDEO=1: each page the suite opens is filmed (Playwright's WebM), and
// made into an MP4 in SHOTS/<suite>/ once the suite is done (filmsMade())
const FILMED = process.env.E2E_VIDEO === '1';
const SUITE = basename(process.argv[1] ?? 'suite', '.mjs');
const films = [];

/**
 * The films of a filmed run (E2E_VIDEO=1) made into MP4s, once the browser's
 * contexts are closed -- the first page's as <suite>.mp4, any after it
 * numbered -- each said as a line "VIDEO <path>". Nothing when not filmed.
 */
async function filmsMade(browser) {
    if (!FILMED) {
        return;
    }

    // A film is only whole once its context is closed
    await Promise.all(
        browser.contexts().map((context) => context.close().catch(() => {})),
    );

    for (const [i, film] of films.splice(0).entries()) {
        const webm = await film.path().catch(() => null);

        if (!webm || !existsSync(webm)) {
            continue;
        }

        const mp4 = `${SHOTS}/${SUITE}/${SUITE}${i ? `-${i + 1}` : ''}.mp4`;

        try {
            execFileSync(
                'ffmpeg',
                [
                    '-loglevel',
                    'error',
                    '-y',
                    '-i',
                    webm,
                    '-c:v',
                    'libx264',
                    '-pix_fmt',
                    'yuv420p',
                    '-movflags',
                    '+faststart',
                    '-threads',
                    '4',
                    mp4,
                ],
                { stdio: ['ignore', 'ignore', 'pipe'] },
            );
            rmSync(webm, { force: true });
            console.log(`VIDEO ${mp4}`);
        } catch (error) {
            // The WebM is kept, and said, when it could not be made an MP4
            console.log(`VIDEO ${webm}`);
            console.error(
                `the film could not be made an MP4: ${String(error.stderr ?? error.message).split('\n')[0]}`,
            );
        }
    }
}

/** What Chrome is started with: maximized, for a full-screen run. */
// Chrome asks before a page reaches this machine's own addresses (Local
// Network Access) -- a page answered by page.route() counts as from outside --
// and a prompt nobody answers holds those requests up
export const LAUNCH_ARGS = [
    '--disable-features=LocalNetworkAccessChecks',
    // Muted is not enough: a page with an AudioContext still opens a stream on
    // the machine's default output, which takes over Bluetooth headphones
    // shared with a phone. A hidden run has no sound to give; its clock runs.
    ...(process.env.HEADED === '1' ? [] : ['--disable-audio-output']),
    ...(FULL ? ['--start-maximized'] : []),
];

// On a full-screen run, how long the drawn pointer takes to glide to where
// the mouse goes, in ms -- long enough to follow it from one thing to the next
const GLIDE = FULL ? 350 : 160;

// Drawn as the tours of the app draw it (resources/js/features/browser/cursor.js),
// following the real mouse
const CURSOR = `(${String((draw, glide) => {
    const follow = () => {
        if (!document.body || document.getElementById('e2e-cursor')) {
            return;
        }

        const cursor = draw();
        addEventListener(
            'mousemove',
            (event) => cursor.moveTo(event.clientX, event.clientY, glide),
            true,
        );
        addEventListener(
            'mousedown',
            (event) => cursor.press(event.clientX, event.clientY),
            true,
        );
    };

    if (document.readyState === 'loading') {
        addEventListener('DOMContentLoaded', follow);
    } else {
        follow();
    }
})})(${String(drawCursor)}, ${GLIDE})`;

/**
 * A full-screen run is watched: the mouse goes to what it clicks or hovers,
 * and waits for the drawn pointer to get there, before it presses -- so the
 * press is seen where and when it happens, not after what it chose has
 * already changed; and what is filled in is typed, key by key. Like LINGER,
 * waits only for whoever watches, and only on a FULL run.
 */
function watched(page) {
    const Locator = Object.getPrototypeOf(page.locator('body'));

    if (Locator.watched) {
        return;
    }

    const { click, hover, fill } = Locator;

    Object.assign(Locator, {
        watched: true,
        async click(options) {
            await glideTo(this, GLIDE);

            return click.call(this, options);
        },
        async hover(options) {
            await glideTo(this, GLIDE);

            return hover.call(this, options);
        },
        async fill(value, options) {
            await glideTo(this, GLIDE);

            // Through the unpatched click and fill, so it glides only the once
            return typeInto(this, value, 45, {
                click: (o) => click.call(this, o),
                fill: (v, o) => fill.call(this, v, o),
                options,
            });
        },
    });
}

/**
 * A page signed in as `email`, by a session kept from the last time -- the
 * form is filled in only when there is none yet, or it has run out. Opens
 * `path` once signed in.
 */
async function signedIn(
    browser,
    base,
    email,
    password,
    path,
    viewport,
    watch = () => {},
    // Pixels drawn for each one of the page's: 2 for a picture worth keeping
    deviceScaleFactor = 1,
) {
    mkdirSync(SHOTS, { recursive: true });
    mkdirSync(KEPT, { recursive: true });
    const kept = `${KEPT}/session-${email}.json`;
    // A full-screen run takes the window's own size, which no pixel ratio can be set beside
    const screen = {
        ...(FULL ? { viewport: null } : { viewport, deviceScaleFactor }),
        // Filmed at the page's own size, or Playwright's when it has none
        ...(FILMED
            ? {
                  recordVideo: {
                      dir: `${SHOTS}/${SUITE}`,
                      ...(FULL ? {} : { size: viewport }),
                  },
              }
            : {}),
    };

    // A fresh context's first page, signed in. Once in a while the page is
    // gone before it is up ("Target page, context or browser has been
    // closed") with nothing on this side closing it: a new context is made
    // and it is tried again, once. A browser that has gone altogether -- the
    // machine short of memory (journalctl -u earlyoom) -- is said as such.
    for (let tries = 1; ; tries++) {
        let context;

        try {
            context = await browser.newContext({
                ...screen,
                storageState: kept,
            });
        } catch {
            context = await browser.newContext(screen);
        }

        try {
            const opened = await firstPage(context);

            // Only a page that opened: a try given up on leaves no film
            if (FILMED && opened.page.video()) {
                films.push(opened.page.video());
            }

            return opened;
        } catch (error) {
            const gone = /has been closed|Target closed/.test(error.message);
            const unfinished = context.pages().map((page) => page.video());

            await context.close().catch(() => {});
            // (its film, if filmed, no use to anyone)
            await Promise.all(
                unfinished.map((film) => film?.delete().catch(() => {})),
            );

            if (!browser.isConnected()) {
                throw new Error(
                    `the browser went away while signing in (short of memory? see journalctl -u earlyoom): ${error.message.split('\n')[0]}`,
                );
            }

            if (!gone || tries >= 2) {
                throw error;
            }
        }
    }

    async function firstPage(context) {
        if (SHOW_CURSOR) {
            await context.addInitScript(CURSOR);
        }

        const page = await context.newPage();
        watch(page);

        if (FULL) {
            watched(page);
        }
        await open(page, `${base}${path}`);

        if (new URL(page.url()).pathname === '/login') {
            await page.getByLabel('Email address').fill(email);
            await page.getByLabel('Password', { exact: true }).fill(password);
            await page.getByRole('button', { name: /log in/i }).click();
            // Back to where it was going, or the dashboard
            await page.waitForURL((url) => url.pathname !== '/login');
            await context.storageState({ path: kept });
            await open(page, `${base}${path}`);
        }

        return { context, page };
    }
}

/**
 * Opens the app at `path` with somebody signed in, and hands back the page
 * along with the helpers every board suite needs.
 */
export async function openBoard(path = '/demo/konva', size = {}) {
    const results = [];
    const problems = [];

    // Room for its browser first, on a machine with other things on it
    await roomForThisSuite();
    const browser = await chromium.launch({
        channel: 'chrome',
        headless: process.env.HEADED !== '1',
        slowMo: Number(process.env.SLOWMO ?? 40),
        // A suite may add its own: a fake camera, say
        args: [...LAUNCH_ARGS, ...(size.args ?? [])],
    });
    const { page } = await signedIn(
        browser,
        APP,
        WHO.email,
        WHO.password,
        path,
        { width: size.width ?? 1500, height: size.height ?? 950 },
        (page) => {
            page.on('console', (message) => {
                if (
                    (message.type() === 'error' ||
                        message.type() === 'warning') &&
                    !BROWSER_NOISE.test(message.text()) &&
                    !DEV_SERVER_NOISE.test(message.text()) &&
                    !LEFT_NOISE.test(message.text()) &&
                    !NETWORK_CHANGED.test(message.text())
                ) {
                    // (a resource that failed to load is named: the message
                    // only ever says that one did)
                    const from = /Failed to load resource/.test(message.text())
                        ? ` (${message.location().url.slice(0, 140)})`
                        : '';

                    problems.push(
                        `console.${message.type()}: ${message.text().slice(0, 160)}${from}`,
                    );
                }
            });
            // (with where it was thrown, which the message alone never says)
            page.on('pageerror', (error) => {
                if (DEV_SERVER_NOISE.test(error.stack ?? '')) {
                    return;
                }

                problems.push(
                    `pageerror: ${error.message.slice(0, 160)}${
                        (error.stack ?? '').split('\n')[1]
                            ? ` (${error.stack.split('\n')[1].trim().slice(0, 140)})`
                            : ''
                    }`,
                );
            });
        },
        size.scale,
    );

    // How long each check took to get to, since the one before it
    const gaps = [];
    let last = Date.now();

    const check = (label, passed, detail = '') => {
        gaps.push({ label, took: Date.now() - last });
        last = Date.now();
        results.push(
            `${passed ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`,
        );

        // E2E_LIVE=1: each check said as it happens too, for run.mjs to follow
        if (process.env.E2E_LIVE === '1') {
            console.log(`LIVE ${results.at(-1)}`);
        }

        if (!passed) {
            problems.push(label);
        }

        if (READ > 0) {
            void showCheck(page, label, passed);
        }
    };

    /**
     * A check of something that arrives when it arrives: `read` is asked until
     * it answers true, and fails only once it has had long enough. `detail`
     * may be a function, asked once the waiting is over.
     */
    const soon = async (label, read, detail = '', options) => {
        const answer = await until(read, options);

        check(
            label,
            !!answer,
            typeof detail === 'function' ? await detail() : detail,
        );

        if (READ > 0) {
            await new Promise((resolve) => setTimeout(resolve, READ * 1000));
        }

        return answer;
    };

    const board = boardOn(page);

    if (size.canvas !== false) {
        await board.ready();
    }

    // Tidying a suite asks for, done even when it falls over part way
    const cleanups = [];
    const afterwards = (cleanup) => cleanups.push(cleanup);

    const done = async () => {
        // Left up a moment for someone watching, as the suite left it, before it is tidied away
        if (LINGER > 0) {
            await new Promise((resolve) => setTimeout(resolve, LINGER * 1000));
        }

        for (const cleanup of cleanups.reverse()) {
            try {
                await cleanup();
            } catch (error) {
                problems.push(
                    `cleanup: ${error.message.split('\n')[0].slice(0, 160)}`,
                );
            }
        }

        await filmsMade(browser);
        await browser.close();
        console.log(results.join('\n'));

        // E2E_TIMES=1: where this suite's time went, the slowest stretches first
        if (process.env.E2E_TIMES === '1') {
            for (const { label, took } of gaps
                .sort((a, b) => b.took - a.took)
                .slice(0, 6)) {
                console.log(
                    `TIME  ${(took / 1000).toFixed(1)}s  up to: ${label}`,
                );
            }
        }

        console.log(
            'problems:',
            problems.length ? problems.join('; ') : 'none',
        );

        return problems.length;
    };

    return {
        browser,
        page,
        results,
        problems,
        check,
        soon,
        ...board,
        afterwards,
        done,
    };
}

/**
 * The helpers for working a board on a page -- anyone's page, so a second
 * person in the same suite can draw too. Call ready() once a board is open.
 */
export function boardOn(page) {
    // Where the canvas sits on screen. A page that has no board on it yet --
    // the list, say -- says so, and calls ready() once one is open.
    const view = { box: null };

    const ready = async () => {
        await page.waitForSelector('canvas');

        // The board fits itself to the window a moment after it opens: it is
        // ready once the camera has stopped moving
        let seen = null;
        let since = Date.now();

        await until(
            async () => {
                const now = await page
                    .locator('[data-camera]')
                    .first()
                    .getAttribute('data-camera');

                if (now !== seen) {
                    seen = now;
                    since = Date.now();
                }

                return Date.now() - since >= 350;
            },
            { every: 50 },
        );
        view.box = await page.locator('[data-zoom]').boundingBox();

        return view.box;
    };

    /** A point a fraction of the way across the canvas, in screen coordinates. */
    const at = (across, down) => ({
        x: view.box.x + view.box.width * across,
        y: view.box.y + view.box.height * down,
    });

    /** Where the camera is, as the canvas reports it. */
    const camera = async () => {
        const [x, y, scale] = (
            await page.locator('[data-camera]').getAttribute('data-camera')
        )
            .split(',')
            .map(Number);

        return { x, y, scale };
    };

    /** A point on the board, in screen coordinates. */
    const screenOf = async (boardX, boardY) => {
        const at = await camera();
        // Measured again: bringing a control into view in a long panel can
        // scroll the page under the canvas by a few pixels
        view.box =
            (await page.locator('[data-zoom]').boundingBox()) ?? view.box;

        return {
            x: view.box.x + boardX * at.scale + at.x,
            y: view.box.y + boardY * at.scale + at.y,
        };
    };

    const rows = (group) =>
        page.locator(
            group
                ? `[data-test="layers"] .layers-row[data-group="${group}"]`
                : '[data-test="layers"] .layers-row',
        );

    const layerNames = async (group) =>
        (await rows(group).allInnerTexts()).map((text) => text.trim());

    const inspectorTitle = async () =>
        (
            await page.locator('[data-test="inspector-title"]').innerText()
        ).trim();

    const link = async () =>
        (await page.locator('[data-test="connector-link"]').count())
            ? (
                  await page.locator('[data-test="connector-link"]').innerText()
              ).trim()
            : '(none)';

    /** How many things are on the board, as the inspector counts them. */
    const itemCount = async () =>
        Number(
            (await page.locator('[data-test="inspector"]').innerText()).match(
                /(\d+) items/,
            )?.[1] ?? 0,
        );

    /** The selection's x, y, width and height, as the inspector shows them. */
    // They are kept in a fold, shut unless somebody wants them: read, they
    // answer shut or open
    const fields = async () => {
        const [x, y, width, height] = await Promise.all(
            ['x', 'y', 'width', 'height'].map((name) =>
                page.locator(`[data-test="prop-${name}"]`).inputValue(),
            ),
        );

        return { x: +x, y: +y, w: +width, h: +height };
    };

    /** Types one of them -- "x", "y", "width", "height" -- opening the fold first. */
    const setField = async (name, value) => {
        const fold = page.locator('[data-test="geometry"]');

        if ((await fold.getAttribute('data-state')) !== 'open') {
            await fold.locator('[data-fold-toggle]').click();
            // The panel is drawn again once it has opened, and what was
            // typed before that would be drawn over
            await page.evaluate(
                () =>
                    new Promise((resolve) =>
                        requestAnimationFrame(() =>
                            requestAnimationFrame(resolve),
                        ),
                    ),
            );
        }

        const input = page.locator(`[data-test="prop-${name}"]`);
        await input.fill(String(value));
        await input.press('Enter');
    };

    /** How much of the canvas is painted -- a cheap "did anything change". */
    const painted = () =>
        page.evaluate(() => {
            let count = 0;

            for (const canvas of document.querySelectorAll('canvas')) {
                const { data } = canvas
                    .getContext('2d')
                    .getImageData(0, 0, canvas.width, canvas.height);

                for (let index = 3; index < data.length; index += 4) {
                    if (data[index] > 0) {
                        count++;
                    }
                }
            }

            return count;
        });

    /** A picture of one board rectangle, for comparing what moved. */
    const shot = async ({ x, y, w, h }) => {
        const at = await camera();

        return page.screenshot({
            clip: {
                x: view.box.x + x * at.scale + at.x,
                y: view.box.y + y * at.scale + at.y,
                width: w * at.scale,
                height: h * at.scale,
            },
        });
    };

    /**
     * Picks a tool off the rail -- or, for one of the many shapes, out of the
     * flyout the rail's shapes button opens.
     */
    const pick = async (tool) => {
        const onRail = page.locator(
            `[data-test="shape-library"] > [data-test="tool-${tool}"]`,
        );

        if (await onRail.count()) {
            await onRail.click();

            return;
        }

        // A flyout still closing from the last pick is not one to click in
        const flyout = page.locator(
            '[data-test="shape-flyout"][data-state="open"]',
        );

        if (!(await flyout.count())) {
            await page.locator('[data-test="tool-shapes"]').click();
        }

        await flyout.waitFor();

        // One of a set kept folded until wanted (UML, architecture): unfold
        const wanted = flyout.locator(`[data-test="tool-${tool}"]`);

        if (!(await wanted.count())) {
            const folded = flyout.locator(
                '.library-fold[aria-expanded="false"]',
            );

            while (await folded.count()) {
                await folded.first().click();
            }
        }

        await wanted.click();
        await page
            .locator('[data-test="shape-flyout"]')
            .waitFor({ state: 'detached' });
    };

    /** Draws something with a tool, and reports the box it ended up with. */
    const draw = async (tool, fromX, fromY, across = 0.1, down = 0.12) => {
        await pick(tool);
        await page.mouse.move(at(fromX, fromY).x, at(fromX, fromY).y);
        await page.mouse.down();
        await page.mouse.move(
            at(fromX + across, fromY + down).x,
            at(fromX + across, fromY + down).y,
            { steps: 6 },
        );
        await page.mouse.up();
        await page.waitForTimeout(250);

        const drawn = await fields();
        await page.keyboard.press('Escape');

        return drawn;
    };

    /**
     * Draws something over a box given in board units, wherever the camera
     * has put it -- for a suite that needs to land on a particular frame.
     */
    const drawAt = async (tool, x, y, w, h) => {
        const at = await camera();
        const corner = await screenOf(x, y);

        return draw(
            tool,
            (corner.x - view.box.x) / view.box.width,
            (corner.y - view.box.y) / view.box.height,
            (w * at.scale) / view.box.width,
            (h * at.scale) / view.box.height,
        );
    };

    /** Draws a connector between the middles of two boxes. */
    const join = async (from, to, ends) => {
        // Nothing left selected: a selection's rotate handle can sit right
        // where the line is meant to start, zoomed out
        await page.keyboard.press('Escape');
        await page.locator('[data-test="tool-arrow"]').click();

        const start =
            ends?.from ??
            (await screenOf(from.x + from.w / 2, from.y + from.h / 2));
        const finish =
            ends?.to ?? (await screenOf(to.x + to.w / 2, to.y + to.h / 2));

        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move((start.x + finish.x) / 2, start.y, { steps: 6 });
        await page.mouse.move(finish.x, finish.y, { steps: 6 });
        await page.mouse.up();
        await page.waitForTimeout(400);
        await page.locator('[data-test="tool-select"]').click();
    };

    /** Writes on whatever is under the point, the way a person would. */
    const label = async (point, words) => {
        await page.mouse.dblclick(point.x, point.y);
        await page.waitForTimeout(350);
        await page.keyboard.type(words);
        // Escape throws the typing away; Enter is what commits it
        await page.keyboard.press('Enter');
        await page.waitForTimeout(350);
    };

    /** Which face a connector end is pinned to, as the inspector shows it. */
    const pinnedSide = async (end) =>
        (await page
            .locator(`[data-test="side-${end}"]`)
            .getAttribute('data-value')) || 'auto';

    return {
        view,
        ready,
        at,
        camera,
        screenOf,
        pick,
        rows,
        layerNames,
        inspectorTitle,
        link,
        itemCount,
        fields,
        setField,
        painted,
        shot,
        draw,
        drawAt,
        join,
        label,
        pinnedSide,
    };
}

/**
 * Runs a suite: opens the board, hands it the helpers, and always reports --
 * a suite that falls over still says what had passed before it did.
 */
export async function runBoard(path, suite, size) {
    const board = await openBoard(path, size);

    try {
        await suite(board);
    } catch (error) {
        board.problems.push(
            `threw: ${error.message.split('\n')[0].slice(0, 200)}`,
        );
        board.results.push('FAIL  the suite got this far and threw');
    }

    const failures = await board.done();

    process.exitCode = failures ? 1 : 0;

    return failures;
}

/**
 * A second person, signed in in a browser context of their own -- someone to
 * share a project with. Close the context when done.
 */
export async function signIn(
    browser,
    base,
    email,
    password = 'password',
    path = '/dashboard',
) {
    return signedIn(browser, base, email, password, path, {
        width: 1500,
        height: 950,
    });
}

/**
 * A new project of the signed-in account's, with `email` in it in `role`.
 * Answers with its ref_id and the app's origin; deleteProject() takes it away
 * again. Made behind the scenes, since for the suites that call this it is
 * only where they start: projects.mjs and members.mjs are the ones that make
 * a project and add to it the way a person does.
 */
export async function shareProject(page, name, email, role = 'editor') {
    const project = tinker(
        `$p = App\\Models\\Project::start(App\\Models\\User::where('email', '${WHO.email}')->firstOrFail(), '${name}'); $p->members()->attach(App\\Models\\User::where('email', '${email}')->firstOrFail(), ['role' => '${role}']); echo $p->getRouteKey();`,
    );

    return { project, base: new URL(page.url()).origin };
}

/** Deletes a project made by shareProject(). */
export async function deleteProject(page, base, project) {
    tinker(
        `App\\Models\\Project::where((new App\\Models\\Project)->getRouteKeyName(), '${project}')->first()?->delete(); echo 'ok';`,
    );
}

/**
 * Deletes something by its path (a board, a note, a Drive file), the way the
 * app's own forms would -- for tidying up what a suite made.
 */
/**
 * An app in the sidebar, by its whole name as shown ("Whiteboards", "Notes"):
 * its family opened first when it is folded inside one, then clicked.
 */
export async function openApp(page, name) {
    const link = page
        .locator('[data-sidebar="menu-button"]', {
            hasText: new RegExp(`^\\s*${name}\\s*$`),
        })
        .first();

    if (!(await link.isVisible())) {
        const family = await link.evaluate(
            (one) => one.closest('[data-family-apps]')?.dataset.familyApps,
        );

        if (family) {
            await page
                .locator(
                    `[data-family="${family}"] [data-test="sidebar-family"]`,
                )
                .click();
        }
    }

    await link.click();
}

export async function removeAt(page, path) {
    await page.evaluate(async (path) => {
        const token = decodeURIComponent(
            document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
        );
        // The app answers with a redirect, which is not for a script
        await fetch(path, {
            method: 'DELETE',
            headers: { 'X-XSRF-TOKEN': token },
            redirect: 'manual',
        });
    }, path);
}

/**
 * Six seconds of moving colour bars and a tone, as an MP4: enough to seek
 * about in. Made once with ffmpeg, kept in SHOTS for the runs after, and
 * answered with as its path.
 */
export function clip() {
    const path = `${SHOTS}/clip.mp4`;

    if (!existsSync(path)) {
        mkdirSync(SHOTS, { recursive: true });
        execFileSync('ffmpeg', [
            '-loglevel',
            'error',
            '-y',
            '-f',
            'lavfi',
            '-i',
            'testsrc2=size=640x360:rate=25:duration=6',
            '-f',
            'lavfi',
            '-i',
            'sine=frequency=440:duration=6',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-shortest',
            '-movflags',
            '+faststart',
            path,
        ]);
    }

    return path;
}

const APP_CONTAINER = process.env.E2E_APP_CONTAINER ?? 'zyrenn-app-1';

/** Runs PHP in the app's container and answers with the last line it printed. */
export const tinker = (php) =>
    execFileSync(
        'docker',
        ['exec', APP_CONTAINER, 'php', 'artisan', 'tinker', '--execute', php],
        { encoding: 'utf8' },
    )
        .trim()
        .split('\n')
        .pop();

/**
 * A file on this machine put in the test account's Drive behind the scenes,
 * as `name` -- for a suite whose subject is what is done with it, not the
 * upload. Answers with its ref_id; the file and anything the account made
 * after it are taken away when the suite is done (`afterwards`).
 */
export function putInDrive({ afterwards }, file, name, mime) {
    const me = `App\\Models\\User::where('email', '${WHO.email}')->first()`;
    const before = Number(tinker(`echo ${me}->driveFiles()->max('id') ?? 0;`));
    const inside = `/tmp/put-in-drive-${process.pid}-${before}`;
    execFileSync('docker', ['cp', file, `${APP_CONTAINER}:${inside}`]);
    afterwards(() => {
        execFileSync('docker', ['exec', APP_CONTAINER, 'rm', '-f', inside]);
        tinker(
            `${me}->driveFiles()->withTrashed()->where('id', '>', ${before})->get()->each->forceDelete(); ` +
                `${me}->driveFolders()->where('name', 'Photo editor parts')->whereDoesntHave('files')->delete(); echo 'ok';`,
        );
    });

    return tinker(
        `$u = ${me}; $f = App\\Models\\Drive\\DriveFile::store(new Illuminate\\Http\\UploadedFile('${inside}', '${name}', '${mime}', null, true), $u, null, $u); echo $f->ref_id;`,
    );
}

/**
 * The photo editor's size and format, out: behind a button by Save where
 * there is room for the menus, always there on a phone.
 */
export async function photoSaveOptions(page) {
    const size = page.locator('[data-test="save-size"]');

    if (!(await size.count())) {
        await page.locator('[data-test="photo-save-options"]').click();
        await size.waitFor();
    }
}

/**
 * A browser check run for real in the server's browser (docker/chrome):
 * `steps` made a suite of the test account's -- with `values` its hidden
 * ones -- run quick, and taken away again when the suite is done. Answers
 * with how it ended, the first step that did not go through ("3: Click ...
 * -- why"), and how many did.
 */
export async function serverCheck({ afterwards }, title, steps, values = []) {
    const php = (value) =>
        JSON.stringify(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${WHO.email}')->first();
         $s = (new App\\Models\\Browser\\BrowserSuite(['title' => '${title} ${Date.now()}', 'checks' => []]))->ownedBy($u, $u);
         $s->take(['checks' => [['title' => '${title}', 'steps' => json_decode('${php(steps)}', true)]], 'values' => json_decode('${php(values)}', true)])->save();
         echo $s->ref_id;`.replace(/\n\s*/g, ' '),
    );

    afterwards(() =>
        tinker(
            `App\\Models\\Browser\\BrowserSuite::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
        ),
    );

    const run = tinker(
        `$s = App\\Models\\Browser\\BrowserSuite::where('ref_id', '${ref}')->first(); $r = App\\Support\\Browser\\SuiteRun::start($s, $s->creator, App\\Support\\Browser\\SuiteRun::settings('quick')); App\\Jobs\\RunBrowserChecks::dispatch($r->id); echo $r->ref_id;`,
    );
    const found = `App\\Models\\Browser\\BrowserRun::where('ref_id', '${run}')->first()`;
    const state = () => tinker(`echo ${found}->state;`);
    await until(async () => ['passed', 'failed'].includes(state()), {
        timeout: 90000,
        every: 1000,
    });

    return {
        state: state(),
        failed: tinker(
            `foreach (${found}->results as $c) foreach ($c['steps'] ?? [] as $i => $st) if (! ($st['ok'] ?? false)) { echo ($i + 1).': '.($st['say'] ?? '').' -- '.($st['error'] ?? ''); break 2; }`,
        ),
        done: Number(
            tinker(
                `echo collect(${found}->results[0]['steps'] ?? [])->where('ok', true)->count();`,
            ),
        ),
    };
}

/**
 * A note for the test account, made over the app's own MCP endpoint
 * (/mcp/user) with a token of its own. The token and the note are taken away
 * again when the suite is done. Answers with the note's ref_id.
 */
export async function makeNote({ page, afterwards }, title, markdown) {
    const base = new URL(page.url()).origin;
    const tokenName = `e2e ${title}`;
    const user = `App\\Models\\User::where('email', '${WHO.email}')->first()`;

    const token = tinker(
        `echo ${user}->createToken('${tokenName}', ['mcp'])->plainTextToken;`,
    );
    afterwards(() =>
        tinker(`${user}->tokens()->where('name', '${tokenName}')->delete();`),
    );

    const response = await fetch(`${base}/mcp/user`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: {
                name: 'create-note',
                arguments: { title, markdown },
            },
        }),
    });
    const ref = (await response.json()).result.structuredContent.ref_id;
    afterwards(() =>
        tinker(
            `App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()?->delete();`,
        ),
    );

    return ref;
}

/**
 * An exercise of the test account's, made behind the scenes: `questions` as
 * Questions::clean takes them, `settings` as Settings::of does. Taken away
 * again, tries and all, when the suite is done. Answers with its ref_id.
 */
export function makeExercise(
    { afterwards },
    title,
    questions,
    { intro = "Use Ohm's law.", settings = {} } = {},
) {
    // As PHP reads a string in single quotes
    const php = (value) => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${WHO.email}')->first();
         $e = (new App\\Models\\Exercise\\Exercise(['title' => '${php(title)}', 'intro' => '${php(intro)}']))->ownedBy($u, $u);
         $e->questions = App\\Support\\Exercise\\Questions::clean(json_decode('${php(JSON.stringify(questions))}', true));
         $e->settings = json_decode('${php(JSON.stringify(settings))}', true);
         $e->save(); echo $e->ref_id;`.replace(/\n\s*/g, ' '),
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
        ),
    );

    return ref;
}

/**
 * What a viewer's canvas shows, shrunk to 64 × 64: how many points are not
 * its background (read in a corner), how many are red, and a hash of the
 * whole, which changes when the model is turned.
 */
export const look = (page, within, nth = 0) =>
    page.evaluate(
        ([within, nth]) => {
            const canvas = document.querySelectorAll(`${within} canvas`)[nth];

            if (!canvas || !canvas.width) {
                return null;
            }

            const small = document.createElement('canvas');
            small.width = small.height = 64;
            const context = small.getContext('2d');
            context.drawImage(canvas, 0, 0, 64, 64);
            const data = context.getImageData(0, 0, 64, 64).data;
            let drawn = 0;
            let red = 0;
            let hash = 0;

            for (let i = 0; i < data.length; i += 4) {
                const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
                drawn +=
                    Math.abs(r - data[0]) +
                        Math.abs(g - data[1]) +
                        Math.abs(b - data[2]) >
                    40
                        ? 1
                        : 0;
                red += r > 140 && g < 90 && b < 90 ? 1 : 0;
                hash = (hash * 31 + r + g * 7 + b * 13) | 0;
            }

            return { drawn, red, hash };
        },
        [within, nth],
    );

// ---- The workflow editor's step palette ----

/**
 * One of the palette's groups opened, by its name ("GitHub", "Data"): its
 * steps are then in a section headed by that name, which is given back.
 */
export async function paletteGroup(page, title) {
    const palette = page.locator('[data-step-palette]');
    await palette.locator('[data-palette-search]').fill('');
    const back = palette.locator('[data-palette-back]');

    if (await back.count()) {
        await back.click();
    }

    await palette.locator(`[data-palette-title="${title}"]`).click();

    return palette.locator('[data-palette-open]');
}

/** A kind of step in the palette, found by its kind ("logic.if"), ready to click or drag. */
export async function paletteStep(page, kind) {
    const palette = page.locator('[data-step-palette]');
    await palette.locator('[data-palette-search]').fill(kind);

    return palette.locator(`[data-palette-step="${kind}"]`);
}

/** The names of the palette's groups, in order, as the list of them shows them. */
export async function paletteGroups(page) {
    const palette = page.locator('[data-step-palette]');
    await palette.locator('[data-palette-search]').fill('');
    const back = palette.locator('[data-palette-back]');

    if (await back.count()) {
        await back.click();
    }

    return palette
        .locator('[data-palette-title]')
        .evaluateAll((rows) => rows.map((row) => row.dataset.paletteTitle));
}

/** YouTube's player and pictures, answered here: a suite never reaches YouTube. */
export const noYouTube = (page) =>
    page.route(
        /^https:\/\/([a-z0-9-]+\.)*(youtube-nocookie\.com|youtube\.com|ytimg\.com|youtu\.be)\//,
        (route) =>
            route.fulfill(
                route.request().resourceType() === 'image'
                    ? {
                          contentType: 'image/svg+xml',
                          body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="#c33"/></svg>',
                      }
                    : {
                          contentType: 'text/html',
                          body: '<body style="margin:0;background:#222"></body>',
                      },
            ),
    );
