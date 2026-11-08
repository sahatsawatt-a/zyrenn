// Title cards and films fitted whole, in the video editor: a card added after
// a clip, drawn on the timeline and in the preview, its words and length set;
// "Fit each film whole, on a background" with its colour; saved as new and
// made by the media service -- the made file measured: its length the clip's
// and the card's. Then the Cut tool at a phone's width. Makes its own clip
// (as media-expert.mjs does) and takes what it made away again.
import { execFileSync } from 'node:child_process';
import { clip, open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const APP = process.env.E2E_APP_CONTAINER ?? 'zyrenn-app-1';
const RUN = Date.now().toString().slice(-6);
const NAME = `cards-${RUN}.mp4`;

await runBoard(
    '/drive',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const lastFile = tinker(`echo ${me}->driveFiles()->max('id') ?? 0;`);
        afterwards(() =>
            tinker(
                `${me}->driveFiles()->where('id', '>', ${Number(lastFile)})->get()->each->delete(); echo 'ok';`,
            ),
        );

        // The clip, put in the Drive directly
        const inside = `/tmp/media-cards-${process.pid}.mp4`;
        execFileSync('docker', ['cp', clip(), `${APP}:${inside}`]);
        afterwards(() =>
            execFileSync('docker', ['exec', APP, 'rm', '-f', inside]),
        );
        const ref = tinker(
            `$u = ${me}; $f = App\\Models\\Drive\\DriveFile::store(new Illuminate\\Http\\UploadedFile('${inside}', '${NAME}', 'video/mp4', null, true), $u, null, $u); echo $f->ref_id;`,
        );
        const clipLength = Number(
            tinker(
                `echo App\\Support\\Media\\Media::probe(App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->first())['duration'];`,
            ),
        );

        await open(page, `${new URL(page.url()).origin}/media`);
        await page
            .locator('[data-test="media-video"]', { hasText: NAME })
            .first()
            .click()
            .catch(() => byTest('media-video').first().click());
        await byTest('video-editor').waitFor();
        await byTest('video-time').waitFor();

        // ------------------------------------------- a card added
        await byTest('video-tab-cut').click();
        await byTest('media-add-card').click();
        await soon(
            'a title card is added after the clip, on the timeline',
            async () => (await byTest('media-piece-card').count()) === 1,
        );
        await byTest('media-card-text').fill('Shop demo');
        await byTest('media-card-length').fill('2');
        await byTest('media-card-length').press('Tab');
        await soon('its words show on the timeline', async () =>
            (await byTest('media-piece-card').innerText()).includes(
                'Shop demo',
            ),
        );

        // ------------------------------------------- shown in the preview
        const line = page.locator('[data-test="video-timeline"] > div').first();
        const box = await line.boundingBox();
        await page.mouse.click(box.x + box.width - 4, box.y + box.height / 2);
        await soon(
            'the preview shows the card’s words on the background',
            async () =>
                (await byTest('media-preview-card').isVisible()) &&
                (await byTest('media-preview-card').innerText()).includes(
                    'Shop demo',
                ),
        );

        // ------------------------------------------- fitted whole
        await byTest('video-tab-frame').click();
        await byTest('media-fit-whole').click();
        await byTest('media-background').evaluate((input) => {
            input.value = '#1e293b';
            input.dispatchEvent(new Event('input', { bubbles: true }));
        });
        check(
            'the switch shows it is on',
            (await byTest('media-fit-whole').getAttribute('data-state')) ===
                'checked',
            `${await byTest('media-fit-whole').getAttribute('data-state')}`,
        );
        await page.screenshot({ path: `${SHOTS}/media-cards.png` });
        const fitted = await page
            .locator('[data-test="video-editor"] video')
            .first()
            .evaluate((video) => [
                getComputedStyle(video).objectFit,
                getComputedStyle(video).backgroundColor,
            ]);
        check(
            'fitted whole: the preview shows the film entire, on the colour',
            fitted[0] === 'contain' && fitted[1] === 'rgb(30, 41, 59)',
            fitted.join(' '),
        );

        // ------------------------------------------- made
        await byTest('video-save').click();
        const made = await until(
            () =>
                tinker(
                    `$f = ${me}->driveFiles()->where('id', '>', ${Number(lastFile)})->where('name', 'like', '%(edited)%')->latest('id')->first(); echo $f ? $f->ref_id : '';`,
                ) || null,
            { timeout: 120000, every: 1000 },
        );
        check('saved as new, the media service made it', !!made, `${made}`);
        const madeLength = Number(
            tinker(
                `echo App\\Support\\Media\\Media::probe(App\\Models\\Drive\\DriveFile::where('ref_id', '${made}')->first())['duration'];`,
            ),
        );
        check(
            'the made video is the clip and the card, one after another',
            Math.abs(madeLength - (clipLength + 2)) < 0.15,
            `${madeLength} s made, ${clipLength} s clip + 2 s card`,
        );
        const kept = JSON.parse(
            tinker(
                `echo json_encode(App\\Models\\Drive\\DriveFile::where('ref_id', '${made}')->first()->edit);`,
            ),
        );
        check(
            'its edit keeps the card and the fit, to open again',
            kept.pieces[1]?.card?.text === 'Shop demo' &&
                kept.frame.fit === 'contain' &&
                kept.frame.background === '#1e293b',
            JSON.stringify(kept.frame),
        );
    },
    { canvas: false },
);

// The Cut tool with a card in it, at a phone's width
await runBoard(
    '/media',
    async ({ page, check }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        await byTest('media-video').first().click();
        await byTest('video-editor').waitFor();
        await byTest('video-tab-cut').click();
        await byTest('media-add-card').click();
        await byTest('media-card').waitFor();
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check(
            'on a phone the editor stays within the screen',
            wide <= 390,
            `${wide}`,
        );
        await page.screenshot({ path: `${SHOTS}/media-cards-phone.png` });
    },
    { canvas: false, width: 390, height: 844 },
);
