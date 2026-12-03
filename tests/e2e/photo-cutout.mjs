// A photo's background removed in the photo editor, and put right by hand:
// the button says what it waits for while the graphics card is taken, then
// hides everything but what the model keeps; "Show again" brushes part of it
// back, "Hide more" takes part of what was kept, undo takes each back; saved,
// the picture is seen through where hidden, the original is as it was, and
// opened again the mask is there. The model's answer is made here -- a box in
// the middle kept -- so the suite needs no graphics card.
import { fileURLToPath } from 'node:url';
import { open, putInDrive, runBoard, SHOTS, tinker } from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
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

        // The editor offers it only on a machine that has the model
        if (
            !(await page.evaluate(() => {
                const first = document.querySelector('script[data-page]');

                return first
                    ? JSON.parse(first.textContent).props.cutOut
                    : null;
            }))
        ) {
            console.log('SKIPPED: CUTOUT_URL is not set on this machine');

            return;
        }

        const ref = putInDrive(ctx, PHOTO, `cut-${RUN}.jpg`, 'image/jpeg');
        const grey = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = 300;
            canvas.height = 200;
            const context = canvas.getContext('2d');
            context.fillRect(0, 0, 300, 200);
            context.fillStyle = '#fff';
            context.fillRect(90, 60, 120, 80);

            return canvas.toDataURL('image/png').split(',')[1];
        });
        let asked = 0;
        let sent = '';
        await page.route('**/drive/photo-cutouts', async (route) => {
            asked++;
            sent = route.request().headers()['content-type'] ?? '';

            await (asked === 1
                ? route.fulfill({
                      status: 202,
                      json: { waiting: 'The graphics card is busy' },
                  })
                : route.fulfill({
                      contentType: 'image/png',
                      body: Buffer.from(grey, 'base64'),
                  }));
        });

        await open(page, `${origin}/media/${ref}`);
        await byTest('photo-picture').waitFor();
        await byTest('photo-tab-layers').click();
        await byTest('graphic-stage').waitFor();

        /** How solid the photo is on the stage, 0 to 255, at fractions of it. */
        const solidAt = (x, y) =>
            page.evaluate(
                ([fx, fy]) => {
                    const canvas = document.querySelector(
                        '[data-test="graphic-stage"] canvas.lower-canvas',
                    );

                    // One pixel of it copied: the stage's own canvas is not for reading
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

                    return context.getImageData(0, 0, 1, 1).data[3];
                },
                [x, y],
            );
        const brush = async (from, to) => {
            const box = await page
                .locator('[data-test="graphic-stage"] canvas.lower-canvas')
                .boundingBox();
            const at = ([x, y]) => [
                box.x + box.width * x,
                box.y + box.height * y,
            ];
            await page.mouse.move(...at(from));
            await page.mouse.down();
            await page.mouse.move(...at(to), { steps: 12 });
            await page.mouse.up();
        };

        // ------------------------------------------- removed, once the card is free
        check(
            'nothing is hidden, so there is nothing to put right yet',
            (await byTest('cutout-show').count()) === 0,
        );
        await byTest('cutout-remove').click();
        await soon('it says what it waits for', async () =>
            (await byTest('cutout-waiting').count())
                ? (await byTest('cutout-waiting').innerText()).includes(
                      'The graphics card is busy',
                  )
                : false,
        );
        await soon(
            'asked again, the background is hidden and the middle kept',
            async () =>
                (await solidAt(0.1, 0.1)) === 0 &&
                (await solidAt(0.5, 0.5)) === 255,
        );
        check(
            'the photo was sent as a form',
            asked === 2 && sent.startsWith('multipart/form-data'),
            `${asked} ${sent}`,
        );
        await page.screenshot({ path: `${SHOTS}/photo-cutout.png` });

        // ------------------------------------------- put right by hand
        await byTest('cutout-show').click();
        check(
            'what is hidden shows faintly, to brush it back',
            (await byTest('photo-ghost').count()) === 1 &&
                (await byTest('paint-target').innerText()).includes(
                    'the photo',
                ),
        );
        await brush([0.08, 0.15], [0.2, 0.15]);
        await soon(
            '“Show again” brushes part of it back',
            async () =>
                (await solidAt(0.14, 0.15)) > 240 &&
                (await solidAt(0.14, 0.6)) === 0,
        );
        await page.screenshot({ path: `${SHOTS}/photo-cutout-ghost.png` });
        // Undone at once, while the stroke's own mask is still being read in:
        // what is drawn last must be what was undone to
        await page.evaluate(() => {
            const { prototype } = HTMLImageElement;
            const src = Object.getOwnPropertyDescriptor(prototype, 'src');
            Object.defineProperty(prototype, 'src', {
                ...src,
                set(value) {
                    const read = () => src.set.call(this, value);

                    if (String(value).startsWith('blob:')) {
                        setTimeout(read, 500);
                    } else {
                        read();
                    }
                },
            });
        });
        await byTest('cutout-hide').click();
        await brush([0.45, 0.5], [0.55, 0.5]);
        await soon(
            '“Hide more” hides part of what was kept',
            async () => (await solidAt(0.5, 0.5)) < 15,
        );
        await page.keyboard.press('Control+z');
        // Long enough for the late one to have been drawn over it
        await page.waitForTimeout(900);
        await soon(
            'undone, it shows again',
            async () =>
                (await solidAt(0.5, 0.5)) === 255 &&
                (await solidAt(0.14, 0.15)) > 240,
            async () =>
                `middle ${await solidAt(0.5, 0.5)}, brushed ${await solidAt(0.14, 0.15)}, redo ${await byTest('photo-redo').isEnabled()}`,
        );

        // ------------------------------------------- saved, the original as it was
        const before = tinker(
            `echo App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->value('id');`,
        );
        await byTest('photo-save').click();
        await byTest('photo-editor').waitFor({ state: 'detached' });
        let made = '';
        await soon('saved, the cut-out is kept', async () => {
            made = tinker(
                `echo ${me}->driveFiles()->where('id', '>', ${before})->whereNotNull('source_id')->where('ext', '<>', 'ora')->latest('id')->value('ref_id') ?? '';`,
            );

            return made !== '';
        });
        const read = (src) =>
            page.evaluate(async (from) => {
                const image = new Image();
                image.src = from;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                const context = canvas.getContext('2d', {
                    willReadFrequently: true,
                });
                context.drawImage(image, 0, 0);
                const solid = (x, y) =>
                    context.getImageData(
                        Math.round(x * canvas.width),
                        Math.round(y * canvas.height),
                        1,
                        1,
                    ).data[3];

                return {
                    behind: solid(0.1, 0.6),
                    kept: solid(0.5, 0.5),
                    brushed: solid(0.14, 0.15),
                };
            }, src);
        const cut = await read(`/drive/files/${made}`);
        check(
            'it is seen through where hidden, and solid where kept or brushed back',
            cut.behind === 0 && cut.kept === 255 && cut.brushed > 240,
            JSON.stringify(cut),
        );
        const original = await read(`/drive/files/${ref}`);
        check(
            'the original photo is as it was',
            original.behind === 255,
            JSON.stringify(original),
        );

        // ------------------------------------------- opened again
        await open(page, `${origin}/media/${made}`);
        await byTest('photo-picture').waitFor();
        await byTest('photo-tab-layers').click();
        await soon(
            'opened again, the mask is there to put right',
            async () => (await byTest('cutout-show').count()) === 1,
        );
    },
    { canvas: false, width: 1400, height: 900 },
);
