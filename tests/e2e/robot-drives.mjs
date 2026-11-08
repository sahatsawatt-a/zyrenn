// What moves each joint for real (#166): a design whose joint moves with
// nothing real to move it is warned of -- under its text, in its bill's
// "To buy", at the top of its Robot view -- and still builds; "Moved by
// hand" marks the joint "motor none" and the warning goes.
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const SOURCE = `base: fixed
foot: box 40, 40, 10
arm: box 10, 10, 60 at 0, 0, 10
flap: box 30, 4, 20 at 0, 10, 70
shoulder: joint hinge z at 0, 0, 10 parts arm, flap
`;

const failed = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = tinker(
            `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => 'Loose ${RUN}', 'source' => ${JSON.stringify(SOURCE)}]); echo $u->designs()->where('title', 'Loose ${RUN}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );
        const sourceOf = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
                ),
            );

        await open(page, `${base}/designs/${ref}`);
        await soon(
            'under the builder, it says nothing real turns the shoulder',
            async () =>
                (
                    (await byTest('design-warnings').textContent()) ?? ''
                ).includes('shoulder turns, but nothing real turns it'),
        );
        check(
            'and it still builds: nothing is wrong, only missing',
            (await byTest('design-problems').count()) === 0,
        );

        await page.getByRole('button', { name: /Bill of materials/ }).click();
        await soon('its bill says so under “To buy”', async () =>
            (
                (await byTest('design-bill-missing').textContent()) ?? ''
            ).includes('Missing: shoulder turns'),
        );
        await page.screenshot({ path: `${SHOTS}/robot-drives-bill.png` });

        await byTest('design-robot-toggle').first().click();
        await byTest('robot-undriven').waitFor();
        await page.screenshot({ path: `${SHOTS}/robot-drives-robot.png` });
        await byTest('robot-by-hand-shoulder').click();
        await soon(
            'Moved by hand marks it so, in its text, and the warning goes',
            async () =>
                /\nshoulder: joint hinge z at 0, 0, 10 parts arm, flap motor none(\n|$)/.test(
                    sourceOf(),
                ) && (await byTest('robot-undriven').count()) === 0,
            () =>
                sourceOf()
                    .split('\n')
                    .find((line) => line.startsWith('shoulder')) ?? '',
            { timeout: 10000 },
        );
        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) => !/WebSocket is closed/.test(problem),
            ),
        );
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
