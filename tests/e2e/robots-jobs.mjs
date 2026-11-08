// The robots that do a job on the examples page (/demo/robots, #154), each
// live in the physics: the arm picks a block up and sets it down on another,
// the walker walks, the balancer stays up through a push, the conveyor
// sorts a tall block off its side.
import { open, runBoard, SHOTS } from './harness.mjs';

const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

/** What the view says now: sensors, joints, the blocks (mm) and its base (mm). */
const now = async (page) => {
    const view = page.locator('[data-test="robot-view"]');
    const read = async (name, otherwise) =>
        JSON.parse((await view.getAttribute(`data-${name}`)) || otherwise);

    return {
        sensors: await read('sensors', '{}'),
        joints: await read('joints', '{}'),
        things: await read('things', '[]'),
        base: await read('base', '[0,0,0]'),
    };
};

const tab = (page, name) =>
    page
        .getByRole('tablist', { name: 'Example' })
        .getByRole('tab', { name, exact: true });

const failed = await runBoard(
    '/demo/robots',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;

        await open(page, `${base}/demo/robots`);

        await tab(page, 'Gripper').click();
        await soon(
            'the gripper arm stands by its blocks',
            async () => (await now(page)).things.length === 5,
            '',
            { timeout: 30000 },
        );
        await page.locator('[data-test="robot-play-stack"]').click();
        await soon(
            'it lifts the red block in its fingers',
            async () => ((await now(page)).things[0]?.[2] ?? 0) > 50,
            '',
            { timeout: 60000 },
        );
        await page.screenshot({ path: `${SHOTS}/robots-jobs-gripper.png` });
        await soon(
            'and sets it down on the blue one',
            async () => {
                const [red, blue] = (await now(page)).things;

                return (
                    Math.abs(red[2] - 45) < 4 &&
                    Math.hypot(red[0] - blue[0], red[1] - blue[1]) < 20 &&
                    (await now(page)).joints.grip_l > -1
                );
            },
            '',
            { timeout: 60000 },
        );

        await tab(page, 'Walker').click();
        await soon(
            'the walker stands on its eight servos',
            async () => (await now(page)).joints.fl_knee !== undefined,
            '',
            { timeout: 30000 },
        );
        const start = (await now(page)).base[0];
        await page.locator('[data-test="robot-play-walk"]').click();
        await soon(
            'and walks ahead',
            async () => (await now(page)).base[0] - start > 60,
            '',
            { timeout: 15000 },
        );
        check('upright', Math.abs((await now(page)).sensors.tilt ?? 90) < 20);
        await page.screenshot({ path: `${SHOTS}/robots-jobs-walker.png` });

        await tab(page, 'Balancer').click();
        await soon(
            'the balancer is up, its program on',
            async () => (await now(page)).sensors.tilt !== undefined,
            '',
            { timeout: 30000 },
        );
        // A fixed wait, to see that nothing happens: it doesn't fall
        await page.waitForTimeout(3000);
        check(
            'it stays up on its own two wheels',
            Math.abs((await now(page)).sensors.tilt) < 15,
        );
        // Its wheels' answer to a push is a burst, over in moments: watched
        // frame by frame in the page from before the push, the most kept
        await page.evaluate(() => {
            const view = document.querySelector('[data-test="robot-view"]');

            window.__wheel = (async () => {
                let most = 0;
                const end = performance.now() + 8000;

                while (performance.now() < end && most <= 0.2) {
                    const joints = JSON.parse(view.dataset.joints || '{}');

                    most = Math.max(most, Math.abs(joints.left ?? 0));
                    await new Promise((done) => requestAnimationFrame(done));
                }

                return most;
            })();
        });
        await page.locator('[data-test="robot-example-push"]').click();
        const wheel = await page.evaluate(() => window.__wheel);
        check('a push sets it rolling', wheel > 0.2, `wheel ${wheel}`);
        // Again a fixed wait, to see that it doesn't fall after the push
        await page.waitForTimeout(3000);
        check(
            'and it catches itself',
            Math.abs((await now(page)).sensors.tilt) < 15,
        );
        await page.screenshot({ path: `${SHOTS}/robots-jobs-balancer.png` });

        await tab(page, 'Sorter').click();
        await soon(
            'the conveyor carries a tall block under its eye',
            async () => ((await now(page)).sensors.eye ?? 30) < 4.2,
            '',
            { timeout: 30000 },
        );
        await soon(
            'and the pusher shoves it off the side',
            async () =>
                (await now(page)).things.some(
                    // The first and the last are the tall ones
                    ([, y], i) => i !== 1 && y < -40,
                ),
            '',
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/robots-jobs-sorter.png` });
        quiet(ctx);
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
