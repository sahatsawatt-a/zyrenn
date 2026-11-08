// A robot's program as blocks (#153), on the design page's Robot view: a
// block dragged under "when it starts" drives the car from real parts, the
// block running is lit, and Stop stills it; the line follower to start from
// steers it round the taped track; the program is kept with the design; and
// as an Arduino sketch it compiles for an Uno. Then on a phone, in the dark.
import { open, quiet, reopen, runBoard, SHOTS, tinker } from './harness.mjs';
import { SAMPLES } from '../../resources/js/features/robots/samples.ts';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

/** A design of the test account's, with this text; its ref_id. */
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

/** The program kept with the design, as the app has it. */
const kept = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('program'));`,
        ) || 'null',
    );

const robotNow = async (page) => {
    const view = page.locator('[data-test="robot-view"]');

    return {
        sensors: JSON.parse((await view.getAttribute('data-sensors')) || '{}'),
        joints: JSON.parse((await view.getAttribute('data-joints')) || '{}'),
    };
};

/** Opens the design's Robot view and its Program, the blocks drawn. */
const openProgram = async (page, base, ref) => {
    await open(page, `${base}/designs/${ref}`);
    await page.locator('[data-test="design-robot-toggle"]').first().click();
    await page.locator('[data-test="robot-panel"]').waitFor();
    await page.getByRole('button', { name: /^Program/ }).click();
    await page
        .locator('[data-test="robot-program-blocks"] .blocklySvg')
        .waitFor({ timeout: 20000 });
};

const pickWorld = async (page, key) => {
    await page.locator('[data-test="robot-world"]').click();
    await page.locator(`[data-pick="${key}"]`).click();
};

const real = SAMPLES.find((each) => each.key === 'real_car').source;

const failedDesk = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const car = makeDesign(afterwards, `Program car ${RUN}`, real);

        await openProgram(page, base, car);
        quiet(ctx);
        await soon(
            'the car stands ready in its box',
            async () => (await robotNow(page)).sensors.sonar > 50,
            '',
            { timeout: 30000 },
        );
        check(
            'a new program starts with "when it starts"',
            (
                await byTest('robot-program-blocks')
                    .locator('.blocklySvg .blocklyBlockCanvas')
                    .textContent()
            )
                .replace(/\s+/g, ' ')
                .includes('when it starts'),
        );

        // ---------------------------------- one block, dragged under the start
        await page
            .locator('.blocklyToolboxCategory', { hasText: 'Robot' })
            .click();
        const drive = page
            .locator('.blocklyToolboxFlyout .blocklyDraggable', {
                hasText: 'drive ahead',
            })
            .first();
        await drive.waitFor();
        const from = await drive.boundingBox();
        const start = await page
            .locator('.blocklySvg .blocklyBlockCanvas .blocklyDraggable', {
                hasText: 'when it starts',
            })
            .first()
            .boundingBox();
        await page.mouse.move(from.x + 8, from.y + 8);
        await page.mouse.down();
        await page.mouse.move(from.x + 40, from.y + 30, { steps: 5 });
        await page.mouse.move(start.x + 8, start.y + start.height + 6, {
            steps: 10,
        });
        await page.mouse.up();

        await soon(
            'the block is kept with the design, under its start',
            () =>
                kept(car)?.blocks?.blocks?.blocks?.[0]?.next?.block?.type ===
                'robot_drive',
            '',
            { timeout: 10000 },
        );

        await byTest('robot-program-run').click();
        await soon(
            'Run: the car drives ahead on its block',
            async () => (await robotNow(page)).joints.left > 0.3,
        );
        await soon(
            'with nothing after it, the program ends',
            async () => (await byTest('robot-program-run').count()) === 1,
        );

        // ---------------------------------- the line follower, round the track
        await pickWorld(page, 'track');
        await byTest('robot-program-example-line').click();
        await byTest('robot-program-replace').click();
        await soon(
            'the line follower’s blocks take their place, and are kept',
            () =>
                kept(car)?.blocks?.blocks?.blocks?.[0]?.next?.block?.type ===
                'robot_forever',
            '',
            { timeout: 10000 },
        );
        await byTest('robot-program-run').click();
        await soon(
            'it drives the car round the track',
            async () => (await robotNow(page)).joints.left > 0.2,
            '',
            { timeout: 10000 },
        );
        await soon(
            // The blocks turn only when a line sensor sees the tape
            'and steers by the line: a sensor sees the tape, so one wheel slows',
            async () => {
                const { joints } = await robotNow(page);

                return Math.abs(joints.left - joints.right) > 0.2;
            },
            '',
            { timeout: 15000 },
        );
        await soon('the block running is lit', () =>
            page.evaluate(() => {
                const lit = document.querySelector(
                    '[data-test="robot-program-blocks"]',
                )?.dataset.running;

                return Boolean(
                    lit &&
                    document.querySelector(
                        `.blocklySvg [data-id="${lit}"] .blocklyPath`,
                    ),
                );
            }),
        );
        await page.screenshot({ path: `${SHOTS}/robot-program-line.png` });
        await byTest('robot-program-stop').click();
        await soon('Stop stills its wheels', async () => {
            const { joints } = await robotNow(page);

            return joints.left === 0 && joints.right === 0;
        });

        // ---------------------------------- as an Arduino sketch
        await page.getByRole('button', { name: /^As Arduino/ }).click();
        const sketch = await byTest('robot-program-sketch').innerText();
        check(
            'the sketch drives its wheels on a motor driver and follows the line in loop()',
            sketch.includes('const int LEFT_EN = 5;') &&
                sketch.includes('void loop() {') &&
                sketch.includes('drive(0.3, 0.25);'),
        );
        await byTest('robot-program-compile').click();
        await soon(
            'and it compiles for an Uno',
            async () => (await byTest('robot-program-compiled').count()) === 1,
            { timeout: 60000 },
        );

        // ---------------------------------- kept: there again after a reload
        await reopen(page);
        await page.locator('[data-test="design-robot-toggle"]').first().click();
        await page.getByRole('button', { name: /^Program/ }).waitFor();
        check(
            'opened again, the program is there, counted on its fold',
            /26 blocks/.test(
                await page
                    .getByRole('button', { name: /^Program/ })
                    .innerText(),
            ),
        );
        quiet(ctx);
    },
    { width: 1400, height: 900, canvas: false },
);

const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const car = makeDesign(afterwards, `Program phone ${RUN}`, real);

        await openProgram(page, base, car);
        quiet(ctx);
        await page.evaluate(() =>
            document.documentElement.classList.add('dark'),
        );
        await soon('in the dark, the blocks’ ground is dark too', () =>
            page.evaluate(
                () =>
                    getComputedStyle(
                        document.querySelector(
                            '[data-test="robot-program-blocks"] .blocklySvg',
                        ),
                    ).backgroundColor === 'rgb(24, 24, 27)',
            ),
        );
        await page
            .locator('[data-test="robot-program-blocks"]')
            .scrollIntoViewIfNeeded();
        check(
            'on a phone nothing runs off the side',
            (await page.evaluate(() => document.documentElement.scrollWidth)) <=
                390,
        );
        await page.screenshot({ path: `${SHOTS}/robot-program-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
