/**
 * Reaching the Android devices through adb: which are there, what is on a
 * device's screen -- read from its layout, as a person reads it, by the
 * words on it -- and the taps, swipes, keys and typing a step does there.
 */
import { execFile } from 'node:child_process';

/** adb itself, for the device `serial` (none: adb's own commands). */
export function adb(serial, args, { timeout = 30000, binary = false } = {}) {
    return new Promise((resolve, reject) => {
        execFile(
            'adb',
            [...(serial ? ['-s', serial] : []), ...args],
            {
                encoding: binary ? 'buffer' : 'utf8',
                maxBuffer: 256 * 1024 * 1024,
                timeout,
            },
            (error, stdout, stderr) => {
                if (error) {
                    const said =
                        String(stderr || '').trim() || String(error.message);

                    return reject(
                        new Error(
                            error.killed
                                ? `The device took longer than ${Math.round(timeout / 1000)} s to answer.`
                                : said.split('\n').filter(Boolean).pop() ||
                                      'adb failed',
                        ),
                    );
                }

                resolve(stdout);
            },
        );
    });
}

/** A command in the device's own shell. */
export const sh = (serial, command, options) =>
    adb(serial, ['shell', command], options);

/** One argument for the device's shell, quoted. */
export const quoted = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// ------------------------------------------------------------------ Devices

/**
 * The devices adb sees, each with what it is: its maker and model, its
 * Android, its screen, its battery, and whether it is on USB or Wi-Fi. One
 * not ready says why -- most often, it has not been allowed yet.
 */
export async function devices() {
    const lines = String(await adb(null, ['devices', '-l']))
        .split('\n')
        .slice(1)
        .map((line) => line.trim())
        .filter(Boolean);

    return Promise.all(
        lines.map(async (line) => {
            const [serial, state] = line.split(/\s+/);
            const said = Object.fromEntries(
                [...line.matchAll(/(\w+):(\S+)/g)].map(([, key, value]) => [
                    key,
                    value,
                ]),
            );
            const one = {
                serial,
                state,
                ready: state === 'device',
                via:
                    serial.includes(':') || serial.includes('._adb-tls')
                        ? 'wifi'
                        : 'usb',
                model: (said.model ?? '').replace(/_/g, '-') || null,
            };

            if (!one.ready) {
                return {
                    ...one,
                    problem:
                        state === 'unauthorized'
                            ? 'It has not allowed this computer yet: unlock it and tap "Allow" on "Allow USB debugging?".'
                            : state === 'offline'
                              ? 'It is not answering: unplug it and plug it in again.'
                              : `adb says it is ${state}.`,
                };
            }

            try {
                const [model, maker, android, size, battery] = String(
                    await sh(
                        serial,
                        'getprop ro.product.model; getprop ro.product.manufacturer; getprop ro.build.version.release; wm size; dumpsys battery | grep -m1 level',
                        { timeout: 10000 },
                    ),
                ).split('\n');
                const sizes = [...(size ?? '').matchAll(/(\d+)x(\d+)/g)];
                const [, width, height] = sizes.at(-1) ?? [];

                return {
                    ...one,
                    model: model?.trim() || one.model,
                    maker: maker?.trim() || null,
                    android: android?.trim() || null,
                    screen: width ? { width: +width, height: +height } : null,
                    battery:
                        Number.parseInt(
                            (battery ?? '').replace(/\D+/g, ''),
                            10,
                        ) || null,
                };
            } catch (error) {
                return { ...one, ready: false, problem: error.message };
            }
        }),
    );
}

/**
 * The device a check is done on: by its serial, or by its model ("SM-T835"),
 * or -- given none, or "any" -- the one that is ready.
 */
export async function pick(wanted) {
    const all = await devices();
    const ready = all.filter((one) => one.ready);
    const named = String(wanted ?? '').trim();

    if (named === '' || named === 'any') {
        if (ready.length > 0) {
            return ready[0];
        }

        throw Object.assign(
            new Error(
                all.length > 0
                    ? `No device is ready. ${all[0].model ?? all[0].serial}: ${all[0].problem}`
                    : 'No Android device is connected: plug one in by USB, with USB debugging on.',
            ),
            { status: 409 },
        );
    }

    const one =
        all.find((device) => device.serial === named) ??
        all.find(
            (device) =>
                (device.model ?? '').toLowerCase() === named.toLowerCase(),
        );

    if (!one) {
        throw Object.assign(new Error(`${named} is not connected.`), {
            status: 409,
        });
    }

    if (!one.ready) {
        throw Object.assign(
            new Error(`${one.model ?? named}: ${one.problem}`),
            { status: 409 },
        );
    }

    return one;
}

// ------------------------------------------------------------------ The screen

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decoded = (text) =>
    text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, name) =>
        name[0] === '#'
            ? String.fromCodePoint(
                  name[1] === 'x' || name[1] === 'X'
                      ? Number.parseInt(name.slice(2), 16)
                      : Number.parseInt(name.slice(1), 10),
              )
            : (ENTITIES[name] ?? whole),
    );
const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();

/**
 * The screen's layout, as the device's UI Automator gives it: every view
 * with its words, its description, its class, what can be done with it and
 * its box -- in screen pixels -- and which view holds it. Read again when
 * the screen is still moving and it cannot be read yet.
 */
export async function layout(serial) {
    let last = null;

    for (let tries = 0; tries < 4; tries++) {
        try {
            const out = String(
                await adb(
                    serial,
                    ['exec-out', 'uiautomator', 'dump', '/dev/tty'],
                    {
                        timeout: 20000,
                    },
                ),
            );
            const from = out.indexOf('<?xml');
            const to = out.lastIndexOf('</hierarchy>');

            if (from >= 0 && to > from) {
                return parsed(out.slice(from, to + '</hierarchy>'.length));
            }

            last = new Error(
                clean(out).slice(0, 200) || 'the screen could not be read',
            );
        } catch (error) {
            last = error;
        }

        await sleep(300);
    }

    throw new Error(
        `The screen could not be read: ${last?.message ?? 'no answer'}`,
    );
}

export function parsed(xml) {
    const nodes = [];
    const holding = [];
    const rotation = Number(
        /<hierarchy[^>]*rotation="(\d)"/.exec(xml)?.[1] ?? 0,
    );

    for (const [whole, attributes, closing] of xml.matchAll(
        /<node\b([^>]*?)(\/?)>|<\/node>/g,
    )) {
        if (whole === '</node>') {
            holding.pop();

            continue;
        }

        const a = Object.fromEntries(
            [...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(
                ([, key, value]) => [key, decoded(value)],
            ),
        );
        const [x1, y1, x2, y2] = (a.bounds ?? '')
            .match(/-?\d+/g)
            ?.map(Number) ?? [0, 0, 0, 0];
        const node = {
            at: nodes.length,
            parent: holding.at(-1) ?? null,
            text: clean(a.text),
            desc: clean(a['content-desc']),
            hint: clean(a.hint),
            id: a['resource-id'] ?? '',
            cls: a.class ?? '',
            app: a.package ?? '',
            clickable: a.clickable === 'true' || a['long-clickable'] === 'true',
            checkable: a.checkable === 'true',
            checked: a.checked === 'true',
            enabled: a.enabled !== 'false',
            focused: a.focused === 'true',
            scrollable: a.scrollable === 'true',
            password: a.password === 'true',
            box: {
                x: x1,
                y: y1,
                w: Math.max(0, x2 - x1),
                h: Math.max(0, y2 - y1),
            },
        };
        nodes.push(node);

        if (closing !== '/') {
            holding.push(node.at);
        }
    }

    const root = nodes[0]?.box ?? { x: 0, y: 0, w: 0, h: 0 };
    const width = Math.max(
        root.w,
        ...nodes
            .map((node) => node.box.x + node.box.w)
            .filter((x) => x < 20000),
    );
    const height = Math.max(
        root.h,
        ...nodes
            .map((node) => node.box.y + node.box.h)
            .filter((y) => y < 20000),
    );

    return {
        nodes,
        rotation,
        screen: { width: root.w || width, height: root.h || height },
        // The app in front: the one most of the screen's views are of
        app: mostOf(
            nodes
                .map((node) => node.app)
                .filter((app) => app && app !== 'com.android.systemui'),
        ),
    };
}

function mostOf(list) {
    const counts = new Map();

    for (const one of list) {
        counts.set(one, (counts.get(one) ?? 0) + 1);
    }

    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

const isField = (node) => /EditText$|AutoCompleteTextView$/.test(node.cls);

/** The view that is pressed when this one is: it, or what holds it and can be. */
function pressedBy(seen, node) {
    for (let at = node.at; at !== null; at = seen.nodes[at].parent) {
        const one = seen.nodes[at];

        if (one.clickable || one.checkable) {
            return one;
        }
    }

    return null;
}

/** A field's name, as a person reads it: its label, else its hint, else what is in it. */
function labelOf(seen, field) {
    if (field.desc) {
        return field.desc;
    }

    if (field.hint) {
        return field.hint;
    }

    const inside = seen.nodes.filter(
        (node) =>
            node.at > field.at &&
            within(node.box, field.box) &&
            node.text &&
            node.at !== field.at,
    );

    if (inside.length > 0) {
        return inside[0].text;
    }

    // Words just above it, or just before it on its line
    const near = seen.nodes
        .filter(
            (node) =>
                node.text &&
                !isField(node) &&
                ((node.box.y + node.box.h <= field.box.y + 8 &&
                    field.box.y - (node.box.y + node.box.h) < 140 &&
                    node.box.x < field.box.x + field.box.w &&
                    node.box.x + node.box.w > field.box.x) ||
                    (Math.abs(
                        node.box.y +
                            node.box.h / 2 -
                            (field.box.y + field.box.h / 2),
                    ) <
                        field.box.h / 2 &&
                        node.box.x + node.box.w <= field.box.x + 8 &&
                        field.box.x - (node.box.x + node.box.w) < 300)),
        )
        .sort(
            (a, b) => distance(a.box, field.box) - distance(b.box, field.box),
        );

    return (
        near[0]?.text ?? (field.password ? 'Password' : field.text || 'Field')
    );
}

const within = (inner, outer) =>
    inner.x >= outer.x - 1 &&
    inner.y >= outer.y - 1 &&
    inner.x + inner.w <= outer.x + outer.w + 1 &&
    inner.y + inner.h <= outer.y + outer.h + 1;

const distance = (a, b) =>
    Math.hypot(
        a.x + a.w / 2 - (b.x + b.w / 2),
        a.y + a.h / 2 - (b.y + b.h / 2),
    );

const onScreen = (box, screen) =>
    box.w > 2 &&
    box.h > 2 &&
    box.x < screen.width &&
    box.y < screen.height &&
    box.x + box.w > 0 &&
    box.y + box.h > 0;

/**
 * What is on the screen by the names a step goes by, in reading order: each
 * field (by its label), switch and tick box, button and piece of writing,
 * with where it is -- `box` the one a tap lands in. Kinds as the browser's:
 * field, checkbox, button, words.
 */
export function thingsOn(seen) {
    const found = [];
    const taken = new Set();

    for (const node of seen.nodes) {
        if (!onScreen(node.box, seen.screen)) {
            continue;
        }

        if (isField(node)) {
            found.push({
                kind: 'field',
                name: labelOf(seen, node),
                box: node.box,
                node: node.at,
                value: node.password ? '' : node.text,
                focused: node.focused,
            });
            taken.add(node.at);

            continue;
        }

        const name = node.text || node.desc;

        if (!name || taken.has(node.at)) {
            continue;
        }

        // Words inside a field are the field's
        if (
            seen.nodes.some(
                (one) =>
                    isField(one) &&
                    one.at < node.at &&
                    within(node.box, one.box),
            )
        ) {
            continue;
        }

        const pressed = pressedBy(seen, node);
        const kind = pressed?.checkable
            ? 'checkbox'
            : pressed
              ? 'button'
              : 'words';

        found.push({
            kind,
            name,
            // A tap lands on what is pressed, unless that is most of the screen
            box:
                pressed &&
                pressed.box.w * pressed.box.h <
                    seen.screen.width * seen.screen.height * 0.5
                    ? pressed.box
                    : node.box,
            node: node.at,
            ...(pressed?.checkable ? { checked: pressed.checked } : {}),
            ...(pressed && !pressed.enabled ? { disabled: true } : {}),
        });
    }

    // Reading order, and how many share each name
    found.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
    const seenNames = new Map();

    for (const thing of found) {
        const key = `${thing.kind}:${thing.name.toLowerCase()}`;
        const nth = (seenNames.get(key) ?? 0) + 1;
        seenNames.set(key, nth);
        thing.nth = nth;
    }

    for (const thing of found) {
        thing.count = seenNames.get(
            `${thing.kind}:${thing.name.toLowerCase()}`,
        );

        // Which of several sharing a name, only when there are several
        if (thing.count === 1) {
            delete thing.nth;
        }
    }

    return found;
}

const norm = (text) => clean(String(text ?? '').normalize('NFC')).toLowerCase();

/**
 * The thing a step means by `target` -- by its name exactly, then by how it
 * starts, then by any part of it; the `nth` of those sharing it. `kinds`
 * says which kinds to look among, the first preferred.
 */
export function find(
    things,
    target,
    { nth = 1, kinds = ['button', 'checkbox', 'field', 'words'] } = {},
) {
    const wanted = norm(target);

    if (wanted === '') {
        return null;
    }

    const among = things.filter((thing) => kinds.includes(thing.kind));
    const ranked = (list) =>
        list.sort(
            (a, b) =>
                kinds.indexOf(a.kind) - kinds.indexOf(b.kind) ||
                a.box.y - b.box.y ||
                a.box.x - b.box.x,
        );

    for (const matches of [
        (name) => name === wanted,
        (name) => name.startsWith(wanted),
        (name) => name.includes(wanted),
    ]) {
        const found = ranked(
            among.filter((thing) => matches(norm(thing.name))),
        );

        if (found.length > 0) {
            // Those sharing a name, of the kind found first
            const same = found.filter((thing) => thing.kind === found[0].kind);

            return same[Math.max(0, Number(nth || 1) - 1)] ?? null;
        }
    }

    return null;
}

/** Whether `target` is anywhere on the screen, in any words or label. */
export const shows = (seen, target) => {
    const wanted = norm(target);

    return seen.nodes.some(
        (node) =>
            onScreen(node.box, seen.screen) &&
            [node.text, node.desc, node.hint].some(
                (said) => said && norm(said).includes(wanted),
            ),
    );
};

// ------------------------------------------------------------------ Doing

export const tap = (serial, box) =>
    sh(
        serial,
        `input tap ${Math.round(box.x + box.w / 2)} ${Math.round(box.y + box.h / 2)}`,
    );

export const swipe = (serial, from, to, ms = 350) =>
    sh(
        serial,
        `input swipe ${Math.round(from.x)} ${Math.round(from.y)} ${Math.round(to.x)} ${Math.round(to.y)} ${ms}`,
    );

/** The keys a step may press, as Android numbers them. */
export const KEYS = {
    enter: 66,
    tab: 61,
    escape: 111,
    backspace: 67,
    delete: 112,
    arrowdown: 20,
    arrowup: 19,
    arrowleft: 21,
    arrowright: 22,
    space: 62,
    back: 4,
    home: 3,
    recents: 187,
    menu: 82,
    search: 84,
    volumeup: 24,
    volumedown: 25,
    power: 26,
};

/**
 * Types `text` where the device's focus is. Android's own typing knows only
 * plain letters, digits and signs -- not Thai or other scripts.
 */
export async function type(serial, text, { chunk = 0, pause = 0 } = {}) {
    if (/[^\x20-\x7e]/.test(text)) {
        throw new Error(
            `Android's typing can only type plain letters, digits and signs, not "${text.replace(/[\x20-\x7e]/g, '').slice(0, 10)}".`,
        );
    }

    const pieces =
        chunk > 0
            ? (text.match(new RegExp(`[\\s\\S]{1,${chunk}}`, 'g')) ?? [])
            : [text];

    for (const piece of pieces) {
        // A space is %s to `input text`; everything else as it is, quoted
        await sh(serial, `input text ${quoted(piece.replace(/ /g, '%s'))}`);

        if (pause > 0) {
            await sleep(pause);
        }
    }
}

/** Empties the focused field of what is in it: `length` characters of it. */
export async function empty(serial, length) {
    if (length <= 0) {
        return;
    }

    await sh(
        serial,
        `input keyevent 123 ${Array(Math.min(length, 300)).fill(67).join(' ')}`,
    );
}

/** A picture of the screen, as JPEG no longer than `most` px on its long side. */
export async function picture(serial, most = 1280) {
    const png = await adb(serial, ['exec-out', 'screencap', '-p'], {
        binary: true,
        timeout: 20000,
    });

    return jpeg(png, most);
}

export function jpeg(png, most) {
    return new Promise((resolve, reject) => {
        const child = execFile(
            'ffmpeg',
            [
                '-loglevel',
                'error',
                '-f',
                'png_pipe',
                '-i',
                '-',
                '-vf',
                `scale='if(gt(iw,ih),min(${most},iw),-2)':'if(gt(iw,ih),-2,min(${most},ih))'`,
                '-q:v',
                '5',
                '-f',
                'mjpeg',
                '-',
            ],
            { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 },
            (error, stdout, stderr) =>
                error
                    ? reject(new Error(String(stderr) || error.message))
                    : resolve(stdout),
        );
        child.stdin.end(png);
    });
}
