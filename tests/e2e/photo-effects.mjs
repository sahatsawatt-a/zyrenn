// Effects, filters and styles in the photo editor: a warm light leak from
// the shelf laid over the photo as a layer blended by Screen; a black and
// white look put on the photo itself as a filter; a box given an outline
// round it as its style; Thai words in a served font, given a ready-made
// style. Saved, the picture is drawn with them all; opened again, each is
// still there to change.
import { fileURLToPath } from 'node:url';
import { open, putInDrive, runBoard, SHOTS, tinker } from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const RUN = Date.now().toString().slice(-6);
const NAME = `effects-${RUN}.jpg`;
const PHOTO = fileURLToPath(
    new URL('../../public/demo/editor/road.jpg', import.meta.url),
);

const grey = ([r, g, b]) =>
    Math.abs(r - g) < 6 && Math.abs(g - b) < 6 && Math.abs(r - b) < 6;
const white = ([r, g, b]) => r > 235 && g > 235 && b > 235;

await runBoard(
    '/drive',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const ref = putInDrive(ctx, PHOTO, NAME, 'image/jpeg');
        const origin = new URL(page.url()).origin;
        const layerRows = page.locator(
            '[data-test="layer-list"] [data-layer-name]',
        );
        const row = (name) =>
            page.locator(
                `[data-test="layer-list"] [data-layer-name="${name}"]`,
            );

        /** A pixel of the photo and its layers as the stage shows them. */
        const stageAt = (where) =>
            page.evaluate(([x, y]) => {
                const shown = document.querySelector(
                    '[data-test="graphic-stage"] canvas.lower-canvas',
                );
                const copy = document.createElement('canvas');
                copy.width = shown.width;
                copy.height = shown.height;
                const context = copy.getContext('2d', {
                    willReadFrequently: true,
                });
                context.drawImage(shown, 0, 0);

                return [
                    ...context.getImageData(
                        Math.round(x * shown.width),
                        Math.round(y * shown.height),
                        1,
                        1,
                    ).data,
                ];
            }, where);
        const openLayers = async (file) => {
            await open(page, `${origin}/media/${file}`);
            await byTest('photo-picture').waitFor();
            await byTest('photo-tab-layers').click();
            await byTest('graphic-stage').waitFor();
            await soon('the photo is drawn on the stage', async () => {
                const [, , , a] = await stageAt([0.5, 0.5]);

                return a === 255;
            });
        };

        await openLayers(ref);

        // ------------------------------------------- a light leak from the shelf
        await byTest('effects').locator('[data-fold-toggle]').click();
        await soon(
            'the shelf shows each effect on the photo',
            async () =>
                (await byTest('effect-leak-warm').locator('img').count()) === 1,
        );
        const before = await stageAt([0.03, 0.5]);
        await byTest('effect-leak-warm').click();
        await soon(
            'the leak is a layer of its own',
            async () => (await row('Warm leak').count()) === 1,
        );
        check(
            'blended by Screen, as it says',
            (await byTest('layer-blend').inputValue()) === 'screen',
        );
        await soon('the photo is lit warmly at its edge', async () => {
            const now = await stageAt([0.03, 0.5]);

            return now[0] > before[0] + 25 && now[0] > now[2];
        });

        // ------------------------------------------- a look on the photo itself
        await row('Warm leak').locator('[data-test="layer-eye"]').click();
        await byTest('effect-noir').click();
        await soon(
            'black and white is a filter on the photo, there to change',
            async () =>
                (await byTest('filters')
                    .locator('[data-test="filter-duotone"]')
                    .count()) === 1,
        );
        await soon('the photo is grey', async () =>
            grey(await stageAt([0.85, 0.45])),
        );

        // ------------------------------------------- a box with an outline round it
        await byTest('layer-add-shape').click();
        await byTest('layer-shape-rect').click();
        await soon('a box', async () => (await row('Box').count()) === 1);
        // Just outside its right edge, inside the outline (6 px): the box is 360 px across, in the middle of 1080
        const outside = [(720 + 4) / 1080, 0.42];
        const was = await stageAt(outside);
        check('outside the box is the photo', !white(was), JSON.stringify(was));
        await byTest('style-outline').check();
        await soon('an outline is drawn round it', async () =>
            white(await stageAt(outside)),
        );

        // ------------------------------------------- Thai words in a served font
        await byTest('layer-add-text').click();
        await byTest('layer-text').fill('สวัสดี');
        await byTest('layer-text').blur();
        await byTest('layer-font').selectOption('display');
        await soon(
            'the Thai words are drawn in Prompt, fetched with the app',
            () =>
                page.evaluate(() =>
                    document.fonts.check('700 40px Prompt', 'สวัสดี'),
                ),
        );
        await byTest('layer-text-style').selectOption('neon');
        await soon('the neon style glows', async () =>
            byTest('style-glow').isChecked(),
        );
        await page.screenshot({ path: `${SHOTS}/photo-effects.png` });

        // ------------------------------------------- saved, and drawn with them all
        const last = tinker(`echo ${me}->driveFiles()->max('id');`);
        await byTest('photo-save').click();
        await byTest('photo-editor').waitFor({ state: 'detached' });
        let made = '';
        await soon('saved', async () => {
            made = tinker(
                `echo ${me}->driveFiles()->where('id', '>', ${last})->whereNotNull('source_id')->where('ext', '<>', 'ora')->latest('id')->value('ref_id') ?? '';`,
            );

            return made !== '';
        });
        const picture = await page.evaluate(
            async ({ src, outside }) => {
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
                const read = (x, y) => [
                    ...context.getImageData(
                        Math.round(x * canvas.width),
                        Math.round(y * canvas.height),
                        1,
                        1,
                    ).data,
                ];

                return { photo: read(0.85, 0.85), outline: read(...outside) };
            },
            { src: `/drive/files/${made}`, outside },
        );
        check(
            'the picture kept is black and white, the box outlined',
            grey(picture.photo) && white(picture.outline),
            JSON.stringify(picture),
        );

        // ------------------------------------------- opened again
        await openLayers(made);
        await soon(
            'opened again, the leak, the box and the words are layers',
            async () => (await layerRows.count()) === 3,
        );
        check(
            'the photo’s filter is there to change',
            (await byTest('filters')
                .locator('[data-test="filter-duotone"]')
                .count()) === 1,
        );
        await row('Box').locator('[data-test="layer-choose"]').click();
        check(
            'the box’s outline is there to change',
            await byTest('style-outline').isChecked(),
        );

        // ------------------------------------------- at a phone's width
        await page.setViewportSize({ width: 390, height: 800 });
        await soon(
            'at a phone’s width the effects are there to add',
            async () => {
                const box = await byTest('effects').boundingBox();

                return box && box.width <= 390;
            },
        );
        await page.screenshot({ path: `${SHOTS}/photo-effects-phone.png` });
    },
    { canvas: false, width: 1400, height: 900 },
);
