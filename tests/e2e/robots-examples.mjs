// The robots example page (/demo/robots): each example live -- the arm, the
// car driven by keys, the car following the taped line and keeping off the
// walls by itself -- and "Make it yours" keeping a copy in Designs.
import { look, open, runBoard, SHOTS, tinker } from './harness.mjs';

const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

const now = async (page) => {
    const view = page.locator('[data-test="robot-view"]');

    return {
        sensors: JSON.parse((await view.getAttribute('data-sensors')) || '{}'),
        joints: JSON.parse((await view.getAttribute('data-joints')) || '{}'),
    };
};

const tab = (page, name) =>
    page
        .getByRole('tablist', { name: 'Example' })
        .getByRole('tab', { name, exact: true });

const failedDesk = await runBoard(
    '/demo/robots',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;

        await open(page, `${base}/demo/robots`);
        await soon(
            'the arm stands ready, drawn',
            async () =>
                (await now(page)).joints.shoulder !== undefined &&
                ((await look(page, '[data-test="robot-view"]'))?.drawn ?? 0) >
                    200,
            '',
            { timeout: 20000 },
        );
        await page.locator('[data-test="robot-play-wave"]').click();
        await soon(
            'it waves',
            async () => (await now(page)).joints.shoulder > 30,
        );
        await page.screenshot({ path: `${SHOTS}/robots-examples-arm.png` });

        await tab(page, 'Line follower').click();
        await soon(
            'on the track, its program drives the car round',
            async () => (await now(page)).joints.left > 0.2,
            '',
            { timeout: 20000 },
        );
        await soon(
            'and steers by the line: one of its line sensors sees the tape',
            async () => {
                const { sensors } = await now(page);

                return sensors.line_l === 1 || sensors.line_r === 1;
            },
            '',
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/robots-examples-line.png` });

        await tab(page, 'Avoider').click();
        await soon(
            'among the obstacles, it turns away from what its sonar sees',
            async () => {
                const { joints } = await now(page);

                return joints.left < -0.2 && joints.right > 0.2;
            },
            '',
            { timeout: 20000 },
        );
        await page.screenshot({ path: `${SHOTS}/robots-examples-avoid.png` });

        // Built from the Parts library's real parts (#150)
        await tab(page, 'Real arm').click();
        await soon(
            'the SCARA arm from real parts stands ready',
            async () => (await now(page)).joints.elbow !== undefined,
            '',
            { timeout: 30000 },
        );
        await page.locator('[data-test="robot-play-draw"]').click();
        await soon(
            'and draws: its MG996R and SG90 turn',
            async () => {
                const { joints } = await now(page);

                return (
                    Math.abs(joints.shoulder) > 15 &&
                    Math.abs(joints.elbow) > 15
                );
            },
            '',
            { timeout: 8000 },
        );
        await page.screenshot({
            path: `${SHOTS}/robots-examples-real-arm.png`,
        });

        await tab(page, 'Real car').click();
        await soon(
            'the car from real parts drives itself round the track',
            async () => (await now(page)).joints.left > 0.2,
            '',
            { timeout: 30000 },
        );
        await page.screenshot({
            path: `${SHOTS}/robots-examples-real-car.png`,
        });

        await tab(page, 'Its sketch').click();
        check(
            'how a sketch drives it is told',
            (await page.getByText('// robot: <the design').count()) === 1,
        );

        await tab(page, 'Car').click();
        await page.locator('[data-test="robot-panel"]').waitFor();
        await page.locator('[data-test="robot-example-keep"]').click();
        await page.waitForURL(/\/designs\/[a-z0-9]{10}$/);
        const ref = page.url().split('/').pop();
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );
        check(
            'Make it yours keeps a copy in Designs, its joints and sensors with it',
            /^left: joint wheel y/m.test(
                JSON.parse(
                    tinker(
                        `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->whereHas('user', fn ($q) => $q->where('email', '${OWNER}'))->value('source'));`,
                    ),
                ) ?? '',
            ),
        );
        quiet(ctx);
    },
    { width: 1400, height: 900, canvas: false },
);

const failedPhone = await runBoard(
    '/demo/robots',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;

        await open(page, `${base}/demo/robots`);
        await tab(page, 'Car').click();
        await soon(
            'on a phone the car is in sight above its controls',
            async () => (await now(page)).sensors.sonar > 0,
            '',
            { timeout: 20000 },
        );
        check(
            'nothing runs off the side',
            (await page.evaluate(() => document.documentElement.scrollWidth)) <=
                390,
        );
        await page.screenshot({ path: `${SHOTS}/robots-examples-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
