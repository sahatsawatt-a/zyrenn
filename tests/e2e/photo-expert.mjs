// The photo editor's expert controls, used as a person would: folded until
// opened; tone, colour by hue, curves and export changing the saved picture,
// read back pixel by pixel; the settings there again when it is reopened; and
// the panel at a phone's width.
//
//     node tests/e2e/photo-expert.mjs
import {
    photoSaveOptions,
    runBoard,
    SHOTS,
    steady,
    tinker,
    until,
} from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

await runBoard(
    '/demo/konva',
    async (ctx) => {
        const { page, check, soon, afterwards, inspectorTitle } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);

        const lastFile = tinker(`echo ${me}->driveFiles()->max('id') ?? 0;`);
        afterwards(() =>
            tinker(
                `${me}->driveFiles()->where('id', '>', ${Number(lastFile)})->get()->each->delete(); echo 'ok';`,
            ),
        );

        // Flat patches, so a colour can be read back exactly: grey, red, green, blue
        const PATCHES = { grey: 0.125, red: 0.375, green: 0.625, blue: 0.875 };
        const picture = Buffer.from(
            await page.evaluate(() => {
                const canvas = document.createElement('canvas');
                canvas.width = 800;
                canvas.height = 400;
                const context = canvas.getContext('2d');
                [
                    ['rgb(128,128,128)', 0],
                    ['rgb(200,40,40)', 200],
                    ['rgb(40,180,60)', 400],
                    ['rgb(40,60,200)', 600],
                ].forEach(([colour, x]) => {
                    context.fillStyle = colour;
                    context.fillRect(x, 0, 200, 400);
                });

                return canvas.toDataURL('image/png').split(',')[1];
            }),
            'base64',
        );

        const board = () =>
            page.evaluate(() => {
                const node = window.Konva.stages[0].find('Image').pop();

                return node?.image()?.src ?? '';
            });
        const read = (src) =>
            page.evaluate(
                async ({ src, patches }) => {
                    const image = new Image();
                    image.src = src;
                    await image.decode();
                    const canvas = document.createElement('canvas');
                    canvas.width = image.naturalWidth;
                    canvas.height = image.naturalHeight;
                    const context = canvas.getContext('2d', {
                        willReadFrequently: true,
                    });
                    context.drawImage(image, 0, 0);
                    const at = (x) =>
                        context
                            .getImageData(
                                Math.floor(canvas.width * x),
                                Math.floor(canvas.height / 2),
                                1,
                                1,
                            )
                            .data.slice(0, 3);
                    const response = await fetch(src);

                    return {
                        width: canvas.width,
                        height: canvas.height,
                        type: response.headers.get('content-type'),
                        bytes: (await response.blob()).size,
                        ...Object.fromEntries(
                            Object.entries(patches).map(([name, x]) => [
                                name,
                                at(x),
                            ]),
                        ),
                    };
                },
                { src, patches: PATCHES },
            );
        const close = (got, want, by) =>
            got.every((value, at) => Math.abs(value - want[at]) <= by);
        const setRange = async (id, value) => {
            const input = byTest(id).locator('input[type="range"]');
            const target = (await input.count()) ? input.first() : byTest(id);
            await target.evaluate((element, to) => {
                element.value = String(to);
                element.dispatchEvent(new Event('input', { bubbles: true }));
                element.dispatchEvent(new Event('change', { bubbles: true }));
            }, value);
        };
        const fold = (id) => byTest(id).locator('[data-fold-toggle]').first();
        const isOpen = async (id) =>
            (await fold(id).getAttribute('aria-expanded')) === 'true';
        const saveAndRead = async (before) => {
            await byTest('photo-save').click();
            await byTest('photo-editor').waitFor({ state: 'detached' });
            const src = await steady(async () => {
                const now = await board();

                return now && now !== before ? now : null;
            });

            return { src, seen: await read(src) };
        };

        // ---- into the editor
        await byTest('open-image-picker').click();
        await page.locator('input[type="file"]').setInputFiles({
            name: 'patches.png',
            mimeType: 'image/png',
            buffer: picture,
        });
        await soon(
            'a picture on the board is chosen',
            async () => (await inspectorTitle()).toLowerCase() === 'image',
            '',
            { timeout: 20000 },
        );
        const first = await steady(board);
        await byTest('edit-photo').click();
        await byTest('photo-tab-adjust').click();
        await byTest('photo-expert').waitFor();

        check(
            'the expert controls start folded away',
            !(await isOpen('photo-expert')) &&
                (await byTest('photo-tone').count()) === 0,
        );
        await photoSaveOptions(page);
        check(
            'and so do the expert ones for how it is saved',
            !(await isOpen('photo-export')),
        );
        await page.keyboard.press('Escape');
        await page.screenshot({ path: `${SHOTS}/photo-expert-closed.png` });

        // ---- tone: one stop up, and WebP at a set quality
        await fold('photo-expert').click();
        await byTest('photo-tone').waitFor();
        await setRange('tone-exposure', 1);
        await soon(
            'the histogram is there and the fold says it is in use',
            async () =>
                (await byTest('photo-histogram').isVisible()) &&
                /in use/i.test(await byTest('photo-expert').innerText()),
        );
        await soon(
            'opening the fold brings its controls into view',
            async () => {
                const exposure = await byTest('tone-exposure').boundingBox();

                return (
                    exposure.y >= 0 &&
                    exposure.y + exposure.height <= page.viewportSize().height
                );
            },
        );
        await page.screenshot({ path: `${SHOTS}/photo-expert-tone.png` });

        await photoSaveOptions(page);
        await fold('photo-export').click();
        await byTest('export-format').click();
        await byTest('export-format-image/webp')
            .or(byTest('export-format-webp'))
            .first()
            .click();
        await setRange('export-quality', 95);
        await steady(() => byTest('photo-export').boundingBox());
        await page.screenshot({ path: `${SHOTS}/photo-expert-export.png` });
        const save = await byTest('photo-save').boundingBox();
        check(
            'with the export fold open, Save stays on the screen',
            save.y + save.height <= page.viewportSize().height,
            JSON.stringify(save),
        );
        const toned = await saveAndRead(first);
        check(
            'one stop up makes grey 128 about 176, as sRGB predicts',
            close(toned.seen.grey, [176, 176, 176], 4),
            JSON.stringify(toned.seen.grey),
        );
        check(
            'saved as WebP, as chosen',
            /webp/.test(toned.seen.type ?? ''),
            toned.seen.type,
        );

        // ---- reopened: the setting is back, and hue work on top of it
        await byTest('edit-photo').click();
        await byTest('photo-tab-adjust').click();
        await byTest('photo-expert').waitFor();
        await soon(
            'reopened, the fold says the expert settings are in use',
            async () =>
                /in use/i.test(await byTest('photo-expert').innerText()),
        );
        if (!(await isOpen('photo-expert'))) {
            await fold('photo-expert').click();
        }
        await byTest('photo-tone').waitFor();
        const kept = await byTest('tone-exposure').evaluate((element) =>
            element.matches('input')
                ? element.value
                : element.querySelector('input')?.value,
        );
        check(
            'the exposure comes back as it was saved',
            Number(kept) === 1,
            kept,
        );

        await byTest('expert-part-hsl').click();
        await byTest('photo-hsl').waitFor();
        await byTest('hsl-band-red').click();
        await setRange('hsl-saturation', -100);
        await page.screenshot({ path: `${SHOTS}/photo-expert-hsl.png` });

        // ---- before and after, by the button and the key
        const pictureBox = () =>
            byTest('photo-picture').screenshot({ type: 'png' });
        const edited = await pictureBox();
        const original = () =>
            until(async () => {
                const now = await pictureBox();

                return now.equals(edited) ? null : now;
            });
        const editedAgain = () =>
            until(async () => {
                const now = await pictureBox();

                return now.equals(edited) ? now : null;
            });
        const compare = await byTest('photo-compare').boundingBox();
        await page.mouse.move(compare.x + 8, compare.y + 8);
        await page.mouse.down();
        const heldButton = await original();
        await page.mouse.up();
        const backButton = await editedAgain();
        await page.keyboard.down('\\');
        const heldKey = await original();
        await page.keyboard.up('\\');
        const backKey = await editedAgain();
        check(
            'holding compare shows the original, and letting go the edit',
            !!heldButton && !!backButton,
        );
        check(
            'so does holding the \\ key, and it does not stick',
            !!heldKey && !!backKey,
        );

        // ---- saved as PNG at an exact side
        await photoSaveOptions(page);
        if (!(await byTest('export-format').isVisible())) {
            await fold('photo-export').click();
        }
        await byTest('export-format').click();
        await byTest('export-format-image/png')
            .or(byTest('export-format-png'))
            .first()
            .click();
        await byTest('export-side').fill('400');
        await byTest('export-side').blur();
        check(
            'quality is hidden for a PNG',
            (await byTest('export-quality').count()) === 0,
        );
        const huey = await saveAndRead(toned.src);
        check(
            'red drained by its own band only, and greys and far hues kept',
            Math.max(...huey.seen.red) - Math.min(...huey.seen.red) <= 3 &&
                close(huey.seen.grey, [176, 176, 176], 3) &&
                huey.seen.green[1] > huey.seen.green[0] + 40 &&
                huey.seen.blue[2] > huey.seen.blue[0] + 40,
            JSON.stringify(huey.seen),
        );
        check(
            'an exact side of 400 gives 400 across',
            huey.seen.width === 400 && huey.seen.height === 200,
            `${huey.seen.width}×${huey.seen.height}`,
        );

        // ---- at a phone's width
        await byTest('edit-photo').click();
        await byTest('photo-tab-adjust').click();
        await page.setViewportSize({ width: 390, height: 780 });
        await byTest('photo-expert').waitFor();
        if (!(await isOpen('photo-expert'))) {
            await fold('photo-expert').click();
        }
        await byTest('expert-part-curves').click();
        await byTest('curve-box').waitFor();
        await byTest('curve-box').scrollIntoViewIfNeeded();
        // (the fold scrolls itself into view as it opens: wait until it has)
        const curveBox = JSON.parse(
            await steady(async () =>
                JSON.stringify(await byTest('curve-box').boundingBox()),
            ),
        );
        await page.mouse.click(
            curveBox.x + curveBox.width * 0.5,
            curveBox.y + curveBox.height * 0.3,
        );
        await soon(
            'a click on the curve adds a point',
            async () =>
                (await page.locator('[data-test^="curve-point-"]').count()) >=
                3,
        );
        await page.screenshot({
            path: `${SHOTS}/photo-expert-phone-curves.png`,
        });
        const fits = await page.evaluate(() => {
            const editor = document.querySelector('[data-test="photo-editor"]');
            const box = editor.getBoundingClientRect();
            const wide = [...editor.querySelectorAll('*')].filter((each) => {
                const rect = each.getBoundingClientRect();

                return rect.width > 0 && rect.right > innerWidth + 1;
            });

            return {
                within: box.right <= innerWidth + 1,
                sticking: wide
                    .slice(0, 4)
                    .map(
                        (each) =>
                            each.getAttribute('data-test') ?? each.tagName,
                    ),
                stage: document
                    .querySelector('[data-test="photo-picture"]')
                    .getBoundingClientRect().height,
            };
        });
        check(
            'at 390 wide nothing runs off the side, and the picture stays in view',
            fits.within && fits.sticking.length === 0 && fits.stage > 60,
            JSON.stringify(fits),
        );
        await byTest('expert-part-detail').click();
        await byTest('photo-detail').waitFor();
        await page.screenshot({
            path: `${SHOTS}/photo-expert-phone-detail.png`,
        });
        await byTest('expert-part-hsl').click();
        await page.screenshot({ path: `${SHOTS}/photo-expert-phone-hsl.png` });
    },
    { width: 1280, height: 800 },
);
