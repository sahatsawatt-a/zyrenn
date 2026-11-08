// Designs tried as robots (#144, #145): the sample car in the walled box,
// in physics -- its sonar reads the wall, W drives it at the wall and the
// reading falls; the sample arm plays its move; a plain design is given a
// joint from "Make it move", written into its text. Then on a phone.
import { look, open, runBoard, SHOTS, tinker } from './harness.mjs';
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

const sourceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
        ),
    );

const sample = (key) => SAMPLES.find((each) => each.key === key).source;

/** What the robot view says it reads and where its joints are. */
const robotNow = async (page) => {
    const view = page.locator('[data-test="robot-view"]');

    return {
        sensors: JSON.parse((await view.getAttribute('data-sensors')) || '{}'),
        joints: JSON.parse((await view.getAttribute('data-joints')) || '{}'),
    };
};

const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

const failedDesk = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;

        // ------------------------------------------------ The car, in the box
        const car = makeDesign(afterwards, `Robot car ${RUN}`, sample('car'));
        await open(page, `${base}/designs/${car}`);
        await byTest('design-robot-toggle').first().click();
        await byTest('robot-panel').waitFor();
        await soon(
            'the car stands in the walled box, its sonar reading the wall about 93 cm ahead',
            async () => {
                const { sensors } = await robotNow(page);

                return sensors.sonar > 85 && sensors.sonar < 95;
            },
            '',
            { timeout: 20000 },
        );
        check(
            'it is drawn',
            ((await look(page, '[data-test="robot-view"]'))?.drawn ?? 0) > 200,
        );
        check(
            'the line sensors say they are off the line, in the box',
            (await byTest('robot-sensor-line_l').innerText()).includes('off'),
        );
        await page.screenshot({ path: `${SHOTS}/robots-car.png` });

        // W held drives it at the wall
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.down('w');
        await soon(
            'W drives it at the wall: the sonar reads less and less',
            async () => (await robotNow(page)).sensors.sonar < 50,
            '',
            { timeout: 8000 },
        );
        await page.keyboard.up('w');
        await soon(
            'let go, it stops: the wheels come to rest',
            async () =>
                Math.abs((await robotNow(page)).joints.left ?? 1) < 0.05,
        );
        await page.screenshot({ path: `${SHOTS}/robots-car-driven.png` });

        await byTest('robot-reset').click();
        await soon(
            'Start again puts it back in the middle',
            async () => (await robotNow(page)).sensors.sonar > 85,
        );

        // ------------------------------------------------ The arm plays its move
        const arm = makeDesign(afterwards, `Robot arm ${RUN}`, sample('arm'));
        await open(page, `${base}/designs/${arm}`);
        await byTest('design-robot-toggle').first().click();
        await byTest('robot-play-wave').waitFor();
        await soon(
            'the arm is built, standing at rest',
            async () => (await robotNow(page)).joints.shoulder !== undefined,
            '',
            { timeout: 20000 },
        );
        await byTest('robot-play-wave').click();
        await soon(
            'playing "wave", its shoulder turns out to 60°',
            async () => (await robotNow(page)).joints.shoulder > 40,
            '',
            { timeout: 5000 },
        );
        await page.screenshot({ path: `${SHOTS}/robots-arm-wave.png` });

        // ------------------------------------------- A joint, without typing
        const plain = makeDesign(
            afterwards,
            `Plain ${RUN}`,
            'foot: box 40, 40, 10\nflap: box 40, 4, 30 at 0, 0, 10',
        );
        await open(page, `${base}/designs/${plain}`);
        await byTest('design-robot-toggle').first().click();
        await page.getByRole('button', { name: 'Make it move' }).click();
        await byTest('robot-add-joint').click();
        await page.getByRole('checkbox', { name: 'flap' }).click();
        await byTest('robot-add-make').click();
        await soon(
            'Make it move writes a hinge carrying the flap into its text',
            async () =>
                /^hinge: joint hinge y at 0, 0, 10 from -90 to 90 parts flap$/m.test(
                    sourceOf(plain),
                ),
            '',
            { timeout: 10000 },
        );
        await soon(
            'and the joint has its slider',
            async () => (await byTest('robot-joint-hinge').count()) === 1,
        );

        quiet(ctx);
    },
    { width: 1280, height: 900, canvas: false },
);

const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const car = makeDesign(afterwards, `Phone car ${RUN}`, sample('car'));

        await open(page, `${base}/designs/${car}`);
        await byTest('design-robot-toggle').first().click();
        await soon(
            'on a phone the car is in sight, above its controls',
            async () => (await robotNow(page)).sensors.sonar > 85,
            '',
            { timeout: 20000 },
        );
        const ahead = byTest('robot-drive-ahead');
        const box = await ahead.boundingBox();
        check(
            'the pad’s buttons are big enough for a thumb',
            box && box.width >= 40 && box.height >= 40,
        );
        await page.screenshot({ path: `${SHOTS}/robots-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
