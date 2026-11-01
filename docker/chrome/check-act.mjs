/**
 * What each kind of step does on the page: open, click, type, choose, upload,
 * press, scroll, see, gone, address, and the pointer's down, move, drag, up.
 */

import { locate, showingNow } from './check-find.mjs';
import { stepMax, waitingOn } from './check-limits.mjs';
import {
    along,
    boxOf,
    moveAlong,
    pointIn,
    pointsOf,
    wayOf,
} from './check-paths.mjs';
import { letGo, pointerOf, press } from './check-pointer.mjs';
import { glideTo, scrollDown, scrollTo, typeInto } from './pace.mjs';

export async function act(page, step, pace) {
    // No gliding to what a step goes by while the pointer is held: that
    // would drag it there
    const watched = pace.glide > 0 && !pointerOf(page).down;
    const find = (field = false) =>
        locate(page, step.target, field, step.selector, step.frame, step.nth);

    switch (step.do) {
        case 'open': {
            const answer = await waitingOn(() =>
                page.goto(step.url, {
                    waitUntil: 'domcontentloaded',
                    timeout: stepMax() * 2,
                }),
            );

            if (answer?.headers()['x-check-refused']) {
                throw new Error('net::ERR_BLOCKED_BY_CLIENT');
            }

            // Asking for a name and password before the page, as the
            // browser's own box does
            if (
                answer?.status() === 401 &&
                answer.headers()['www-authenticate']
            ) {
                throw new Error('SIGN_IN_FIRST');
            }

            if (answer && answer.status() >= 400) {
                // A page asking whether this is a person, not the site
                const wall = await page
                    .evaluate(() =>
                        /just a moment|attention required|verify you are (a )?human|are you a robot|captcha|access denied|checking your browser/i.test(
                            `${document.title} ${(document.body?.innerText ?? '').slice(0, 3000)}`,
                        ),
                    )
                    .catch(() => false);

                const said = {
                    401: 'not allowed without signing in',
                    403: 'not allowed',
                    404: 'no such page',
                    410: 'gone',
                    429: 'asked too often',
                    500: 'the site went wrong',
                    502: 'the site is down',
                    503: 'the site is down for now',
                    504: 'the site took too long',
                }[answer.status()];

                throw new Error(
                    wall
                        ? 'BOT_WALL'
                        : `The page answered ${answer.status()}${said ? ` (${said})` : ''}.`,
                );
            }

            // Its pictures and styles too, as far as they come in a few
            // seconds: a page with a tracker that never finishes is still open
            await page
                .waitForLoadState('load', { timeout: 5000 })
                .catch(() => {});
            break;
        }
        case 'click': {
            const thing = await find();
            if (watched) await glideTo(thing, pace.glide);
            await thing.click({ timeout: stepMax() });
            break;
        }
        case 'hover': {
            // Pointed at and left there: a menu that opens on its own, a
            // picture's caption that shows only then
            const thing = await find();
            if (watched) await glideTo(thing, pace.glide);
            await thing.hover({ timeout: stepMax() });
            break;
        }
        case 'type': {
            const thing = await find(true);
            const input = await thing
                .evaluate((element) => element.type ?? '')
                .catch(() => '');
            if (watched) await glideTo(thing, pace.glide);

            if (['range', 'color'].includes(input)) {
                // A slider is set, as dragging it would
                await thing.evaluate((element, value) => {
                    // Through the browser's own setter, so a site that
                    // watches its fields (React) hears of it
                    Reflect.set(
                        HTMLInputElement.prototype,
                        'value',
                        value,
                        element,
                    );
                    element.dispatchEvent(
                        new Event('input', { bubbles: true }),
                    );
                    element.dispatchEvent(
                        new Event('change', { bubbles: true }),
                    );
                }, step.text ?? '');
            } else if (
                (watched || pace.typing > 0) &&
                !['date', 'time', 'datetime-local', 'month', 'week'].includes(
                    input,
                )
            ) {
                // A date is filled whole: typed key by key, its parts are
                // read in the order the browser's language puts them
                await typeInto(thing, step.text ?? '', pace.typing, {
                    options: { timeout: stepMax() },
                });
            } else {
                await thing.fill(step.text ?? '', { timeout: stepMax() });
            }
            break;
        }
        case 'paste': {
            // As the clipboard would: a paste event carrying the text as
            // text/plain, at the thing named -- clicked first, as a person
            // would, words in an editor as much as a field -- or else at
            // whatever has the caret. A page that does nothing with it gets
            // the text put in, as a browser's own paste does.
            let at;

            if (step.target) {
                at = await find();
                if (watched) await glideTo(at, pace.glide);
                await at.click({ timeout: stepMax() });
            } else {
                at = (step.frame ? page.frameLocator(step.frame) : page)
                    .locator(':root')
                    .first();
            }

            await at.evaluate(
                (element, [text, named]) => {
                    const doc = element.ownerDocument;
                    let focused = doc.activeElement;

                    while (focused?.shadowRoot?.activeElement) {
                        focused = focused.shadowRoot.activeElement;
                    }

                    const focusedHere =
                        focused && focused !== doc.body ? focused : null;
                    // The deeper of the two, when one holds the other: a
                    // paragraph in the editor that has the caret, or the
                    // field inside the box that was clicked
                    const to = !named
                        ? (focusedHere ?? doc.body)
                        : focusedHere && element.contains(focusedHere)
                          ? focusedHere
                          : element;
                    const data = new DataTransfer();
                    data.setData('text/plain', text);
                    const event = new ClipboardEvent('paste', {
                        clipboardData: data,
                        bubbles: true,
                        cancelable: true,
                        composed: true,
                    });

                    if (to.dispatchEvent(event) && focusedHere) {
                        doc.execCommand('insertText', false, text);
                    }
                },
                [step.text ?? '', Boolean(step.target)],
                { timeout: stepMax() },
            );
            break;
        }
        case 'choose': {
            const thing = await find(true);
            if (watched) await glideTo(thing, pace.glide);

            // By the words an option shows, or else its value -- whichever
            // the list has, looked for without waiting on the one it lacks,
            // as the options may still be coming in
            const text = step.text ?? '';
            const deadline = Date.now() + stepMax();
            let by = null;

            while (!by) {
                by = await thing
                    .evaluate((element, text) => {
                        // Not a list of the browser's own: said so below
                        if (element.tagName !== 'SELECT') {
                            return 'label';
                        }

                        const options = [...element.options];

                        if (options.some((one) => one.label.trim() === text)) {
                            return 'label';
                        }

                        return options.some((one) => one.value === text)
                            ? 'value'
                            : null;
                    }, text)
                    .catch(() => null);

                if (!by) {
                    if (Date.now() > deadline) {
                        throw new Error('NO_OPTION');
                    }

                    await page.waitForTimeout(150);
                }
            }

            await thing
                .selectOption(
                    by === 'label' ? { label: text } : { value: text },
                    {
                        timeout: stepMax(),
                    },
                )
                .catch(() => {
                    throw new Error('NO_OPTION');
                });
            break;
        }
        case 'upload': {
            if (!step.file?.data) {
                throw new Error('NO_FILE');
            }

            const file = {
                name: step.file.name || 'file',
                mimeType: step.file.type || 'application/octet-stream',
                buffer: Buffer.from(step.file.data, 'base64'),
            };
            const root = step.frame ? page.frameLocator(step.frame) : page;
            // The file field itself, though a site often hides it behind a
            // button of its own
            const field = step.selector
                ? root.locator(step.selector).first()
                : root
                      .getByLabel(step.target ?? '')
                      .and(root.locator('input[type=file]'))
                      .first();

            // Looked for, not waited for: a missing one would hold the step
            // for Playwright's own 30 s before the button was tried
            if (
                (await field.count().catch(() => 0)) &&
                (await field
                    .evaluate((element) => element.type === 'file', null, {
                        timeout: 1000,
                    })
                    .catch(() => false))
            ) {
                await field.setInputFiles(file, { timeout: stepMax() });
                break;
            }

            // A button that asks for a file: the file given when it asks
            const thing = await find();
            if (watched) await glideTo(thing, pace.glide);
            const [chooser] = await Promise.all([
                page.waitForEvent('filechooser', { timeout: stepMax() }),
                thing.click({ timeout: stepMax() }),
            ]);
            await chooser.setFiles(file);
            break;
        }
        case 'press':
            await page.keyboard.press(step.key);
            break;
        case 'back': {
            const back = await page.goBack({
                waitUntil: 'domcontentloaded',
                timeout: stepMax() * 2,
            });

            if (!back) {
                throw new Error('NO_BACK');
            }
            break;
        }
        case 'scroll': {
            // To a thing further down, or else a screen further down: for
            // showing a long page, gently
            if (step.target) {
                const thing = await find();
                await scrollTo(thing);
                await thing.scrollIntoViewIfNeeded({ timeout: stepMax() });
            } else {
                await scrollDown(page);
            }
            break;
        }
        case 'see': {
            const thing = await find();
            // Pointed at, for whoever watches the film
            if (watched) await glideTo(thing, pace.glide);
            break;
        }
        case 'gone': {
            // Gone, or never there: given the time a step has to go
            const deadline = Date.now() + stepMax();

            await waitingOn(async () => {
                while (await showingNow(page, step.target, step.frame)) {
                    if (Date.now() > deadline) {
                        throw new Error('STILL_THERE');
                    }

                    await page.waitForTimeout(150);
                }
            });
            break;
        }
        case 'address': {
            // The address the page is at has these words in it, as it reads
            const has = () => {
                const at = page.url();
                let read = at;

                try {
                    read = decodeURI(at);
                } catch {
                    // Left as it is
                }

                return [at, read].some((one) =>
                    one.toLowerCase().includes(String(step.text).toLowerCase()),
                );
            };
            const deadline = Date.now() + stepMax();

            await waitingOn(async () => {
                while (!has()) {
                    if (Date.now() > deadline) {
                        throw new Error(`NOT_AT ${page.url()}`);
                    }

                    await page.waitForTimeout(150);
                }
            });
            break;
        }
        case 'down':
        case 'drag': {
            // Pressed on a thing, at a point in it -- and for a drag, moved
            // and let go in the same step
            const box = await boxOf(page, await find());
            const pointer = pointerOf(page);
            const start = pointIn(box, pointsOf(step.at)[0]);
            await letGo(page);
            await moveAlong(
                page,
                watched ? along([{ ...pointer }, start], false) : [start],
                {},
                pace,
            );
            await press(page, step);

            if (step.do === 'drag') {
                await moveAlong(
                    page,
                    await wayOf(page, step, start, box, false),
                    step,
                    pace,
                );
                await letGo(page);
            }
            break;
        }
        case 'move': {
            const box = step.target ? await boxOf(page, await find()) : null;
            await moveAlong(
                page,
                await wayOf(page, step, { ...pointerOf(page) }, box, true),
                step,
                pace,
            );
            break;
        }
        case 'up':
            await letGo(page);
            break;
        case 'shot':
            break;
    }
}
