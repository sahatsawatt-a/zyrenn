// The photo editor as it is laid out where there is room: dark in a light
// app, its menus and pickers too; every tool in one column, those alike
// behind one button with the others in the bar over the picture; a tool's
// letter taking it up from the crop; light changed with what is laid over the
// photo still there, and the original held up over it all; History, each
// step named, gone back to and on again; the menus doing what they say.
import { fileURLToPath } from 'node:url';
import { open, putInDrive, runBoard, SHOTS } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const PHOTO = fileURLToPath(
    new URL('../../public/demo/editor/road.jpg', import.meta.url),
);

await runBoard(
    '/drive',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const origin = new URL(page.url()).origin;
        const ref = putInDrive(ctx, PHOTO, `look-${RUN}.jpg`, 'image/jpeg');
        await open(page, `${origin}/media/${ref}`);
        await byTest('photo-picture').waitFor();

        /** How light what is behind something is, 0 to 1. */
        const lightness = (selector) =>
            page.evaluate((at) => {
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 1;
                const context = canvas.getContext('2d');
                context.fillStyle = getComputedStyle(
                    document.querySelector(at),
                ).backgroundColor;
                context.fillRect(0, 0, 1, 1);
                const [r, g, b] = context.getImageData(0, 0, 1, 1).data;

                return (r + g + b) / 765;
            }, selector);
        /** The colour on the stage's canvas, at fractions of it. */
        const seenAt = (x, y) =>
            page.evaluate(
                ([fx, fy]) => {
                    const canvas = document.querySelector(
                        '[data-test="graphic-stage"] canvas.lower-canvas',
                    );
                    const copy = document.createElement('canvas');
                    copy.width = copy.height = 1;
                    const context = copy.getContext('2d', {
                        willReadFrequently: true,
                    });
                    context.drawImage(
                        canvas,
                        -Math.round(canvas.width * fx),
                        -Math.round(canvas.height * fy),
                    );

                    return [...context.getImageData(0, 0, 1, 1).data];
                },
                [x, y],
            );
        const grey = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) < 6;

        // ------------------------------------------- dark, in a light app
        check(
            'the editor is dark while the app round it is light',
            (await lightness('[data-test="photo-editor"]')) < 0.2 &&
                (await lightness('body')) > 0.8,
        );
        await byTest('menu-image').click();
        await page.getByRole('menuitem', { name: 'Turn right' }).waitFor();
        check(
            'and so are its menus',
            (await lightness('[role="menu"]')) < 0.3,
            String(await lightness('[role="menu"]')),
        );
        await page.screenshot({ path: `${SHOTS}/photo-look-menu.png` });

        // ------------------------------------------- a menu does what it says
        await page.getByRole('menuitem', { name: 'Turn right' }).click();
        await page.locator('[role="menu"]').waitFor({ state: 'detached' });
        await byTest('photo-side-history').click();
        const steps = byTest('photo-history').locator('button');
        await soon(
            'turned from the menu, it is a step of the history',
            async () =>
                (await steps.allInnerTexts()).join('|') === 'Opened|Turned',
            async () => (await steps.allInnerTexts()).join('|'),
        );

        // ------------------------------------------- tools alike share a button
        await page.keyboard.press('g');
        await soon(
            'from the crop, G takes up the bucket, the gradient beside it in the bar',
            async () =>
                (await byTest('tool-fill').getAttribute('aria-pressed')) ===
                    'true' &&
                (await byTest('paint-tool-bucket').getAttribute(
                    'aria-checked',
                )) === 'true' &&
                (await byTest('paint-tool-gradient').count()) === 1,
        );
        await byTest('paint-tool-gradient').click();
        await byTest('tool-light').click();
        await byTest('tool-fill').click();
        check(
            'another taken up and back, its button has the one last in hand',
            (await byTest('paint-tool-gradient').getAttribute(
                'aria-checked',
            )) === 'true',
        );

        // ------------------------------------------- light changed under what is laid over it
        await byTest('layer-add-shape').click();
        await byTest('layer-shape-rect').click();
        await soon(
            'a shape added from the tools is chosen, its settings beside it',
            async () =>
                (await byTest('layer-settings').count()) === 1 &&
                (await byTest('photo-tab-layers').innerText()).includes('1'),
        );
        await soon('it is on the stage', async () => {
            const [r, , b] = await seenAt(0.5, 0.5);

            return b > r + 40;
        });
        // Somewhere with colour in it, out from under the shape
        let spot = null;

        for (const at of [
            [0.1, 0.1],
            [0.1, 0.3],
            [0.1, 0.5],
            [0.1, 0.7],
            [0.3, 0.1],
            [0.5, 0.1],
            [0.7, 0.1],
            [0.9, 0.3],
        ]) {
            const [r, g, b] = await seenAt(...at);

            if (Math.max(r, g, b) - Math.min(r, g, b) > 25) {
                spot = at;
                break;
            }
        }

        check('the photo has colour to lose', spot !== null);
        await byTest('photo-tab-adjust').click();
        await byTest('look-mono').click();
        await soon(
            'the photo is made grey under it, the shape still there in its colour',
            async () =>
                grey(await seenAt(...spot)) && !grey(await seenAt(0.5, 0.5)),
            async () =>
                `${await seenAt(...spot)}, shape ${await seenAt(0.5, 0.5)}`,
        );
        await page.screenshot({ path: `${SHOTS}/photo-look-develop.png` });

        // ------------------------------------------- the original held up over it
        const compare = await byTest('photo-compare').boundingBox();
        await page.mouse.move(compare.x + 10, compare.y + 10);
        await page.mouse.down();
        await soon(
            'held to compare, the original is shown over the layers',
            async () => (await byTest('photo-picture').count()) === 1,
        );
        await page.mouse.up();
        await soon(
            'and let go, the layers again',
            async () => (await byTest('photo-picture').count()) === 0,
        );

        // ------------------------------------------- gone back, and on again
        await byTest('photo-side-history').click();
        check(
            'each step is named by what was done',
            /^Opened\|Turned\|Added .+\|A look$/.test(
                (await steps.allInnerTexts()).join('|'),
            ),
            (await steps.allInnerTexts()).join('|'),
        );
        await steps.nth(2).click();
        await soon(
            'a step clicked is gone back to',
            async () => !grey(await seenAt(...spot)),
        );
        await steps.nth(3).click();
        await soon('and the last one gone on to again', async () =>
            grey(await seenAt(...spot)),
        );

        // ------------------------------------------- size and format, behind its button
        await byTest('menu-file').click();
        await page.getByRole('menuitem', { name: 'Size and format…' }).click();
        await byTest('save-size').waitFor();
        const box = await byTest('save-size').boundingBox();
        check(
            'Size and format opens by Save, on the screen',
            box.y > 0 && box.x + box.width <= 1400,
            JSON.stringify(box),
        );
        await page.keyboard.press('Escape');

        // ------------------------------------------- a small window
        await page.setViewportSize({ width: 1180, height: 640 });
        await soon(
            'in a small window nothing runs off it, and Save is there',
            async () => {
                const save = await byTest('photo-save').boundingBox();
                const side = await byTest('photo-side').boundingBox();

                return (
                    save &&
                    side &&
                    save.x + save.width <= 1180 &&
                    side.x + side.width <= 1180 &&
                    side.y + side.height <= 640
                );
            },
        );
        await page.screenshot({ path: `${SHOTS}/photo-look-small.png` });
    },
    { canvas: false, width: 1400, height: 900 },
);
