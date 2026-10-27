/**
 * A check done on a real Android device: steps by the words on its screen,
 * as a person does them -- open an app, tap, type, scroll, go back, expect
 * to see -- and the device's own settings a test needs (airplane mode,
 * Wi-Fi, turned, phone width). Whatever a check changes on the device is
 * put back when it ends, however it ends. Filmed by the device's own screen
 * recorder, with the steps' notes laid on as captions; the device's crash log
 * and the app's own log kept with it.
 */
import { spawn, execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    KEYS,
    adb,
    empty,
    find,
    layout,
    pick,
    picture,
    quoted,
    sh,
    shows,
    sleep,
    swipe,
    tap,
    thingsOn,
    type,
} from './adb.mjs';

/** Where the app is reached from here, for a file a step installs. */
const ORIGIN = (process.env.APP_ORIGIN || 'http://web:8080').replace(/\/$/, '');

const STEP_DEFAULT = 10000;
const CHECK_DEFAULT = 180000;

// ------------------------------------------------------------------ One at a time

/**
 * Each device does one thing at a time: a check, a look, or a check being
 * built on it, which holds it until it is closed.
 */
const turns = new Map();

async function turnOf(serial, waitMs, busy) {
    const started = Date.now();

    for (;;) {
        const held = turns.get(serial);

        if (!held) {
            let done;
            const turn = new Promise((resolve) => (done = resolve));
            turns.set(serial, turn);

            return () => {
                if (turns.get(serial) === turn) {
                    turns.delete(serial);
                }

                done();
            };
        }

        if (Date.now() - started > waitMs) {
            throw Object.assign(new Error(busy), { status: 409 });
        }

        await Promise.race([held, sleep(500)]);
    }
}

// ------------------------------------------------------------------ Stopping

/** Checks under way, by the token the app knows each by, to stop part way. */
const running = new Map();

export function stopCheck(token) {
    const one = running.get(token);

    if (one) {
        one.halted = true;
    }

    return Boolean(one);
}

// ------------------------------------------------------------------ Settings put back

/**
 * A setting a step changes, read first the first time, so it is put back as
 * it was when the check ends.
 */
const SETTINGS = {
    airplane: {
        read: 'settings get global airplane_mode_on',
        set: (on) =>
            `cmd connectivity airplane-mode ${on ? 'enable' : 'disable'}`,
        back: (was) =>
            `cmd connectivity airplane-mode ${was.trim() === '1' ? 'enable' : 'disable'}`,
    },
    wifi: {
        read: 'settings get global wifi_on',
        set: (on) => `svc wifi ${on ? 'enable' : 'disable'}`,
        back: (was) => `svc wifi ${was.trim() === '0' ? 'disable' : 'enable'}`,
    },
    touches: {
        read: 'settings get system show_touches',
        set: (on) => `settings put system show_touches ${on ? 1 : 0}`,
        back: (was) =>
            `settings put system show_touches ${was.trim() === '1' ? 1 : 0}`,
    },
    rotation: {
        read: 'echo $(settings get system accelerometer_rotation) $(settings get system user_rotation)',
        back: (was) => {
            const [auto, turned] = was.trim().split(/\s+/);

            return `settings put system user_rotation ${/^\d$/.test(turned) ? turned : 0}; settings put system accelerometer_rotation ${auto === '1' ? 1 : 0}`;
        },
    },
    width: {
        read: 'wm density',
        back: (was) => {
            const override = /Override density:\s*(\d+)/.exec(was)?.[1];

            return override ? `wm density ${override}` : 'wm density reset';
        },
    },
};

async function changing(ctx, name) {
    if (!ctx.changed.has(name)) {
        ctx.changed.set(
            name,
            String(await sh(ctx.serial, SETTINGS[name].read)),
        );
    }
}

/** Every setting changed put back as it was, the last changed first. */
async function putBack(ctx) {
    for (const [name, was] of [...ctx.changed].reverse()) {
        await sh(ctx.serial, SETTINGS[name].back(was)).catch(() => {});
    }

    ctx.changed.clear();
}

// ------------------------------------------------------------------ Steps

const on = (text) =>
    /^(on|yes|true|1|enable|enabled)$/i.test(String(text ?? '').trim());

async function setting(ctx, step) {
    const what = String(step.target ?? '')
        .trim()
        .toLowerCase();
    const to = String(step.text ?? '')
        .trim()
        .toLowerCase();

    switch (what) {
        case 'airplane':
        case 'wifi':
        case 'touches':
            await changing(ctx, what);
            await sh(ctx.serial, SETTINGS[what].set(on(to)));

            // The network takes a moment to follow
            return sleep(what === 'touches' ? 0 : 1500);
        case 'rotation': {
            await changing(ctx, 'rotation');
            const turned = {
                portrait: 0,
                landscape: 1,
                'portrait upside down': 2,
                'landscape left': 3,
            }[to];

            if (to === 'auto') {
                await sh(
                    ctx.serial,
                    'settings put system accelerometer_rotation 1',
                );
            } else if (turned !== undefined) {
                await sh(
                    ctx.serial,
                    `settings put system accelerometer_rotation 0; settings put system user_rotation ${turned}`,
                );
            } else {
                throw new Error(
                    `Turn it to "portrait", "landscape" or "auto", not "${step.text}".`,
                );
            }

            ctx.seen = null;

            return sleep(1500);
        }
        case 'width': {
            await changing(ctx, 'width');

            if (to === 'reset' || to === 'own' || to === 'tablet') {
                await sh(ctx.serial, 'wm density reset');
            } else {
                // A phone's width, about 390 points across, whatever the screen
                const size = String(await sh(ctx.serial, 'wm size'));
                const sides = [...size.matchAll(/(\d+)x(\d+)/g)].at(-1);
                const narrow = sides ? Math.min(+sides[1], +sides[2]) : 1080;
                const points = to === 'phone' ? 390 : Number.parseInt(to, 10);

                if (!Number.isFinite(points) || points < 240 || points > 1600) {
                    throw new Error(
                        `Give the width as "phone", "reset" or points across (240 to 1600), not "${step.text}".`,
                    );
                }

                await sh(
                    ctx.serial,
                    `wm density ${Math.round((narrow * 160) / points)}`,
                );
            }

            ctx.seen = null;

            return sleep(1500);
        }
        default:
            throw new Error(
                `There is no setting "${step.target}": airplane, wifi, rotation, width or touches.`,
            );
    }
}

/** The screen as it is now: read once, until something is done to it. */
async function seen(ctx) {
    ctx.seen ??= await layout(ctx.serial);

    return ctx.seen;
}

const stale = (ctx) => (ctx.seen = null);

/**
 * Waits for what a step needs: answers what `look` finds on the screen,
 * reading it again until it does or the time is up.
 */
async function waitFor(ctx, limit, look) {
    const started = Date.now();

    for (;;) {
        const found = look(await seen(ctx));

        if (found) {
            ctx.waited += Date.now() - started;

            return found;
        }

        if (Date.now() - started > limit || ctx.halted?.()) {
            ctx.waited += Date.now() - started;

            return null;
        }

        await sleep(250);
        stale(ctx);
    }
}

const quotedName = (text) => `"${String(text ?? '')}"`;

/** Within the biggest scrolling view, or the screen: a swipe a screen's worth up. */
function scrollArea(seen) {
    const area = seen.nodes
        .filter((node) => node.scrollable && node.box.w > 50 && node.box.h > 50)
        .sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0]?.box ?? {
        x: 0,
        y: 0,
        w: seen.screen.width,
        h: seen.screen.height,
    };

    return {
        from: { x: area.x + area.w / 2, y: area.y + area.h * 0.78 },
        to: { x: area.x + area.w / 2, y: area.y + area.h * 0.25 },
    };
}

const sameScreen = (a, b) =>
    a.nodes.length === b.nodes.length &&
    a.nodes.every(
        (node, at) =>
            node.text === b.nodes[at].text && node.box.y === b.nodes[at].box.y,
    );

async function doStep(ctx, step, limits) {
    const started = Date.now();
    const limit = step.timeout ? Number(step.timeout) * 1000 : limits.step;
    ctx.waited = 0;
    const result = {};

    try {
        switch (step.do) {
            case 'launch': {
                const [app, activity] = String(step.text ?? '')
                    .trim()
                    .split('/');

                if (!/^[\w.]+$/.test(app)) {
                    throw new Error(
                        'Say which app: its package, "fbms.app", or package/activity.',
                    );
                }

                ctx.app = app;
                // A clean start, as a person opening it after it was closed
                await sh(ctx.serial, `am force-stop ${app}`);
                const said = String(
                    await sh(
                        ctx.serial,
                        activity
                            ? `am start -W -n ${quoted(`${app}/${activity}`)}`
                            : `monkey -p ${app} -c android.intent.category.LAUNCHER 1`,
                        { timeout: limit + 10000 },
                    ),
                );

                if (/Error|No activities found|does not exist/i.test(said)) {
                    throw new Error(
                        `${app} could not be opened: ${
                            said
                                .split('\n')
                                .find((line) =>
                                    /Error|No activities/i.test(line),
                                )
                                ?.trim() ?? 'is it installed?'
                        }`,
                    );
                }

                stale(ctx);

                if (
                    !(await waitFor(ctx, limit, (screen) => screen.app === app))
                ) {
                    throw new Error(`${app} did not come to the front.`);
                }

                break;
            }
            case 'install': {
                if (!step.file?.url) {
                    throw new Error(
                        'Choose the app to install, an .apk in the Drive.',
                    );
                }

                const work = await mkdtemp(join(tmpdir(), 'apk-'));

                try {
                    const got = await fetch(`${ORIGIN}${step.file.url}`);

                    if (!got.ok) {
                        throw new Error(
                            `The app's file could not be fetched (${got.status}).`,
                        );
                    }

                    const apk = join(work, 'app.apk');
                    await writeFile(apk, Buffer.from(await got.arrayBuffer()));
                    const said = String(
                        await adb(ctx.serial, ['install', '-r', '-t', apk], {
                            timeout: 180000,
                        }).catch((error) => error.message),
                    );

                    if (!/Success/.test(said)) {
                        throw new Error(
                            `It was not installed: ${said.trim().split('\n').pop()}`,
                        );
                    }
                } finally {
                    await rm(work, { recursive: true, force: true });
                }

                break;
            }
            case 'clear': {
                const app = String(step.text ?? '').trim();

                if (!/^[\w.]+$/.test(app)) {
                    throw new Error(
                        'Say which app\'s data to clear, by its package: "fbms.app".',
                    );
                }

                const said = String(await sh(ctx.serial, `pm clear ${app}`));

                if (!/Success/.test(said)) {
                    throw new Error(`Its data was not cleared: ${said.trim()}`);
                }

                stale(ctx);
                break;
            }
            case 'set':
                await setting(ctx, step);
                break;
            case 'click': {
                const thing = await waitFor(ctx, limit, (screen) =>
                    find(thingsOn(screen), step.target, { nth: step.nth }),
                );

                if (!thing) {
                    throw new Error(
                        `There is nothing called ${quotedName(step.target)} on the screen.`,
                    );
                }

                if (thing.disabled) {
                    throw new Error(
                        `${quotedName(thing.name)} is there, but cannot be pressed yet.`,
                    );
                }

                await tap(ctx.serial, thing.box);
                stale(ctx);
                break;
            }
            case 'type': {
                const field = step.target
                    ? await waitFor(ctx, limit, (screen) =>
                          find(thingsOn(screen), step.target, {
                              nth: step.nth,
                              kinds: ['field'],
                          }),
                      )
                    : thingsOn(await seen(ctx)).find(
                          (thing) => thing.kind === 'field' && thing.focused,
                      );

                if (!field) {
                    throw new Error(
                        step.target
                            ? `There is no field called ${quotedName(step.target)} on the screen.`
                            : 'No field is ready to type into: say which.',
                    );
                }

                if (!field.focused) {
                    await tap(ctx.serial, field.box);
                    await sleep(250);
                }

                await empty(
                    ctx.serial,
                    field.value === field.name ? 0 : field.value.length,
                );
                await type(ctx.serial, String(step.text ?? ''), ctx.typing);
                stale(ctx);
                break;
            }
            case 'scroll': {
                if (!step.target) {
                    const { from, to } = scrollArea(await seen(ctx));
                    await swipe(ctx.serial, from, to);
                    stale(ctx);
                    await sleep(400);
                    break;
                }

                const started = Date.now();
                let before = null;

                for (;;) {
                    const screen = await seen(ctx);
                    const thing = find(thingsOn(screen), step.target, {
                        nth: step.nth,
                    });

                    // Found, and wholly on the screen
                    if (
                        thing &&
                        thing.box.y >= 0 &&
                        thing.box.y + thing.box.h <= screen.screen.height * 0.92
                    ) {
                        break;
                    }

                    // At the end of the list, where it is is as far as it comes
                    if (thing && before && sameScreen(before, screen)) {
                        break;
                    }

                    if (
                        (before && sameScreen(before, screen)) ||
                        Date.now() - started > limit
                    ) {
                        throw new Error(
                            `Scrolled to the end and found nothing called ${quotedName(step.target)}.`,
                        );
                    }

                    before = screen;
                    const { from, to } = scrollArea(screen);
                    await swipe(ctx.serial, from, to);
                    stale(ctx);
                    await sleep(450);
                }

                break;
            }
            case 'back':
                await sh(ctx.serial, 'input keyevent 4');
                stale(ctx);
                await sleep(300);
                break;
            case 'press': {
                const key = KEYS[String(step.key ?? 'enter').toLowerCase()];

                if (!key) {
                    throw new Error(
                        `There is no key "${step.key}" on a device: Enter, Back, Home, Tab, Escape, Backspace, Space or the arrows.`,
                    );
                }

                await sh(ctx.serial, `input keyevent ${key}`);
                stale(ctx);
                await sleep(300);
                break;
            }
            case 'see': {
                if (
                    !(await waitFor(ctx, limit, (screen) =>
                        step.nth > 1
                            ? find(thingsOn(screen), step.target, {
                                  nth: step.nth,
                              })
                            : shows(screen, step.target),
                    ))
                ) {
                    throw new Error(
                        `${quotedName(step.target)} never showed on the screen.`,
                    );
                }

                break;
            }
            case 'gone': {
                if (
                    !(await waitFor(
                        ctx,
                        limit,
                        (screen) => !shows(screen, step.target),
                    ))
                ) {
                    throw new Error(
                        `${quotedName(step.target)} was still on the screen.`,
                    );
                }

                break;
            }
            case 'shot':
                result.shot = await shot(ctx);
                break;
            default:
                throw new Error(
                    `A device check cannot "${step.do}": that is a browser's step.`,
                );
        }

        return {
            ok: true,
            took: Date.now() - started,
            waited: ctx.waited,
            ...result,
        };
    } catch (error) {
        return {
            ok: false,
            took: Date.now() - started,
            waited: ctx.waited,
            timedOut: Date.now() - started >= limit,
            error: error.message,
            // What the screen was when it went wrong
            shot: ctx.pictures ? await shot(ctx).catch(() => null) : null,
        };
    }
}

async function shot(ctx) {
    return `data:image/jpeg;base64,${(await picture(ctx.serial)).toString('base64')}`;
}

// ------------------------------------------------------------------ Looking

/**
 * What is on the screen now, for choosing the next step: each thing by its
 * name and where it is in the picture, and the picture.
 */
async function lookAt(ctx) {
    stale(ctx);
    const screen = await seen(ctx);
    const jpg = await picture(ctx.serial);
    // Where things are, in the picture's pixels
    const { width, height } = jpegSize(jpg);
    const scale =
        screen.screen.width > 0 && width > 0 ? width / screen.screen.width : 1;
    const box = (b) => ({
        x: Math.round(b.x * scale),
        y: Math.round(b.y * scale),
        w: Math.round(b.w * scale),
        h: Math.round(b.h * scale),
    });

    return {
        url: '',
        title: screen.app,
        refused: [],
        // As a step goes by them: what a field holds and the view behind it stay here
        things: thingsOn(screen).map((thing) => ({
            kind: thing.kind,
            name: thing.name,
            count: thing.count,
            box: box(thing.box),
            ...(thing.nth ? { nth: thing.nth } : {}),
            ...(thing.checked !== undefined ? { checked: thing.checked } : {}),
            ...(thing.disabled ? { disabled: true } : {}),
        })),
        below: 0,
        shot: `data:image/jpeg;base64,${jpg.toString('base64')}`,
        size: { width, height },
        device: ctx.device,
    };
}

/** A JPEG's width and height, as its frame header (SOF) says them. */
function jpegSize(jpg) {
    for (let at = 2; at < jpg.length - 9;) {
        const marker = jpg[at + 1];

        if (marker >= 0xc0 && marker <= 0xc3) {
            return {
                height: jpg.readUInt16BE(at + 5),
                width: jpg.readUInt16BE(at + 7),
            };
        }

        at += 2 + jpg.readUInt16BE(at + 2);
    }

    return { width: 0, height: 0 };
}

export async function look(body) {
    const device = await pick(body?.device);
    const release = await turnOf(
        device.serial,
        20000,
        `${device.model ?? device.serial} is busy with a check: try again when it ends.`,
    );

    try {
        await wake(device.serial);

        return await lookAt(context(device));
    } finally {
        release();
    }
}

/** The device awake and unlocked: a sleeping one takes no taps. */
async function wake(serial) {
    await sh(serial, 'input keyevent 224; wm dismiss-keyguard').catch(() => {});
}

function context(device) {
    return {
        serial: device.serial,
        device: {
            serial: device.serial,
            model: device.model,
            android: device.android,
        },
        changed: new Map(),
        seen: null,
        waited: 0,
        app: null,
        typing: {},
        pictures: true,
    };
}

// ------------------------------------------------------------------ Filming

/**
 * The device's own screen recorder, a few minutes at a time -- each piece
 * started as the last ends -- the taps shown on the screen while it films.
 */
async function startFilm(ctx) {
    await changing(ctx, 'touches');
    await sh(ctx.serial, SETTINGS.touches.set(true));
    const screen = await seen(ctx);
    // No longer than 1280 on its long side: a tablet's full size is more than
    // some recorders take. An emulator encodes in software, inside a container
    // with little memory to spare: smaller, and fewer bits
    const emulator =
        /^sdk_|emulator|^generic/i.test(ctx.device.model ?? '') ||
        ctx.serial.startsWith('emulator-');
    const scale = Math.min(
        1,
        (emulator ? 960 : 1280) /
            Math.max(screen.screen.width, screen.screen.height),
    );
    const even = (n) => Math.max(2, Math.round((n * scale) / 2) * 2);
    const film = {
        size: `${even(screen.screen.width)}x${even(screen.screen.height)}`,
        pieces: [],
        stopped: false,
        child: null,
        began: Date.now() + 400,
        id: randomUUID().slice(0, 8),
    };

    const next = () => {
        if (film.stopped) {
            return;
        }

        const name = `/sdcard/zyrenn-${film.id}-${film.pieces.length}.mp4`;
        film.pieces.push(name);
        film.child = spawn(
            'adb',
            [
                '-s',
                ctx.serial,
                'shell',
                `screenrecord --size ${film.size} --bit-rate ${emulator ? 1500000 : 4000000} --time-limit 170 ${name}`,
            ],
            { stdio: 'ignore' },
        );
        film.ended = new Promise((done) => film.child.on('exit', done));
        film.child.on('exit', () => setTimeout(next, 0));
    };

    next();
    ctx.film = film;
    await sleep(800);
}

/**
 * Ends the film and makes it one MP4, each step's note laid on while that
 * step is done: answers it as a data URL, or null when it could not be made.
 */
async function endFilm(ctx, captions) {
    const film = ctx.film;

    if (!film) {
        return null;
    }

    await sleep(1200);
    film.stopped = true;
    await sh(ctx.serial, 'pkill -INT screenrecord').catch(() => {});
    await Promise.race([film.ended, sleep(10000)]);
    await sleep(800);
    const work = await mkdtemp(join(tmpdir(), 'film-'));

    try {
        const pulled = [];

        for (const [at, piece] of film.pieces.entries()) {
            const local = join(work, `piece-${at}.mp4`);

            if (
                await adb(ctx.serial, ['pull', piece, local], {
                    timeout: 120000,
                }).then(
                    () => true,
                    () => false,
                )
            ) {
                pulled.push(local);
            }

            await sh(ctx.serial, `rm -f ${piece}`).catch(() => {});
        }

        if (pulled.length === 0) {
            return null;
        }

        await writeFile(
            join(work, 'pieces.txt'),
            pulled.map((piece) => `file '${piece}'`).join('\n'),
        );
        const filters = ['scale=trunc(iw/2)*2:trunc(ih/2)*2'];
        // Sized by the film's narrow side, and wrapped to its width: a
        // tablet on its side and a phone upright both fit their words
        const [width, height] = film.size.split('x').map(Number);
        const size = Math.round(Math.min(width, height) / 22);
        const perLine = Math.max(
            16,
            Math.floor((width * 0.86) / (size * 0.56)),
        );

        for (const [at, caption] of captions.entries()) {
            const file = join(work, `caption-${at}.txt`);
            await writeFile(file, wrapped(caption.text, perLine));
            const font = /[฀-๿]/.test(caption.text) ? FONTS.thai : FONTS.latin;
            filters.push(
                `drawtext=fontfile=${font}:textfile=${file}:fontsize=${size}:fontcolor=white:line_spacing=${Math.round(size / 4)}:box=1:boxcolor=black@0.72:boxborderw=${Math.round(size / 2)}:x=(w-text_w)/2:y=h-text_h-h/14:enable='between(t,${(caption.from / 1000).toFixed(2)},${(caption.to / 1000).toFixed(2)})'`,
            );
        }

        const out = join(work, 'film.mp4');
        await run('ffmpeg', [
            '-loglevel',
            'error',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            join(work, 'pieces.txt'),
            '-vf',
            filters.join(','),
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '27',
            '-pix_fmt',
            'yuv420p',
            '-movflags',
            '+faststart',
            '-an',
            out,
        ]);

        return `data:video/mp4;base64,${(await readFile(out)).toString('base64')}`;
    } catch (error) {
        console.error('the film could not be made:', error.message);

        return null;
    } finally {
        await rm(work, { recursive: true, force: true });
    }
}

const FONTS = {
    latin: '/usr/share/fonts/noto/NotoSans-Regular.ttf',
    thai: '/usr/share/fonts/noto/NotoSansThai-Regular.ttf',
};

/** Words in lines no longer than `most` characters. */
function wrapped(text, most) {
    const lines = [];

    for (const paragraph of String(text).split('\n')) {
        let line = '';

        for (const word of paragraph.split(/\s+/)) {
            if (line && (line + ' ' + word).length > most) {
                lines.push(line);
                line = word;
            } else {
                line = line ? `${line} ${word}` : word;
            }
        }

        lines.push(line);
    }

    return lines.join('\n');
}

function run(command, args) {
    return new Promise((resolve, reject) =>
        execFile(
            command,
            args,
            { maxBuffer: 64 * 1024 * 1024 },
            (error, stdout, stderr) =>
                error
                    ? reject(
                          new Error(
                              String(stderr).trim() ||
                                  `${command} ended (code ${error.code}, signal ${error.signal ?? 'none'}) with nothing said`,
                          ),
                      )
                    : resolve(stdout),
        ),
    );
}

// ------------------------------------------------------------------ Logs

/** The device's clock now, as logcat reads a time to start from. */
async function clock(serial) {
    return String(await sh(serial, "date +'%m-%d %H:%M:%S.000'")).trim();
}

const lastOf = (text, lines = 150) =>
    String(text).trim().split('\n').slice(-lines).join('\n').slice(-20000);

/**
 * What the device logged during the check: its crashes, and -- with `tag`
 * -- the app's own lines.
 */
async function logsSince(ctx, since, tag) {
    const crash = await sh(
        ctx.serial,
        `logcat -d -b crash -T ${quoted(since)}`,
    ).catch(() => '');
    const app =
        tag && /^[\w.-]{1,64}$/.test(tag)
            ? await sh(
                  ctx.serial,
                  `logcat -d -T ${quoted(since)} -s ${quoted(tag)}`,
              ).catch(() => '')
            : '';
    const drop = (text) =>
        lastOf(
            String(text)
                .split('\n')
                .filter((line) => !/^-+ beginning of/.test(line))
                .join('\n'),
        );

    return { crash: drop(crash), app: drop(app) };
}

// ------------------------------------------------------------------ A check

/** A step's note held on the screen, at least: 3 s to 8 s. The same sum is in BrowserCheck::noteHold. */
const noteHold = (note) =>
    Math.min(8000, Math.max(3000, 1500 + 15 * [...note].length));

/**
 * Does a check's steps on the device, one after another, stopping at the
 * first that fails; answers with what each did, the film, and the logs.
 */
export async function runCheck(body) {
    const device = await pick(body?.device);
    const limits = {
        step: Number(body?.limits?.step) || STEP_DEFAULT,
        check: Number(body?.limits?.check) || CHECK_DEFAULT,
    };
    const release = await turnOf(
        device.serial,
        Math.min(limits.check, 120000),
        `${device.model ?? device.serial} is in use -- a check is being built on it. Try again when it is closed.`,
    );
    const ctx = context(device);
    const pace = body?.pace ?? {};
    ctx.typing =
        pace.typing > 0
            ? { chunk: 3, pause: Math.min(400, pace.typing * 3) }
            : {};
    const token = typeof body?.token === 'string' ? body.token : null;
    const state = { halted: false };
    ctx.halted = () => state.halted;

    if (token) {
        running.set(token, state);
    }

    const steps = Array.isArray(body?.steps) ? body.steps : [];
    const done = [];
    const captions = [];
    let video = null;
    let logs = { crash: '', app: '' };
    await wake(device.serial);
    const since = await clock(device.serial).catch(() => null);
    const started = Date.now();

    try {
        if (body?.record) {
            await startFilm(ctx);
        }

        for (const step of steps) {
            if (state.halted || Date.now() - started > limits.check) {
                break;
            }

            const from = ctx.film ? Date.now() - ctx.film.began : 0;
            const result = await doStep(ctx, step, limits);
            done.push(result);

            // Shown a while, for whoever watches: the note's time or its pause
            const hold =
                step.wait !== undefined &&
                step.wait !== null &&
                step.wait !== ''
                    ? Number(step.wait) * 1000
                    : body?.captions && step.note
                      ? noteHold(step.note)
                      : Number(pace.pause) || 0;

            if (ctx.film && body?.captions && step.note) {
                captions.push({
                    from: Math.max(0, from),
                    to: Date.now() - ctx.film.began + hold,
                    text: step.note,
                });
            }

            if (!result.ok) {
                // The last moments of what went wrong, in the film too
                if (ctx.film && body?.captions) {
                    captions.push({
                        from: Date.now() - ctx.film.began,
                        to: Date.now() - ctx.film.began + 4000,
                        text: `This step failed: ${result.error}`,
                    });
                    await sleep(4000);
                }

                break;
            }

            if (hold > 0) {
                await sleep(hold);
            }
        }

        if (
            Date.now() - started > limits.check &&
            done.length < steps.length &&
            done.at(-1)?.ok !== false
        ) {
            done.push({
                ok: false,
                took: 0,
                error: `The check ran out of its ${Math.round(limits.check / 1000)} s.`,
            });
        }
    } finally {
        if (ctx.film) {
            video = await endFilm(ctx, captions);
        }

        await putBack(ctx);

        if (since) {
            logs = await logsSince(ctx, since, body?.logTag);
        }

        if (token) {
            running.delete(token);
        }

        release();
    }

    // A step that failed while the app fell over: say so
    const failed = done.find((one) => !one.ok);

    if (failed && /FATAL EXCEPTION/.test(logs.crash)) {
        failed.error += " The app crashed: see the device's log.";
    }

    return {
        steps: done,
        url: '',
        title: device.model ?? device.serial,
        refused: [],
        video,
        halted: state.halted && done.length < steps.length,
        log: [],
        device: ctx.device,
        device_log: logs,
    };
}

// ------------------------------------------------------------------ Built on, live

/** Devices being built on, by id: each holds its device until it is closed. */
const live = new Map();
const LIVE_IDLE = 5 * 60 * 1000;

setInterval(() => {
    for (const [id, one] of live) {
        if (Date.now() - one.used > LIVE_IDLE) {
            closeLive(id).catch(() => {});
        }
    }
}, 30000).unref();

export async function openLive(body) {
    const device = await pick(body?.device);

    // The same device opened again: the one open on it gives way
    for (const [id, one] of live) {
        if (one.ctx.serial === device.serial) {
            await closeLive(id);
        }
    }

    const release = await turnOf(
        device.serial,
        30000,
        `${device.model ?? device.serial} is busy with a check: try again when it ends.`,
    );
    const id = randomUUID();
    const ctx = { ...context(device), pictures: false };
    await wake(device.serial);
    const one = { ctx, release, used: Date.now(), turn: Promise.resolve() };
    live.set(id, one);

    try {
        const done = [];

        for (const step of Array.isArray(body?.steps)
            ? body.steps.filter((step) => step.do !== 'shot')
            : []) {
            const result = await doStep(ctx, step, {
                step: STEP_DEFAULT,
                check: CHECK_DEFAULT,
            });
            done.push(result);

            if (!result.ok) {
                break;
            }
        }

        return { id, steps: done, ...(await lookAt(ctx)) };
    } catch (error) {
        await closeLive(id);
        throw error;
    }
}

export function stepLive(id, body) {
    const one = live.get(id);

    if (!one) {
        return Promise.reject(
            Object.assign(
                new Error('That device has been closed: open it again.'),
                { status: 404 },
            ),
        );
    }

    one.used = Date.now();
    const next = one.turn.then(async () => {
        const result = await doStep(one.ctx, body?.step ?? {}, {
            step: STEP_DEFAULT,
            check: CHECK_DEFAULT,
        });
        one.used = Date.now();

        return { step: result, ...(await lookAt(one.ctx)) };
    });
    one.turn = next.catch(() => {});

    return next;
}

export async function closeLive(id) {
    const one = live.get(id);
    live.delete(id);

    if (one) {
        await one.turn.catch(() => {});
        await putBack(one.ctx);
        one.release();
    }
}

/** Whether the device is being built on, and since when it was last used. */
export const liveOn = (serial) =>
    [...live.values()].some((one) => one.ctx.serial === serial);
