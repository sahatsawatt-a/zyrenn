// Acting it out in the Lab's animation (#141): the camera reads a person's
// body and face and the lifelike person follows; a take becomes keys.
//
// The camera is fed a film of the Lab's own lifelike person playing its
// keyed walk, point and wave (made here once with "Video of 3D" and ffmpeg),
// so what the camera reads can be held up against the keys that made it.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { quiet, runBoard, SHOTS } from './harness.mjs';

const CAMERA = `${SHOTS}/lab-anim-person.y4m`;
const FRAMES = `${SHOTS}/lab-anim-person-frames`;
let keyed = null;

const test = (page, name) => page.locator(`[data-test="${name}"]`);

// The film the camera plays: the person's own keyed animation, drawn a
// frame at a time (a browser filming itself as it plays drops frames)
if (!existsSync(CAMERA)) {
    mkdirSync(FRAMES, { recursive: true });
    await runBoard(
        '/lab?tab=animation',
        async ({ page }) => {
            await page.waitForSelector('[data-person="ready"]', {
                timeout: 60000,
            });
            await test(page, 'lab-anim-bigger').click();

            for (let frame = 0; frame < 96; frame++) {
                await page.evaluate(async (time) => {
                    window.__labAnimation.seek(time);
                    await new Promise((done) =>
                        requestAnimationFrame(() =>
                            requestAnimationFrame(done),
                        ),
                    );
                }, frame / 24);
                await test(page, 'lab-anim-3d').screenshot({
                    path: `${FRAMES}/${String(frame).padStart(3, '0')}.png`,
                });
            }
        },
        { canvas: false, width: 1400, height: 1000 },
    );
    execFileSync('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-framerate',
        '24',
        '-i',
        `${FRAMES}/%03d.png`,
        '-vf',
        'scale=960:540',
        '-pix_fmt',
        'yuv420p',
        CAMERA,
    ]);
}

await runBoard(
    '/lab?tab=animation',
    async (board) => {
        const { page, check, soon } = board;

        // The Lab opens heavy (a person to load, models to start): its socket's
        // first handshake can be cut off and made again, which isn't what
        // this is about
        quiet(board);
        await page.waitForSelector('[data-person="ready"]', {
            timeout: 60000,
        });
        keyed = await page.evaluate(() => window.__labAnimation.tracks());

        await test(page, 'lab-anim-act').click();
        await soon(
            'the person follows who the camera sees',
            async () =>
                (await test(page, 'lab-anim-act-note').innerText()).startsWith(
                    'Following',
                ),
            () => test(page, 'lab-anim-act-note').innerText(),
            { timeout: 60000 },
        );
        await page.screenshot({ path: `${SHOTS}/lab-anim-act.png` });
        const live = await page.evaluate(() => window.__labAnimation.live());
        check(
            'its arms and legs are read, within a body’s reach',
            ['armR', 'outR', 'elbowR', 'legL', 'kneeL'].every(
                (key) => typeof live?.[key] === 'number',
            ) &&
                live.elbowR >= 0 &&
                live.elbowR <= 150 &&
                live.kneeL >= 0 &&
                live.kneeL <= 135,
            JSON.stringify(live),
        );

        // Seen as it is (the film's right arm is the person's right)
        await test(page, 'lab-anim-act-mirror').click();
        await test(page, 'lab-anim-act-record').click();
        await soon(
            'a take becomes keys on the timeline',
            async () =>
                /Taken: \d+ keys/.test(
                    (
                        await page
                            .locator('[data-sonner-toast]')
                            .allInnerTexts()
                    ).join(' '),
                ),
            '',
            { timeout: 20000 },
        );
        const taken = await page.evaluate(() => window.__labAnimation.tracks());
        const counts = Object.fromEntries(
            ['armR', 'outR', 'elbowR', 'legL', 'jaw', 'eyes'].map((key) => [
                key,
                taken[key]?.length ?? 0,
            ]),
        );
        check(
            'thinned to a few keys a track, not one a frame',
            // (the face model finds no face in a rendered person's film: the
            // body is what is checked here)
            counts.armR > 1 && counts.armR < 60,
            JSON.stringify(counts),
        );

        // Held up against the keys that made the film: the film loops, so
        // the take may begin anywhere in it -- the best lag is the one used
        const at = (keys, time) => {
            if (!keys?.length) {
                return 0;
            }

            const next = keys.findIndex((one) => one.at >= time);

            if (next <= 0) {
                return next === 0 ? keys[0].value : keys.at(-1).value;
            }

            const [a, b] = [keys[next - 1], keys[next]];

            return (
                a.value + ((b.value - a.value) * (time - a.at)) / (b.at - a.at)
            );
        };
        const joints = [
            'armR',
            'outR',
            'elbowR',
            'legL',
            'legR',
            'kneeL',
            'kneeR',
        ];
        let best = { lag: 0, error: Infinity, each: {} };

        for (let lag = 0; lag < 4; lag += 1 / 24) {
            const each = {};

            for (const key of joints) {
                let sum = 0;

                for (let t = 0; t < 4; t += 1 / 12) {
                    sum += Math.abs(
                        at(taken[key], t) - at(keyed[key], (t + lag) % 4),
                    );
                }

                each[key] = Math.round(sum / 48);
            }

            const error =
                Object.values(each).reduce((a, b) => a + b, 0) / joints.length;

            if (error < best.error) {
                best = { lag: Math.round(lag * 100) / 100, error, each };
            }
        }

        console.log('keyed vs read back, mean degrees:', JSON.stringify(best));
        check(
            'what it reads is near the keys that made the film',
            best.error < 25,
            `${best.error.toFixed(1)}° on average`,
        );
    },
    {
        canvas: false,
        width: 1400,
        height: 1000,
        args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-video-capture=${CAMERA}`,
        ],
    },
);
