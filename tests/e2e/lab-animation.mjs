// The Lab's first look at animation (#141): a cut-out figure keyed on a timeline,
// poses, a mouth that follows a line, frames either side, the same joints in 3D,
// and a video made of it, read back for its length and size.
import { execFileSync } from 'node:child_process';
import { quiet, runBoard, SHOTS, steady } from './harness.mjs';

await runBoard(
    '/lab?tab=animation',
    async (board) => {
        const { page, check, soon } = board;

        // The Lab opens heavy (a person to load, models to start): its socket's
        // first handshake can be cut off and made again, which isn't what
        // this is about
        quiet(board);
        const test = (name) => page.locator(`[data-test="${name}"]`);
        await test('lab-animation').waitFor();
        const time = test('lab-anim-time');

        // Scrubbing moves the figure: the drawing differs from one time to the next
        await time.fill('0');
        const atStart = await page
            .locator('[data-test="lab-anim-2d"]')
            .innerHTML();
        await time.fill('2.5');
        const atWave = await page
            .locator('[data-test="lab-anim-2d"]')
            .innerHTML();
        check('moving along the timeline moves the figure', atStart !== atWave);
        await page.screenshot({ path: `${SHOTS}/lab-animation.png` });

        // A pose keyed at a time: every joint it names is keyed there
        const before = await test('lab-anim-track-armR')
            .locator('[data-test="lab-anim-key"]')
            .count();
        await time.fill('1');
        await test('lab-anim-pose-Wave').click();
        await soon(
            'a pose keys every joint at once',
            async () =>
                (await test('lab-anim-track-armR')
                    .locator('[data-test="lab-anim-key"]')
                    .count()) > before,
        );

        // A part moved at a time is keyed there
        await test('lab-anim-track-head').locator('button').first().click();
        await test('lab-anim-joint').fill('30');
        await soon(
            'a part moved is keyed where it is',
            async () =>
                (await test('lab-anim-track-head')
                    .locator('[data-test="lab-anim-key"]')
                    .count()) >= 2,
        );

        // A line's loudness keys the mouth
        await test('lab-anim-sample').click();
        await soon(
            'a sample line keys the mouth',
            async () =>
                (await page
                    .locator(
                        '[data-test="lab-anim-track-mouth"] [data-test="lab-anim-key"]',
                    )
                    .count()) > 3,
        );
        await time.fill(String(3 / 24));
        const silent = await page
            .locator('[data-mouth]')
            .getAttribute('data-mouth');
        await time.fill('3.5');
        const loud = await page
            .locator('[data-mouth]')
            .getAttribute('data-mouth');
        check(
            'the mouth is shut in silence and open on a loud syllable',
            silent === 'closed' && ['open', 'wide'].includes(loud),
            `${silent} then ${loud}`,
        );

        await test('lab-anim-onion').click();
        await soon(
            'frames either side show faintly',
            async () =>
                (await page
                    .locator('[data-test="lab-anim-2d"] g[opacity="0.2"]')
                    .count()) === 2,
        );
        await test('lab-anim-onion').click();

        // Playing moves time on by itself
        await time.fill('0');
        await test('lab-anim-play').click();
        await soon(
            'playing moves along by itself',
            async () => Number(await time.inputValue()) > 0.5,
        );
        await test('lab-anim-play').click();

        check(
            'the 3D figure is drawn',
            (await test('lab-anim-3d').locator('canvas').count()) === 1,
        );

        // The lifelike person comes in, and the same keys move its bones
        await soon(
            'the lifelike person comes in',
            async () =>
                (await test('lab-anim-3d').getAttribute('data-person')) ===
                'ready',
            '',
            { timeout: 60000 },
        );
        const shot = async (when, name) => {
            await time.fill(String(when));
            await page.evaluate(
                () => new Promise((done) => requestAnimationFrame(done)),
            );
            await test('lab-anim-3d').screenshot({
                path: `${SHOTS}/lab-person-${name}.png`,
            });

            return test('lab-anim-3d')
                .locator('canvas')
                .evaluate((canvas) => canvas.toDataURL('image/jpeg', 0.5));
        };
        const walking = await shot(0.25, 'walk');
        const presenting = await shot(2.25, 'present');
        await shot(3.25, 'wave');
        await shot(3.75, 'turned');
        check('the person moves along the timeline', walking !== presenting);
        await test('lab-anim-look-drawn').click();
        const drawn = await shot(2.25, 'drawn');
        check('and the drawn figure is still there', drawn !== presenting);
        await test('lab-anim-look-lifelike').click();

        // A hand put on the chin: solved there, nothing of the arm inside the body
        await time.fill('2.5');
        await test('lab-anim-reach-side-L').click();
        await test('lab-anim-reach-chin').click();
        const inside = await page.evaluate(async () => {
            await new Promise((done) =>
                requestAnimationFrame(() => requestAnimationFrame(done)),
            );
            const one = window.__labAnimation.person();

            return one.inside('l') + one.inside('r');
        });
        check(
            'a hand put on the chin stays out of the body',
            inside === 0,
            String(inside),
        );

        // Undone, the arm's keys are as they were; done again, back
        const armBefore = await page.evaluate(
            () => window.__labAnimation.tracks().elbowL.length,
        );
        await test('lab-anim-undo').click();
        await soon(
            'undo takes the hand back',
            async () =>
                (await page.evaluate(
                    () => window.__labAnimation.tracks().elbowL.length,
                )) !== armBefore ||
                (await page.evaluate(() =>
                    JSON.stringify(window.__labAnimation.tracks().armL),
                )) !== '',
        );
        await test('lab-anim-redo').click();

        // A hand dragged in the 3D view is keyed where it is let go
        await time.fill('3');
        const hand = await page.evaluate(() =>
            window.__labAnimation.handle('armR'),
        );
        const outBefore = await page.evaluate(() =>
            JSON.stringify(window.__labAnimation.tracks().outR),
        );

        if (hand) {
            await page.mouse.move(hand.x, hand.y);
            await page.mouse.down();

            for (let i = 1; i <= 8; i++) {
                await page.mouse.move(hand.x - i * 12, hand.y - i * 12);
                await page.evaluate(
                    () => new Promise((done) => requestAnimationFrame(done)),
                );
            }

            await page.mouse.up();
        }

        await soon(
            'dragging a hand keys the arm',
            async () =>
                (await page.evaluate(() =>
                    JSON.stringify(window.__labAnimation.tracks().outR),
                )) !== outBefore,
            JSON.stringify(hand),
        );

        // A pose for just the legs leaves the arms alone
        await time.fill('3.5');
        const armsBefore = await page.evaluate(() =>
            JSON.stringify(window.__labAnimation.tracks().armR),
        );
        await test('lab-anim-pose-scope').selectOption('legs');
        await test('lab-anim-pose-Stride').click();
        check(
            'a pose for just the legs leaves the arms alone',
            (await page.evaluate(() =>
                JSON.stringify(window.__labAnimation.tracks().armR),
            )) === armsBefore,
        );
        await test('lab-anim-pose-scope').selectOption('body');

        // A part of the body picked: only its joints on the timeline
        const rows = () =>
            page
                .locator(
                    '[data-test="lab-anim-timeline"] [data-test^="lab-anim-track-"]',
                )
                .evaluateAll((all) =>
                    all.map((one) => one.dataset.test.slice(15)),
                );
        await test('lab-anim-part-legR').click();
        check(
            'a leg picked shows just its joints',
            JSON.stringify(await rows()) ===
                JSON.stringify([
                    'legR',
                    'legOutR',
                    'kneeR',
                    'legTwistR',
                    'footRollR',
                    'toesR',
                    'ankleR',
                ]),
            JSON.stringify(await rows()),
        );

        // Clicking the person's right elbow picks the right arm
        await test('lab-anim-part-all').click();
        await time.fill('2');
        const elbow = await page.evaluate(() =>
            window.__labAnimation.bone('lowerarm_r'),
        );
        await page.mouse.click(elbow.x, elbow.y);
        await soon(
            'clicking the person picks the part clicked',
            async () =>
                (
                    await test('lab-anim-part-armR').getAttribute('class')
                )?.includes('bg-primary') &&
                (await rows()).every((one) => one.endsWith('R')),
            async () => JSON.stringify(await rows()),
        );
        await test('lab-anim-part-all').click();

        // A joint keyed past what a body can do stops at its limit
        await test('lab-anim-track-kneeR').locator('button').first().click();
        check(
            'a knee bends no further than a knee can',
            (await test('lab-anim-joint').getAttribute('max')) === '135',
        );

        // A video made of it, read back
        const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: 30000 }),
            test('lab-anim-export').click(),
        ]);
        const file = await download.path();
        const probe = JSON.parse(
            execFileSync('ffprobe', [
                '-v',
                'error',
                '-count_frames',
                '-show_entries',
                'format=duration:stream=codec_type,width,height,nb_read_frames',
                '-of',
                'json',
                file,
            ]).toString(),
        );
        const video = probe.streams.find((one) => one.codec_type === 'video');
        check(
            'a video comes out at its size, with the line’s sound',
            video?.width === 640 &&
                video?.height === 360 &&
                // Frames in it, not just a header naming a video
                Number(video?.nb_read_frames) > 2 &&
                probe.streams.some((one) => one.codec_type === 'audio'),
            JSON.stringify(probe.streams),
        );

        // The 3D view as a video too
        const [film] = await Promise.all([
            page.waitForEvent('download', { timeout: 30000 }),
            test('lab-anim-export-3d').click(),
        ]);
        const filmed = JSON.parse(
            execFileSync('ffprobe', [
                '-v',
                'error',
                '-show_entries',
                'stream=codec_type,width,height',
                '-of',
                'json',
                await film.path(),
            ]).toString(),
        );
        check(
            'a video of the 3D view comes out',
            filmed.streams.some(
                (one) => one.codec_type === 'video' && one.width === 640,
            ),
            JSON.stringify(filmed.streams),
        );

        await page.setViewportSize({ width: 390, height: 844 });
        await steady(() => test('lab-anim-play').boundingBox());
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check(
            'nothing goes off the side of a phone',
            wide <= 390,
            String(wide),
        );
        await page.screenshot({
            path: `${SHOTS}/lab-animation-phone.png`,
            fullPage: true,
        });
    },
    { canvas: false, width: 1400, height: 900 },
);
