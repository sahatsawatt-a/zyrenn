// Layers over a photo, in the photo editor's page: words and a box added,
// each dragged on the photo; copied (Ctrl+J), taken away (Delete), undone
// and done again; the box half see-through; saved -- the picture kept is
// measured where the box went -- and opened again, its layers there to be
// changed. Then at a phone's width. Puts its photo in the Drive behind the
// scenes, and takes what it made away again.
import { fileURLToPath } from 'node:url';
import { open, putInDrive, runBoard, SHOTS, tinker } from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const RUN = Date.now().toString().slice(-6);
const NAME = `layers-${RUN}.jpg`;
const PHOTO = fileURLToPath(
    new URL('../../public/demo/editor/road.jpg', import.meta.url),
);

await runBoard(
    '/drive',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const ref = putInDrive(ctx, PHOTO, NAME, 'image/jpeg');
        const lastFile = tinker(
            `echo App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->value('id');`,
        );
        const origin = new URL(page.url()).origin;

        await open(page, `${origin}/media/${ref}`);
        await byTest('photo-picture').waitFor();
        await byTest('photo-tab-layers').click();
        await byTest('graphic-stage').waitFor();

        const layerRows = page.locator(
            '[data-test="layer-list"] [data-layer-name]',
        );
        const surface = () =>
            page.locator('[data-test="graphic-stage"] canvas.upper-canvas');
        /** A drag on the photo, from and to fractions of it. */
        const drag = async (from, to) => {
            const box = await surface().boundingBox();
            await page.mouse.move(
                box.x + box.width * from[0],
                box.y + box.height * from[1],
            );
            await page.mouse.down();
            await page.mouse.move(
                box.x + box.width * to[0],
                box.y + box.height * to[1],
                { steps: 10 },
            );
            await page.mouse.up();
        };

        // ------------------------------------------- words, typed in the panel
        await byTest('layer-add-text').click();
        await soon(
            'words are added as a layer, and chosen',
            async () =>
                (await layerRows.count()) === 1 &&
                (await byTest('layer-text').count()) === 1,
        );
        await byTest('layer-text').fill('Plan it. Post it.');
        await byTest('layer-text').press('Tab');
        await soon(
            'the layer is called by its words',
            async () =>
                (await layerRows.first().getAttribute('data-layer-name')) ===
                'Plan it. Post it.',
        );
        await drag([0.5, 0.5], [0.5, 0.2]);

        // ------------------------------------------- a box, half see-through, dragged
        await byTest('layer-add-shape').click();
        await byTest('layer-shape-rect').click();
        await soon(
            'a box is added above the words',
            async () =>
                (await layerRows.count()) === 2 &&
                (await layerRows.first().getAttribute('data-layer-name')) ===
                    'Box',
        );
        // The slider is the input itself
        await byTest('layer-opacity').evaluate((input) => {
            input.value = '50';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
        });
        await drag([0.5, 0.5], [0.75, 0.75]);

        // ------------------------------------------- copied, taken away, undone
        await page.keyboard.press('Control+j');
        await soon(
            'Ctrl+J copies the chosen layer',
            async () => (await layerRows.count()) === 3,
        );
        await page.keyboard.press('Delete');
        await soon(
            'Delete takes the chosen layer away',
            async () => (await layerRows.count()) === 2,
        );
        await page.keyboard.press('Control+z');
        await soon(
            'undone, it is back',
            async () => (await layerRows.count()) === 3,
        );
        await page.keyboard.press('Control+Shift+z');
        await soon(
            'and done again',
            async () => (await layerRows.count()) === 2,
        );
        check(
            'the rail counts the layers',
            (await byTest('photo-tab-layers').innerText()).includes('2'),
        );
        await page.screenshot({ path: `${SHOTS}/photo-layers.png` });

        // ------------------------------------------- saved, and measured
        await byTest('photo-save').click();
        await byTest('photo-editor').waitFor({ state: 'detached' });
        let made = '';
        await soon(
            'saved, a new picture is kept beside the photo',
            async () => {
                made = tinker(
                    `echo ${me}->driveFiles()->where('id', '>', ${Number(lastFile)})->whereNotNull('source_id')->where('ext', '<>', 'ora')->latest('id')->value('ref_id') ?? '';`,
                );

                return made !== '';
            },
        );

        /** The kept picture's colour at fractions of it. */
        const colours = (src, at) =>
            page.evaluate(
                async ({ src, at }) => {
                    const image = new Image();
                    image.src = src;
                    await image.decode();
                    const canvas = document.createElement('canvas');
                    canvas.width = image.naturalWidth;
                    canvas.height = image.naturalHeight;
                    const context = canvas.getContext('2d');
                    context.drawImage(image, 0, 0);

                    return at.map(([x, y]) => [
                        ...context.getImageData(
                            Math.round(x * canvas.width),
                            Math.round(y * canvas.height),
                            1,
                            1,
                        ).data,
                    ]);
                },
                { src, at },
            );
        const [[r, g, b]] = await colours(`/drive/files/${made}`, [
            [0.75, 0.75],
        ]);
        const [[r0, g0, b0]] = await colours(`/drive/files/${ref}`, [
            [0.75, 0.75],
        ]);
        check(
            'the half see-through purple box is in the picture where it was dragged',
            b > g + 30 && b0 <= g0 + 10,
            `kept ${r},${g},${b}; the photo ${r0},${g0},${b0}`,
        );

        // ------------------------------------------- opened again: the layers are there
        await open(page, `${origin}/media/${made}`);
        await byTest('photo-picture').waitFor();
        await byTest('photo-tab-layers').click();
        await soon(
            'opened again, its two layers are there to change',
            async () => (await layerRows.count()) === 2,
        );
        await layerRows.last().locator('[data-test="layer-choose"]').click();
        check(
            'the words are as they were typed',
            (await byTest('layer-text').inputValue()) === 'Plan it. Post it.',
        );

        // ------------------------------------------- a picture from the computer, as a layer
        await byTest('layer-upload-input').setInputFiles(
            PHOTO.replace('road.jpg', 'fjord.jpg'),
        );
        await soon(
            'a picture uploaded is kept in the Drive and laid over the photo, fitted inside half of it',
            async () =>
                (await layerRows.count()) === 3 &&
                (await layerRows.first().getAttribute('data-layer-name')) ===
                    'fjord.jpg',
        );
        await soon(
            'the picture shows on the photo, chosen, and the edit can be saved',
            async () =>
                !(await byTest('photo-save').isDisabled()) &&
                (await page.evaluate(() => {
                    const canvas = document.querySelector(
                        '[data-test="graphic-stage"] canvas.lower-canvas',
                    );
                    // Read from a copy: the stage's own is read again and again
                    const copy = document.createElement('canvas');
                    copy.width = canvas.width;
                    copy.height = canvas.height;
                    const context = copy.getContext('2d');
                    context.drawImage(canvas, 0, 0);
                    // The middle of the photo is the picture's now: a fjord's blue
                    const [r, , b] = context.getImageData(
                        canvas.width / 2,
                        canvas.height / 2,
                        1,
                        1,
                    ).data;

                    return b > r;
                })),
        );
        await page.screenshot({ path: `${SHOTS}/photo-layers-picture.png` });

        // ------------------------------------------- at a phone's width
        await page.setViewportSize({ width: 390, height: 800 });
        await soon(
            'at a phone’s width the photo and its layers still show',
            async () => {
                const stage = await byTest('graphic-stage').boundingBox();
                const panel = await byTest('layers-panel').boundingBox();

                return stage?.width > 300 && panel?.width > 300;
            },
        );
        await page.screenshot({ path: `${SHOTS}/photo-layers-phone.png` });
    },
    { canvas: false, width: 1400, height: 900 },
);
