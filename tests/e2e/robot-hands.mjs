// The arm driven by your hand (#164), with Chrome's fake camera: the hand
// panel starts the camera and loads the hand model in the browser, says to
// show a hand while none is in the picture, records what the arm does as a
// move kept in the text, and stops. Following a real hand -- the tip after
// the palm, a pinch closing the fingers -- is tested in handDrive.test.ts.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { open, runBoard, SHOTS, tinker } from './harness.mjs';
import { SAMPLES } from '../../resources/js/features/robots/samples.ts';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
// A still grey picture, played by the fake camera
const CAMERA = `${SHOTS}/robot-hands-grey.y4m`;

if (!existsSync(CAMERA)) {
    execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=gray:s=320x240:d=1:r=10',
        '-pix_fmt',
        'yuv420p',
        CAMERA,
    ]);
}

const makeDesign = (afterwards, title, source) => {
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${title}', 'source' => ${JSON.stringify(source)}]); echo $u->designs()->where('title', '${title}')->value('ref_id');`,
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
        ),
    );

    return ref;
};

const sourceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
        ),
    );

const failed = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(
            afterwards,
            `Hand arm ${RUN}`,
            SAMPLES.find((each) => each.key === 'gripper').source,
        );

        await open(page, `${base}/designs/${ref}`);
        await byTest('design-robot-toggle').first().click();
        await byTest('robot-panel').waitFor();
        await page.getByRole('button', { name: /Drive by hand/ }).click();
        await byTest('robot-hands').waitFor();
        check(
            'it says a pinch closes the gripper’s fingers',
            ((await byTest('robot-hands').textContent()) ?? '').includes(
                'A pinch closes grip_l and grip_r',
            ),
        );

        await byTest('robot-hands-start').click();
        await soon(
            'the camera starts and the hand model loads here: it asks for a hand',
            async () =>
                (
                    (await byTest('robot-hands-state').textContent()) ?? ''
                ).trim() === 'Show your hand',
            '',
            { timeout: 45000 },
        );
        await page.screenshot({ path: `${SHOTS}/robot-hands.png` });

        await byTest('robot-hands-record').click();
        await soon('recording, it counts the seconds', async () =>
            /Keep it\s*(0\.[3-9]|[1-9])/.test(
                (await byTest('robot-hands-keep').textContent()) ?? '',
            ),
        );
        await byTest('robot-hands-keep').click();
        await soon(
            'kept, what it did is a move in its text',
            async () => /\nhand_move: move shoulder 0s /.test(sourceOf(ref)),
            '',
            { timeout: 10000 },
        );

        await byTest('robot-hands-stop').click();
        await byTest('robot-hands-start').waitFor();
        check('stopped, the camera is let go', true);

        // The Lab's Hands tab loads the same model, made ready in one place
        await open(page, `${base}/lab`);
        await byTest('lab-tab-hands').click();
        await byTest('hands-start').click();
        await soon(
            'the Lab’s Hands tab loads the same hand model and follows the picture',
            async () =>
                /^[1-9]\d* fps · (GPU|CPU)/.test(
                    ((await byTest('hands-fps').textContent()) ?? '').trim(),
                ),
            '',
            { timeout: 45000 },
        );
        await byTest('hands-stop').click();
        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) => !/WebSocket is closed/.test(problem),
            ),
        );
    },
    {
        width: 1400,
        height: 900,
        canvas: false,
        args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-video-capture=${CAMERA}`,
        ],
    },
);

process.exitCode = failed ? 1 : 0;
