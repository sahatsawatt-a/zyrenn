/**
 * A look at an open page, for building a check on it: each thing a step can
 * go by -- in its frames too -- where it is, and a picture of the page.
 */

import { stepMax } from './check-limits.mjs';
import { thingsOnPage } from './check-things.mjs';

// The tallest picture of a page a look takes, in pixels
const LOOK_MOST = 2400;

/**
 * What is on an open page, once it has arrived and stopped changing: each
 * thing a step can go by, where it is, and a picture of the page.
 */
export async function lookAt(opened) {
    const { page, viewport } = opened;
    // Longer quiet than a step waits for: a site may wait a moment after
    // the typing stops before it asks for suggestions to show
    await opened.settled(8000, 800);
    await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
    let before = -1;

    // Drawn a moment after it arrives: its words stop changing
    for (let read = 0; read < 16; read++) {
        const now = await page
            .evaluate(() => document.body?.innerText.length ?? 0)
            .catch(() => -1);

        if (now > 0 && now === before) {
            break;
        }

        before = now;
        await page.waitForTimeout(250);
    }

    const read = () =>
        page
            .evaluate(thingsOnPage)
            .catch(() => ({ things: [], frames: [], height: viewport.height }));
    let seen = await read();
    const height = Math.min(LOOK_MOST, Math.max(viewport.height, seen.height));
    let shot = null;

    // The page drawn whole, as far down as the picture goes: the window
    // made that tall for a moment, rather than a picture of the whole page
    // cut down -- on a long one that takes minutes and comes back half drawn
    try {
        if (height > viewport.height) {
            await page.setViewportSize({ width: viewport.width, height });
        }

        await page.evaluate(() => scrollTo(0, 0)).catch(() => {});
        // Where things are, as the picture shows them
        seen = await read();
        seen.things.push(...(await inFrames(page, seen.frames)));
        shot = await page
            .screenshot({ type: 'jpeg', quality: 70, timeout: stepMax() })
            .catch(() => null);
    } finally {
        if (height > viewport.height) {
            await page.setViewportSize(viewport).catch(() => {});
        }
    }

    return {
        url: page.url(),
        title: await page.title().catch(() => ''),
        refused: [...opened.refused],
        // All of them: those further down than the picture are listed too
        things: seen.things,
        below: seen.things.filter((thing) => thing.box.y >= height).length,
        shot: shot ? `data:image/jpeg;base64,${shot.toString('base64')}` : null,
        size: { width: viewport.width, height },
    };
}

/**
 * What is in the frames a page holds -- a card form, an embedded sign-up --
 * each thing placed where its frame is on the page, and marked with the
 * frame's path so a step goes into it. Frames inside frames are left out.
 */
async function inFrames(page, frames) {
    const found = [];
    const children = page
        .frames()
        .filter((frame) => frame.parentFrame() === page.mainFrame());

    for (const frame of children.slice(0, 8)) {
        const at = await frame
            .frameElement()
            .then((element) =>
                element.evaluate((iframe) =>
                    [...document.querySelectorAll('iframe')].indexOf(iframe),
                ),
            )
            .catch(() => -1);
        const holder = frames.find((one) => one.index === at);

        if (!holder) {
            continue;
        }

        const inside = await frame.evaluate(thingsOnPage).catch(() => null);

        for (const thing of inside?.things ?? []) {
            const y = thing.box.y - inside.scroll.y;

            // Only what shows within the frame's own window
            if (y + thing.box.h <= 0 || y >= holder.h) {
                continue;
            }

            found.push({
                ...thing,
                frame: holder.path,
                box: {
                    ...thing.box,
                    x: thing.box.x - inside.scroll.x + holder.x,
                    y: thing.box.y - inside.scroll.y + holder.y,
                },
            });
        }
    }

    return found;
}
