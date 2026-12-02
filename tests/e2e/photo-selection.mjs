// Choosing part of a photo in the photo editor, and doing something with
// it: a box of sky chosen and copied to a layer of its own (Ctrl+J), that
// layer moved down onto the road; the rest of the sky taken by the magic
// wand and hidden from the photo (Delete) -- undone and done again; saved,
// and the picture kept measured: the copied sky where it was moved, the
// photo's own sky seen through. Opened again, the layer and the photo's
// mask are there, and what they are made of is in "Photo editor parts".
import { fileURLToPath } from 'node:url';
import { open, putInDrive, runBoard, SHOTS, tinker } from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const RUN = Date.now().toString().slice(-6);
const NAME = `sky-${RUN}.jpg`;
const PHOTO = fileURLToPath(
    new URL('../../public/demo/editor/road.jpg', import.meta.url),
);

await runBoard(
    '/drive',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const ref = putInDrive(ctx, PHOTO, NAME, 'image/jpeg');
        const origin = new URL(page.url()).origin;

        await open(page, `${origin}/media/${ref}`);
        await byTest('photo-picture').waitFor();
        await byTest('photo-tab-layers').click();
        await byTest('graphic-stage').waitFor();

        const layerRows = page.locator(
            '[data-test="layer-list"] [data-layer-name]',
        );
        const surface = () => byTest('selection-overlay');
        const at = async ([x, y]) => {
            const box = await surface().boundingBox();

            return { x: box.x + box.width * x, y: box.y + box.height * y };
        };
        const drag = async (from, to) => {
            const a = await at(from);
            const b = await at(to);
            await page.mouse.move(a.x, a.y);
            await page.mouse.down();
            await page.mouse.move(b.x, b.y, { steps: 10 });
            await page.mouse.up();
        };
        /** Whether the marching ants are drawn: any dot on the overlay. */
        const antsShown = () =>
            page.evaluate(() => {
                const overlay = document.querySelector(
                    '[data-test="selection-overlay"]',
                );
                const copy = document.createElement('canvas');
                copy.width = overlay.width;
                copy.height = overlay.height;
                const context = copy.getContext('2d');
                context.drawImage(overlay, 0, 0);
                const { data } = context.getImageData(
                    0,
                    0,
                    copy.width,
                    copy.height,
                );

                return data.some((value, n) => n % 4 === 3 && value > 0);
            });

        // ------------------------------------------- a box of sky, copied to a layer
        await page.keyboard.press('m');
        check(
            'M takes up the box',
            (await byTest('select-tool-box').getAttribute('aria-pressed')) ===
                'true',
        );
        await drag([0.05, 0.05], [0.45, 0.3]);
        await soon('a box is chosen, its edge marching', antsShown);
        check(
            'what is done to it is done to the photo',
            (await byTest('selection-target').innerText()).includes(
                'the photo',
            ),
        );
        await page.keyboard.press('Control+j');
        await soon(
            'Ctrl+J copies what is chosen to a layer of its own',
            async () =>
                (await layerRows.count()) === 1 &&
                (await layerRows.first().getAttribute('data-layer-name')) ===
                    `${NAME.replace('.jpg', '')} (part)`,
        );

        // Moved down onto the road, once it is drawn there
        await soon(
            'the copied part is drawn where it was taken from',
            async () =>
                (await byTest('graphic-stage').getAttribute('data-drawn')) ===
                '1',
        );
        await page.keyboard.press('v');
        await drag([0.25, 0.175], [0.7, 0.8]);

        // ------------------------------------------- the rest of the sky hidden from the photo
        await byTest('layer-photo').click();
        await page.keyboard.press('Control+d');
        await soon(
            'Ctrl+D lets go of what was chosen',
            async () => !(await antsShown()),
        );
        await page.keyboard.press('w');
        const sky = await at([0.5, 0.04]);
        await page.mouse.click(sky.x, sky.y);
        await soon('the magic wand takes the sky', antsShown);
        await page.keyboard.press('Delete');
        await soon(
            'Delete hides it from the photo, by a mask',
            async () => (await byTest('selection-unmask').count()) === 1,
        );
        await page.keyboard.press('Control+z');
        await soon(
            'undone, the photo shows whole again',
            async () => (await byTest('selection-unmask').count()) === 0,
        );
        await page.keyboard.press('Control+Shift+z');
        await soon(
            'and hidden again',
            async () => (await byTest('selection-unmask').count()) === 1,
        );
        await page.screenshot({ path: `${SHOTS}/photo-selection.png` });

        // ------------------------------------------- saved, and measured
        const before = tinker(
            `echo App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->value('id');`,
        );
        await byTest('photo-save').click();
        await byTest('photo-editor').waitFor({ state: 'detached' });
        let made = '';
        await soon('saved, the edited picture is kept', async () => {
            made = tinker(
                `echo ${me}->driveFiles()->where('id', '>', ${before})->whereNotNull('source_id')->where('ext', '<>', 'ora')->latest('id')->value('ref_id') ?? '';`,
            );

            return made !== '';
        });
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
            const type = (await fetch(src)).headers.get('content-type');

            return {
                type,
                sky: read(0.5, 0.04),
                road: read(0.62, 0.98),
                moved: read(0.7, 0.8),
            };
        }, `/drive/files/${made}`);
        check(
            'the photo’s own sky is seen through, so it is kept as a PNG',
            picture.type === 'image/png' && picture.sky[3] === 0,
            JSON.stringify(picture),
        );
        check(
            'the road under it is still there',
            picture.road[3] === 255,
            JSON.stringify(picture.road),
        );
        check(
            'the copied sky is where its layer was moved: pale, on the dark rocks',
            picture.moved[3] === 255 &&
                picture.moved[0] > 150 &&
                picture.moved[1] > 150,
            JSON.stringify(picture.moved),
        );

        // ------------------------------------------- opened again
        await open(page, `${origin}/media/${made}`);
        await byTest('photo-picture').waitFor();
        await byTest('photo-tab-layers').click();
        await byTest('layer-photo').click();
        await soon(
            'opened again, the layer and the photo’s mask are there',
            async () =>
                (await layerRows.count()) === 1 &&
                (await byTest('selection-unmask').count()) === 1,
        );
        check(
            'what they are made of is kept in “Photo editor parts”',
            Number(
                tinker(
                    `echo ${me}->driveFolders()->where('name', 'Photo editor parts')->first()?->files()->count() ?? 0;`,
                ),
            ) >= 2,
        );

        // ------------------------------------------- at a phone's width
        await page.setViewportSize({ width: 390, height: 800 });
        await soon(
            'at a phone’s width the tools still fit beside the photo',
            async () => {
                const tools = await byTest('select-tools').boundingBox();
                const stage = await byTest('graphic-stage').boundingBox();

                return (
                    tools &&
                    stage &&
                    tools.x >= 0 &&
                    tools.x + tools.width < 390
                );
            },
        );
        await page.screenshot({ path: `${SHOTS}/photo-selection-phone.png` });
    },
    { canvas: false, width: 1400, height: 900 },
);
