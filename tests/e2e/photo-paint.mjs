// Painting and retouching a photo in the photo editor: a purple stroke
// brushed across the sky onto a paint layer of its own, part of it erased
// and the erasing undone; a purple dot healed away from the sky round it;
// sky cloned onto the dark rocks; a gradient that stays inside a box chosen;
// a colour taken by the eyedropper. Saved, the picture keeps the paint and a
// layered file (.ora) is kept beside it, which opens again with its paint
// layer. One like GIMP makes -- without our own part in it -- opens too,
// its bottom layer the photo, and saves as a new picture.
import { fileURLToPath } from 'node:url';
import {
    open,
    photoSaveOptions,
    putInDrive,
    runBoard,
    SHOTS,
    tinker,
} from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const RUN = Date.now().toString().slice(-6);
const NAME = `paint-${RUN}.jpg`;
const PHOTO = fileURLToPath(
    new URL('../../public/demo/editor/road.jpg', import.meta.url),
);

const purple = ([r, g, b]) => b > 150 && r < 190 && g < 130;
const pale = ([r, g, b]) => r > 140 && g > 140 && b > 140;

await runBoard(
    '/drive',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const ref = putInDrive(ctx, PHOTO, NAME, 'image/jpeg');
        const origin = new URL(page.url()).origin;
        // Each tool as it starts, whatever an earlier run left
        await page.evaluate(() =>
            localStorage.removeItem('photo-editor.paint'),
        );

        const layerRows = page.locator(
            '[data-test="layer-list"] [data-layer-name]',
        );
        const at = async ([x, y]) => {
            const box = await byTest('graphic-stage')
                .locator('canvas.lower-canvas')
                .boundingBox();

            return { x: box.x + box.width * x, y: box.y + box.height * y };
        };
        const drag = async (from, to, steps = 12) => {
            const a = await at(from);
            const b = await at(to);
            await page.mouse.move(a.x, a.y);
            await page.mouse.down();
            await page.mouse.move(b.x, b.y, { steps });
            await page.mouse.up();
        };
        const click = async (where) => {
            const point = await at(where);
            await page.mouse.click(point.x, point.y);
        };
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
        const pressed = async (id) =>
            (await byTest(id).getAttribute('aria-pressed')) === 'true';
        const openLayers = async (file) => {
            await open(page, `${origin}/media/${file}`);
            await byTest('photo-picture').waitFor();
            await byTest('photo-tab-layers').click();
            await byTest('graphic-stage').waitFor();
            await soon('the photo is drawn on the stage', async () =>
                pale(await stageAt([0.5, 0.04])),
            );
        };

        await openLayers(ref);

        // ------------------------------------------- a stroke of the brush
        await page.keyboard.press('b');
        check('B takes up the brush', await pressed('paint-tool-brush'));
        check(
            'it paints on a new paint layer, the photo left as it is',
            (await byTest('paint-target').innerText()).includes(
                'a new paint layer',
            ),
        );
        await drag([0.15, 0.15], [0.45, 0.15]);
        await soon(
            'the stroke is a paint layer of its own',
            async () =>
                (await layerRows.count()) === 1 &&
                (await layerRows.first().getAttribute('data-layer-name')) ===
                    'Paint 1',
        );
        await soon('the stroke is purple across the sky', async () =>
            purple(await stageAt([0.3, 0.15])),
        );

        // ------------------------------------------- erased, and the erasing undone
        await page.keyboard.press('e');
        check(
            'the eraser works on the paint layer chosen',
            (await byTest('paint-target').innerText()).includes('Paint 1'),
        );
        await drag([0.27, 0.15], [0.33, 0.15]);
        await soon('erased, the sky shows again there', async () =>
            pale(await stageAt([0.3, 0.15])),
        );
        await page.keyboard.press('Control+z');
        await soon('undone, the paint is back', async () =>
            purple(await stageAt([0.3, 0.15])),
        );

        // ------------------------------------------- a dot healed away
        await page.keyboard.press('b');
        await drag([0.62, 0.1], [0.63, 0.1], 3);
        await soon('a purple dot in the sky', async () =>
            purple(await stageAt([0.625, 0.1])),
        );
        await page.keyboard.press('j');
        check('J takes up spot healing', await pressed('paint-tool-heal'));
        for (let n = 0; n < 3; n++) {
            await page.keyboard.press(']');
        }
        await drag([0.6, 0.1], [0.65, 0.1], 6);
        await soon(
            'let go, the dot is mended from the sky round it',
            async () => pale(await stageAt([0.625, 0.1])),
        );
        check(
            'still one paint layer: what is mended goes on the one chosen',
            (await layerRows.count()) === 1,
        );

        // ------------------------------------------- sky cloned onto the rocks
        const rocks = await stageAt([0.71, 0.8]);
        check('the rocks are dark', !pale(rocks), JSON.stringify(rocks));
        await page.keyboard.press('s');
        await page.keyboard.down('Alt');
        await click([0.5, 0.05]);
        await page.keyboard.up('Alt');
        await drag([0.7, 0.8], [0.72, 0.8], 4);
        await soon('the sky is copied onto the rocks', async () =>
            pale(await stageAt([0.71, 0.8])),
        );

        // ------------------------------------------- a gradient inside a box
        const outside = await stageAt([0.45, 0.6]);
        await page.keyboard.press('m');
        await drag([0.05, 0.5], [0.3, 0.7]);
        await page.keyboard.press('Shift+g');
        check(
            'Shift+G takes up the gradient',
            await pressed('paint-tool-gradient'),
        );
        await drag([0.05, 0.6], [0.3, 0.6]);
        await soon('the gradient starts purple inside the box', async () =>
            purple(await stageAt([0.07, 0.6])),
        );
        const after = await stageAt([0.45, 0.6]);
        check(
            'and is not painted outside it',
            after.every((value, n) => Math.abs(value - outside[n]) < 6),
            `${JSON.stringify(outside)} → ${JSON.stringify(after)}`,
        );
        await page.keyboard.press('Control+d');

        // ------------------------------------------- a colour taken from the photo
        const before = await byTest('paint-colour').innerText();
        await page.keyboard.press('i');
        await click([0.5, 0.04]);
        await soon(
            'the eyedropper takes the sky’s colour',
            async () =>
                (await byTest('paint-colour').innerText()) !== before &&
                pale(
                    (await byTest('paint-colour').innerText())
                        .match(/[0-9a-f]{2}/g)
                        .map((pair) => Number.parseInt(pair, 16)),
                ),
        );
        await page.screenshot({ path: `${SHOTS}/photo-paint.png` });

        // ------------------------------------------- saved, with its layered file
        await photoSaveOptions(page);
        check(
            'a layered file is kept beside it',
            await byTest('photo-keep-layered').isChecked(),
        );
        const last = tinker(`echo ${me}->driveFiles()->max('id');`);
        await byTest('photo-save').click();
        await byTest('photo-editor').waitFor({ state: 'detached' });
        let made = '';
        let layered = '';
        await soon(
            'saved, the picture and its layered file are kept',
            async () => {
                made = tinker(
                    `echo ${me}->driveFiles()->where('id', '>', ${last})->whereNotNull('source_id')->where('ext', '<>', 'ora')->latest('id')->value('ref_id') ?? '';`,
                );
                layered = tinker(
                    `echo ${me}->driveFiles()->where('id', '>', ${last})->where('ext', 'ora')->latest('id')->value('name') ?? '';`,
                );

                return made !== '' && layered !== '';
            },
        );
        check(
            'the layered file is named after the picture',
            layered === `${NAME.replace('.jpg', '')} (edited).ora`,
            layered,
        );
        const picture = await page.evaluate(async (src) => {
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

            return {
                stroke: read(0.3, 0.15),
                cloned: read(0.71, 0.8),
                healed: read(0.625, 0.1),
            };
        }, `/drive/files/${made}`);
        check(
            'the picture kept has the paint, the clone and the mending in it',
            purple(picture.stroke) &&
                pale(picture.cloned) &&
                pale(picture.healed),
            JSON.stringify(picture),
        );

        // ------------------------------------------- the layered file opened again
        const ora = tinker(
            `echo ${me}->driveFiles()->where('id', '>', ${last})->where('ext', 'ora')->latest('id')->value('ref_id');`,
        );
        await openLayers(ora);
        await soon(
            'opened, the layered file has its paint layer to change again',
            async () =>
                (await layerRows.count()) === 1 &&
                (await layerRows.first().getAttribute('data-layer-name')) ===
                    'Paint 1' &&
                purple(await stageAt([0.3, 0.15])),
        );

        // ------------------------------------------- one as GIMP makes it
        const gimp = tinker(
            `$u = ${me}; $f = App\\Models\\Drive\\DriveFile::where('ref_id', '${ora}')->first(); ` +
                `$disk = Illuminate\\Support\\Facades\\Storage::disk(App\\Models\\Drive\\DriveFile::DISK); ` +
                `$from = '/tmp/ora-in-${RUN}.ora'; $to = '/tmp/gimp-${RUN}.ora'; file_put_contents($from, $disk->get($f->path)); ` +
                `$in = new ZipArchive; $in->open($from); $out = new ZipArchive; $out->open($to, ZipArchive::CREATE | ZipArchive::OVERWRITE); ` +
                `for ($i = 0; $i < $in->numFiles; $i++) { $n = $in->getNameIndex($i); if ($n === 'document.json') { continue; } ` +
                `$out->addFromString($n, $in->getFromIndex($i)); if ($n === 'mimetype') { $out->setCompressionName($n, ZipArchive::CM_STORE); } } ` +
                `$out->close(); $g = App\\Models\\Drive\\DriveFile::keep($to, 'gimp-${RUN}.ora', $u, null, $u); unlink($from); unlink($to); echo $g->ref_id;`,
        );
        await openLayers(gimp);
        await soon(
            'one made elsewhere opens with its layers as paint layers over its photo',
            async () =>
                (await layerRows.count()) === 1 &&
                (await layerRows.first().getAttribute('data-layer-name')) ===
                    'Paint 1' &&
                purple(await stageAt([0.3, 0.15])),
        );
        const lastAgain = tinker(`echo ${me}->driveFiles()->max('id');`);
        await byTest('photo-save').click();
        await byTest('photo-editor').waitFor({ state: 'detached' });
        await soon(
            'saved, it is a new picture made from its photo, kept in the Drive',
            async () =>
                tinker(
                    `echo ${me}->driveFiles()->where('id', '>', ${lastAgain})->whereNotNull('source_id')->where('ext', '<>', 'ora')->count();`,
                ) === '1',
        );

        // ------------------------------------------- at a phone's width
        await openLayers(ref);
        await page.setViewportSize({ width: 390, height: 800 });
        await soon(
            'at a phone’s width every tool is there beside the photo',
            async () => {
                const tools = await byTest('select-tools').boundingBox();
                const area = await byTest('photo-stage-area').boundingBox();
                const smudge = await byTest('paint-tool-smudge').boundingBox();

                return (
                    tools &&
                    area &&
                    smudge &&
                    tools.x + tools.width < 390 &&
                    smudge.y + smudge.height <= area.y + area.height
                );
            },
        );
        await page.screenshot({ path: `${SHOTS}/photo-paint-phone.png` });
    },
    { canvas: false, width: 1400, height: 900 },
);
