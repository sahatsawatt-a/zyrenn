/**
 * The pointer: the one drawn on a slowed or filmed page, and the one held --
 * a mouse with any button, a pen or a finger, with keys held beside it --
 * pressed, moved and let go apart.
 */

import { drawCursor } from './cursor.mjs';

// The drawn pointer, following the real mouse at the check's glide: the same
// one a watched browser suite shows (resources/js/features/browser/cursor.js)
export const cursorScript = (glide) =>
    `(${String((draw, glide) => {
        const follow = () => {
            if (!document.body || document.getElementById('e2e-cursor')) {
                return;
            }

            const cursor = draw();
            // Pointer events: a pen's and a finger's as well as a mouse's
            addEventListener(
                'pointermove',
                // Held down, it is drawing or dragging: followed point by
                // point, not glided after
                (event) =>
                    cursor.moveTo(
                        event.clientX,
                        event.clientY,
                        event.buttons ? 0 : glide,
                    ),
                true,
            );
            addEventListener(
                'pointerdown',
                (event) => cursor.press(event.clientX, event.clientY),
                true,
            );
        };

        if (document.readyState === 'loading') {
            addEventListener('DOMContentLoaded', follow);
        } else {
            follow();
        }
    })})(${String(drawCursor)}, ${glide})`;

// Where the pointer is on each page, and how it is held: steps that press,
// move and let go apart, with others done between while it is held. A mouse
// (any button), a pen or a finger -- the last two sent as the browser's own
// input, which Playwright's mouse cannot be
const pointers = new WeakMap();

export function pointerOf(page) {
    if (!pointers.has(page)) {
        pointers.set(page, {
            x: 0,
            y: 0,
            down: false,
            kind: 'mouse',
            button: 'left',
            keys: [],
            cdp: null,
        });
    }

    return pointers.get(page);
}

// The keys held with it, as a person holds Shift for a straight line
const KEY_NAMES = {
    shift: 'Shift',
    alt: 'Alt',
    option: 'Alt',
    ctrl: 'Control',
    control: 'Control',
    meta: 'Meta',
    cmd: 'Meta',
    command: 'Meta',
};
const keysOf = (text) => [
    ...new Set(
        String(text ?? '')
            .split(/[\s+,]+/)
            .map((key) => KEY_NAMES[key.toLowerCase()])
            .filter(Boolean),
    ),
];
const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
const BUTTONS = { left: 1, right: 2, middle: 4 };

// One press, move or release, as the pointer in hand sends it
export async function send(page, what, x, y, clickCount = 1) {
    const pointer = pointerOf(page);

    if (pointer.kind === 'mouse') {
        if (what === 'move') {
            await page.mouse.move(x, y);
        } else {
            await page.mouse[what]({ button: pointer.button, clickCount });
        }

        return;
    }

    pointer.cdp ??= await page.context().newCDPSession(page);
    const modifiers = pointer.keys.reduce(
        (sum, key) => sum + MODIFIERS[key],
        0,
    );

    if (pointer.kind === 'touch') {
        if (what === 'down') {
            await pointer.cdp
                .send('Emulation.setTouchEmulationEnabled', { enabled: true })
                .catch(() => {});
        }

        // A finger off the screen has nowhere to move
        if (what !== 'move' || pointer.down) {
            await pointer.cdp.send('Input.dispatchTouchEvent', {
                type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[
                    what
                ],
                touchPoints: what === 'up' ? [] : [{ x, y }],
                modifiers,
            });
        }

        return;
    }

    await pointer.cdp.send('Input.dispatchMouseEvent', {
        type: { down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' }[
            what
        ],
        x,
        y,
        button: what === 'move' && !pointer.down ? 'none' : pointer.button,
        buttons:
            (what === 'move' && pointer.down) || what === 'down'
                ? BUTTONS[pointer.button]
                : 0,
        clickCount,
        modifiers,
        pointerType: 'pen',
    });
}

// Pressed where the pointer is: with keys held, a button, a pen or finger,
// and pressed twice for a double-click and drag
export async function press(page, step) {
    const pointer = pointerOf(page);
    await letGo(page);
    pointer.kind = ['pen', 'touch'].includes(step.pointer)
        ? step.pointer
        : 'mouse';
    pointer.button = ['right', 'middle'].includes(step.button)
        ? step.button
        : 'left';
    pointer.keys = keysOf(step.keys);

    for (const key of pointer.keys) {
        await page.keyboard.down(key);
    }

    if (Number(step.clicks) === 2) {
        await send(page, 'down', pointer.x, pointer.y, 1);
        await send(page, 'up', pointer.x, pointer.y, 1);
        await send(page, 'down', pointer.x, pointer.y, 2);
    } else {
        await send(page, 'down', pointer.x, pointer.y);
    }

    pointer.down = true;
}

// Let go, if it was held, and the keys held with it: also when a check ends,
// fails or is stopped meanwhile
export async function letGo(page) {
    const pointer = pointerOf(page);

    if (pointer.down) {
        await send(page, 'up', pointer.x, pointer.y).catch(() => {});
        pointer.down = false;
    }

    for (const key of pointer.keys.splice(0)) {
        await page.keyboard.up(key).catch(() => {});
    }
}
