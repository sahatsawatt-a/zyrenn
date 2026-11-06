// The video editor's expert controls on the screen: folded until opened, not
// counting as a change just by being opened, the colour reaching the preview,
// a transition marked and counted in the length, and all of it at a phone's
// width. Rendering is measured from the files apart, on the media service.
//
//     node tests/e2e/media-expert.mjs
//
// It makes its own six-second clip; E2E_CLIP, a short MP4's path inside the
// app container, is used instead when set.
import { execFileSync } from 'node:child_process';
import {
    clip,
    open,
    runBoard,
    SHOTS,
    steady,
    tinker,
    until,
} from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const APP = process.env.E2E_APP_CONTAINER ?? 'zyrenn-app-1';

/**
 * The clip's path inside the app container: E2E_CLIP if given, else the
 * harness's own clip copied in under a name of this run's, taken out again
 * when the run is done.
 */
const clipInApp = (afterwards) => {
    if (process.env.E2E_CLIP) {
        return process.env.E2E_CLIP;
    }

    const inside = `/tmp/media-expert-${process.pid}.mp4`;
    execFileSync('docker', ['cp', clip(), `${APP}:${inside}`]);
    afterwards(() => execFileSync('docker', ['exec', APP, 'rm', '-f', inside]));

    return inside;
};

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

        // The clip is put in the Drive directly: uploading isn't what this checks
        const CLIP = clipInApp(afterwards);
        tinker(
            `$u = ${me}; $f = App\\Models\\Drive\\DriveFile::store(new Illuminate\\Http\\UploadedFile('${CLIP}', 'expert-clip.mp4', 'video/mp4', null, true), $u, null, $u); echo $f->ref_id;`,
        );

        await open(page, `${new URL(page.url()).origin}/media`);
        await byTest('media-video').first().click();
        await byTest('video-editor').waitFor();
        await byTest('video-time').waitFor();
        await page.evaluate(() => {
            Object.keys(localStorage)
                .filter((key) => key.startsWith('media-editor.expert.'))
                .forEach((key) => localStorage.removeItem(key));
        });
        const fold = (name) =>
            byTest(`video-expert-${name}`)
                .locator('[data-fold-toggle]')
                .first();
        const isOpen = async (name) =>
            (await fold(name).getAttribute('aria-expanded')) === 'true';
        const setRange = async (id, value) => {
            const input = byTest(id).locator('input[type="range"]');
            const target = (await input.count()) ? input.first() : byTest(id);
            await target.evaluate((element, to) => {
                element.value = String(to);
                element.dispatchEvent(new Event('input', { bubbles: true }));
                element.dispatchEvent(new Event('change', { bubbles: true }));
            }, value);
        };
        const saveButton = () =>
            page
                .getByRole('button', { name: /^(save|save as new|make)/i })
                .first();
        const saveDisabled = async () =>
            (await saveButton().count()) ? saveButton().isDisabled() : null;
        const before = await saveDisabled();

        await page.screenshot({ path: `${SHOTS}/media-expert-closed.png` });
        check(
            'the expert folds start closed',
            !(await isOpen('piece')) && !(await isOpen('export')),
        );

        await fold('export').click();
        await byTest('video-export').waitFor();
        await steady(() => byTest('video-export').boundingBox());
        await page.screenshot({ path: `${SHOTS}/media-expert-export.png` });
        await fold('piece').click();
        await byTest('video-grade')
            .or(byTest('video-transition'))
            .first()
            .waitFor();
        check(
            'opening the folds changes nothing to save',
            (await saveDisabled()) === before,
            `${before} → ${await saveDisabled()}`,
        );

        // ---- colour reaches the preview
        const preview = page
            .locator('[data-test="video-editor"] video')
            .first();
        await preview.evaluate(
            (video) =>
                new Promise((done) => {
                    video.pause();
                    video.currentTime = 2;
                    video.onseeked = () => done();
                    setTimeout(done, 1500);
                }),
        );
        const plain = await preview.screenshot({ type: 'png' });
        const filterBefore = await preview.evaluate(
            (video) => getComputedStyle(video).filter,
        );
        await setRange('video-grade-exposure', 1);
        await soon(
            'a grade puts a colour filter on the preview',
            async () =>
                (await preview.evaluate(
                    (video) => getComputedStyle(video).filter,
                )) !== filterBefore,
        );
        const graded = await until(async () => {
            const now = await preview.screenshot({ type: 'png' });

            return now.equals(plain) ? null : now;
        });
        check('the preview looks different with the grade on', !!graded);
        await page.screenshot({ path: `${SHOTS}/media-expert-grade.png` });
        const seen = await preview.boundingBox();
        const saving = await saveButton().boundingBox();
        check(
            'with the long fold open, the preview and Save stay on the screen',
            seen.y >= 0 &&
                saving.y + saving.height <= page.viewportSize().height,
            JSON.stringify({ preview: seen.y, save: saving.y + saving.height }),
        );

        const reset = byTest('video-grade-reset');
        await reset.click();
        await soon(
            'Reset colour takes the filter off again',
            async () =>
                (await preview.evaluate(
                    (video) => getComputedStyle(video).filter,
                )) === filterBefore,
        );
        await setRange('video-grade-exposure', 1);

        // ---- a split, and a transition counted in the length
        const clock = async () =>
            (await byTest('video-time').innerText()).trim();
        await byTest('video-piece').first().scrollIntoViewIfNeeded();
        const line = await byTest('video-piece').first().boundingBox();
        await page.mouse.click(
            line.x + line.width / 2,
            line.y + line.height / 2,
        );
        await byTest('video-split').click();
        await soon(
            'a split in the middle makes two pieces',
            async () => (await byTest('video-piece').count()) === 2,
        );
        await byTest('video-piece').first().click();
        await byTest('video-transition-kind').waitFor();
        const lengthBefore = await steady(clock);
        await byTest('video-transition-kind').click();
        await page.getByRole('option', { name: /fade/i }).first().click();
        await setRange('video-transition-length', 1);
        const lengthAfter = await steady(clock);
        check(
            'the transition is marked on the line, with the hint about the preview',
            (await byTest('video-transition-mark').count()) === 1 &&
                (await byTest('video-transition-hint').count()) === 1,
        );
        await page.screenshot({ path: `${SHOTS}/media-expert-transition.png` });
        check(
            'a transition takes its overlap off the length shown',
            lengthAfter !== lengthBefore,
            `${lengthBefore} → ${lengthAfter}`,
        );

        // ---- sound
        await byTest('video-tab-sound').click();
        if (!(await isOpen('sound'))) {
            await fold('sound').click();
        }
        await byTest('video-sound-expert').waitFor();
        await steady(() => byTest('video-sound-expert').boundingBox());
        await page.screenshot({ path: `${SHOTS}/media-expert-sound.png` });

        // ---- a phone's width
        await page.setViewportSize({ width: 390, height: 780 });
        await steady(() => byTest('video-editor').boundingBox());
        await page.screenshot({
            path: `${SHOTS}/media-expert-phone-sound.png`,
        });
        await byTest('video-tab-cut').click();
        await byTest('video-cut').waitFor();
        await page.screenshot({ path: `${SHOTS}/media-expert-phone-cut.png` });
        const fits = await page.evaluate(() => {
            const editor = document.querySelector('[data-test="video-editor"]');
            const wide = [
                ...editor.querySelectorAll('input,button,select'),
            ].filter((each) => {
                const rect = each.getBoundingClientRect();

                return rect.width > 0 && rect.right > innerWidth + 1;
            });

            return {
                sticking: wide
                    .slice(0, 5)
                    .map(
                        (each) =>
                            each.getAttribute('data-test') ??
                            each.textContent?.trim().slice(0, 20),
                    ),
            };
        });
        check(
            'at 390 wide no control runs off the side',
            fits.sticking.length === 0,
            JSON.stringify(fits),
        );
    },
    { width: 1280, height: 800, canvas: false },
);
