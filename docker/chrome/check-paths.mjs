/**
 * The ways the pointer moves in a "move", "drag" or "down" step: through
 * points, along a smooth curve or SVG path data, onto a thing -- and moving
 * along one at the check's pace.
 */

import { locate } from './check-find.mjs';
import { stepMax } from './check-limits.mjs';
import { pointerOf, send } from './check-pointer.mjs';

// "0.2,0.3 0.4,0.5 500ms 0.6,0.3": the points, and a pause after any
export function pointsOf(text) {
    const points = [];

    for (const [, x, y, ms] of String(text ?? '').matchAll(
        /(-?[\d.]+)\s*,\s*(-?[\d.]+)|(\d+)\s*ms/gi,
    )) {
        if (ms !== undefined) {
            if (points.length) {
                points.at(-1).pause = Math.min(10_000, Number(ms));
            }
        } else {
            points.push({ x: Number(x), y: Number(y) });
        }
    }

    return points.filter(
        (point) => Number.isFinite(point.x) && Number.isFinite(point.y),
    );
}

// A thing's box on the screen: brought into sight first, unless the pointer
// is held, when scrolling would move what is being drawn on
export async function boxOf(page, thing) {
    await thing.waitFor({ state: 'visible', timeout: stepMax() });

    if (!pointerOf(page).down) {
        await thing.scrollIntoViewIfNeeded({ timeout: stepMax() });
    }

    const box = await thing.boundingBox({ timeout: stepMax() });

    if (!box) {
        throw new Error('Timeout exceeded');
    }

    return box;
}

// A point in a box, given as fractions of it: its middle when not given
export const pointIn = (box, point) => ({
    x: box.x + box.width * (point?.x ?? 0.5),
    y: box.y + box.height * (point?.y ?? 0.5),
});

// Points every few pixels along a line, or along a smooth curve through each
// point given (Catmull-Rom): what a hand moving there passes over -- and a
// pause where one was asked for
export function along(anchors, smooth) {
    const way = [];
    const at = (i) => anchors[Math.max(0, Math.min(anchors.length - 1, i))];

    for (let i = 0; i < anchors.length - 1; i++) {
        const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const n = Math.min(
            300,
            Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 4)),
        );

        for (let j = 1; j <= n; j++) {
            const t = j / n;
            const on = (a, b, c, d) =>
                smooth
                    ? 0.5 *
                      (2 * b +
                          (-a + c) * t +
                          (2 * a - 5 * b + 4 * c - d) * t * t +
                          (-a + 3 * b - 3 * c + d) * t * t * t)
                    : b + (c - b) * t;
            way.push({
                x: on(p0.x, p1.x, p2.x, p3.x),
                y: on(p0.y, p1.y, p2.y, p3.y),
            });
        }

        if (p2.pause) {
            way.push({ pause: p2.pause });
        }
    }

    return way;
}

// SVG path data -- lines, curves, arcs, several strokes (each new M) --
// followed as the page's own browser draws it. 0,0 is where the pointer is,
// or with `box` the thing's top left corner, 1,1 its bottom right. "500ms"
// between pieces pauses there
async function pathed(page, from, data, box) {
    const way = [];

    for (const piece of String(data).split(/(\d+\s*ms)/i)) {
        const pause = /^(\d+)\s*ms$/i.exec(piece.trim());

        if (pause) {
            way.push({ pause: Math.min(10_000, Number(pause[1])) });
            continue;
        }

        if (!piece.trim()) {
            continue;
        }

        const scale = box ? Math.max(box.width, box.height) : 1;
        const drawn = await page.evaluate(
            ({ d, scale }) => {
                const svg = document.createElementNS(
                    'http://www.w3.org/2000/svg',
                    'svg',
                );
                const path = document.createElementNS(
                    'http://www.w3.org/2000/svg',
                    'path',
                );
                path.setAttribute('d', d);
                svg.style.cssText =
                    'position:fixed;left:-9999px;top:0;width:1px;height:1px';
                svg.append(path);
                document.documentElement.append(svg);

                try {
                    const length = path.getTotalLength();
                    const n = Math.min(
                        2000,
                        Math.max(1, Math.ceil((length * scale) / 3)),
                    );
                    // A step much longer than the rest: a new M, a new stroke
                    const gap = (3 * length) / n;
                    let last = null;

                    return Array.from({ length: n + 1 }, (_, i) => {
                        const point = path.getPointAtLength((length * i) / n);
                        const jump =
                            last &&
                            Math.hypot(point.x - last.x, point.y - last.y) >
                                gap;
                        last = point;

                        return [point.x, point.y, jump ? 1 : 0];
                    });
                } finally {
                    svg.remove();
                }
            },
            { d: piece, scale },
        );

        if (
            !drawn.length ||
            !drawn.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))
        ) {
            throw new Error('BAD_PATH');
        }

        for (const [x, y, jump] of drawn) {
            way.push({
                ...(box
                    ? { x: box.x + box.width * x, y: box.y + box.height * y }
                    : { x: from.x + x, y: from.y + y }),
                ...(jump ? { jump: true } : {}),
            });
        }
    }

    return way;
}

/**
 * The way a "move" or "drag" goes from where the pointer is: in straight
 * lines (the default) or a smooth curve ("curve") through any `points`, to
 * where it ends -- `onto` a thing, `by` pixels on, at `at` in the thing (a
 * move), or the last point -- or along SVG path data ("path"). Points are
 * fractions of the thing's box when the step names one, else pixels from
 * where the pointer is.
 */
export async function wayOf(page, step, from, box, endsAt) {
    if (step.motion === 'path') {
        return pathed(
            page,
            from,
            step.path,
            step.units === 'box' && box ? box : null,
        );
    }

    const place = (point) =>
        box
            ? { ...pointIn(box, point), pause: point.pause }
            : { x: from.x + point.x, y: from.y + point.y, pause: point.pause };
    const via = pointsOf(step.points).map(place);
    const [by] = pointsOf(step.by);
    const [at] = pointsOf(step.at);
    let end = null;

    if (step.onto) {
        const onto = await locate(page, step.onto, false, null, step.frame, 1);
        end = pointIn(await boxOf(page, onto));
    } else if (by) {
        end = { x: from.x + by.x, y: from.y + by.y };
    } else if (endsAt && box && (at || !via.length)) {
        end = pointIn(box, at);
    }

    end ??= via.pop();

    if (!end) {
        throw new Error('NO_WHERE');
    }

    return along([from, ...via, end], step.motion === 'curve');
}

// Along the way, over `duration` seconds, or as the check's pace has it --
// at once when it goes as fast as it can -- lifted and pressed again between
// strokes
export async function moveAlong(page, way, step, pace) {
    const pointer = pointerOf(page);
    const drawn = way.filter((point) => !point.pause);
    let length = 0;

    for (const [i, point] of drawn.entries()) {
        const before = drawn[i - 1] ?? pointer;

        if (!point.jump) {
            length += Math.hypot(point.x - before.x, point.y - before.y);
        }
    }

    const asked = Number(step.duration) * 1000;
    const ms =
        asked > 0
            ? Math.min(asked, 20_000)
            : pace.glide > 0
              ? Math.min(4000, pace.glide + length * 1.5)
              : 0;
    // A pause every few points, not each: a timer is not finer than that
    const every = Math.max(1, Math.ceil(drawn.length / Math.max(1, ms / 16)));
    let moved = 0;

    for (const point of way) {
        if (point.pause) {
            await page.waitForTimeout(point.pause);
            continue;
        }

        const held = pointer.down;
        const jump =
            point.jump ||
            (moved === 0 &&
                Math.hypot(point.x - pointer.x, point.y - pointer.y) > 4 &&
                step.motion === 'path');

        if (jump && held) {
            await send(page, 'up', pointer.x, pointer.y);
            pointer.down = false;
        }

        await send(page, 'move', point.x, point.y);
        pointer.x = point.x;
        pointer.y = point.y;

        if (jump && held) {
            await send(page, 'down', point.x, point.y);
            pointer.down = true;
        }

        moved++;

        if (ms > 0 && moved % every === 0) {
            await page.waitForTimeout((ms * every) / drawn.length);
        }
    }
}
