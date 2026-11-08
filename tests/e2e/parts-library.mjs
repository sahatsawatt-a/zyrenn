// The Parts library in a design (#150): real parts by group, found by a
// word; a bolt placed at the size picked; an SG90 placed as its kit -- body,
// horn and a joint -- that turns in the Robot view. Then on a phone.
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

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
        const ref = makeDesign(
            afterwards,
            `Parts ${RUN}`,
            'plate: box 60, 40, 3',
        );

        await open(page, `${base}/designs/${ref}`);
        await byTest('palette-parts').click();
        await byTest('parts-library').waitFor();
        check(
            'the library lists real parts by group',
            (await byTest('parts-library-sg90').count()) === 1 &&
                (await byTest('parts-library-socket_screw').count()) === 1 &&
                (await byTest('parts-library-bearing_608').count()) === 1,
        );
        await byTest('parts-library-search').fill('nut');
        await soon(
            'a word finds them: "nut" shows the nuts, not the servos',
            async () =>
                (await byTest('parts-library-hex_nut').count()) === 1 &&
                (await byTest('parts-library-sg90').count()) === 0,
        );
        await page.screenshot({ path: `${SHOTS}/parts-library.png` });

        await byTest('parts-library-search').fill('socket');
        await page
            .getByRole('button', { name: 'Add Socket head cap screw, M4 × 12' })
            .click();
        await soon(
            'a bolt comes in at the size picked',
            async () =>
                /^socket_screw: component system:socket_screw with d = 4, length = 12 at /m.test(
                    sourceOf(ref),
                ),
            '',
            { timeout: 10000 },
        );

        await byTest('palette-parts').click();
        await byTest('parts-library-search').fill('sg90');
        await page
            .getByRole('button', { name: /^Add .*SG90/ })
            .first()
            .click();
        await soon(
            'an SG90 comes in as its kit: body, horn and a joint carrying the horn',
            async () => {
                const text = sourceOf(ref);

                return (
                    /^sg90: component system:sg90 at /m.test(text) &&
                    /^sg90_horn: component system:sg90_horn at /m.test(text) &&
                    /^sg90_joint: joint hinge z at .* parts sg90_horn torque 1\.8 speed 600$/m.test(
                        text,
                    )
                );
            },
            '',
            { timeout: 10000 },
        );
        await soon(
            'and it builds: no problems said',
            async () => (await byTest('design-problems').count()) === 0,
        );
        await page.screenshot({ path: `${SHOTS}/parts-placed.png` });

        await byTest('design-robot-toggle').first().click();
        await byTest('robot-joint-sg90_joint').waitFor({ timeout: 20000 });
        const view = page.locator('[data-test="robot-view"]');
        const joints = async () =>
            JSON.parse((await view.getAttribute('data-joints')) || '{}');
        await soon(
            'the servo stands at rest',
            async () => (await joints()).sg90_joint !== undefined,
            {
                timeout: 20000,
            },
        );
        const slider = page.getByRole('slider', { name: 'sg90_joint: angle' });
        await slider.focus();
        for (let i = 0; i < 45; i++) {
            await page.keyboard.press('ArrowRight');
        }
        await soon(
            'its slider turns the horn in the Robot view',
            async () => (await joints()).sg90_joint > 30,
            '',
            { timeout: 8000 },
        );
        await page.screenshot({ path: `${SHOTS}/parts-robot.png` });
        quiet(ctx);
    },
    { width: 1400, height: 900, canvas: false },
);

const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(
            afterwards,
            `Parts phone ${RUN}`,
            'plate: box 60, 40, 3',
        );

        await open(page, `${base}/designs/${ref}`);
        await byTest('palette-parts').click();
        await byTest('parts-library').waitFor();
        const box = await byTest('parts-library').boundingBox();
        check(
            'on a phone the library fits the screen',
            box && box.width <= 390 && box.height <= 844,
        );
        await page.screenshot({ path: `${SHOTS}/parts-library-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
