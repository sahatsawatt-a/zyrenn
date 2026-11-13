// Limits on a run (#161): a workflow's own, under Limits in its editor bar,
// each box saying what a run is given when it is empty and the most it may
// be. A run that reaches one fails saying which, in the run panel. Then on a
// phone, where the box must fit.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Limits ${RUN}`;

// start → greet → after: three steps
const node = (id, type, config, x) => ({
    id,
    key: id,
    type,
    label: id,
    position: { x, y: 0 },
    config,
});
const definition = {
    nodes: [
        node('start', 'trigger.manual', { payload: '{}' }, 0),
        node('greet', 'output.log', { message: 'hi' }, 320),
        node('after', 'output.log', { message: 'after' }, 640),
    ],
    edges: [
        { id: 'e1', source: 'start', sourceHandle: 'out', target: 'greet' },
        { id: 'e2', source: 'greet', sourceHandle: 'out', target: 'after' },
    ],
};

const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

const failed = await runBoard(
    '/workflows',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const ref = tinker(
            `$w = (new App\\Models\\Workflow\\Workflow)->ownedBy(${user}, ${user}); $w->title = '${TITLE}'; $w->definition = json_decode(base64_decode('${Buffer.from(JSON.stringify(definition)).toString('base64')}'), true); $w->save(); echo $w->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete(); echo 'ok';`,
            ),
        );
        const workflow = `App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first()`;
        const kept = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(${workflow}->definition['settings']['limits'] ?? null);`,
                ),
            );
        const latest = () =>
            JSON.parse(
                tinker(
                    `$r = ${workflow}->runs()->latest('id')->first(); echo json_encode($r ? ['status' => $r->status->value, 'reason' => $r->reason, 'steps' => $r->steps()->pluck('status', 'node_key')] : null);`,
                ),
            );

        await page.goto(`${base}/workflows/${ref}`);
        const button = page.locator('[data-test="workflow-limits"]');
        const dialog = page.getByRole('dialog');
        await button.click();
        await dialog.waitFor();

        const steps = page.locator('#limit-steps');
        check(
            'each box says what a run is given when it is empty, and the most',
            (await steps.getAttribute('placeholder')) === '1,000 steps' &&
                (await page
                    .locator('#limit-minutes')
                    .getAttribute('placeholder')) === 'no limit' &&
                (
                    (await page
                        .locator('[data-test="workflow-limit-steps"]')
                        .textContent()) ?? ''
                ).includes('Up to 5,000 steps'),
        );

        // Not a number: said, and nothing kept
        await page.locator('#limit-kb').fill('lots');
        await soon('a box that isn’t a whole number says so', async () =>
            (
                (await page
                    .locator('[data-test="workflow-limit-kb"]')
                    .textContent()) ?? ''
            ).includes('A whole number'),
        );
        await page.locator('#limit-kb').fill('');

        await steps.fill('2');
        await soon(
            'two steps at most, saved with the draft',
            async () => kept()?.steps === 2,
            '',
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/workflow-limits.png` });
        await page.keyboard.press('Escape');
        check(
            'the button shows one is set',
            ((await button.textContent()) ?? '').includes('1'),
        );

        // ---- A run reaches it ----
        await page.locator('[data-run]').click();
        await soon(
            'the run stops at its second step, the third not begun',
            async () => {
                const run = latest();

                return (
                    run?.status === 'failed' &&
                    run.reason === 'budget_exceeded' &&
                    run.steps.greet === 'succeeded' &&
                    run.steps.after === 'cancelled'
                );
            },
            '',
            { timeout: 30000 },
        );
        const error = page.locator('[data-run-error]').first();
        await soon(
            'the run panel says it reached a limit, which, and where to raise it',
            async () => {
                const text = (await error.textContent()) ?? '';

                return (
                    text.includes('It reached a limit') &&
                    text.includes('began 2 steps') &&
                    text.includes("workflow's Limits")
                );
            },
            '',
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/workflow-limits-run.png` });

        // ---- Emptied, the run is given what every run is again ----
        await button.click();
        await steps.fill('');
        await soon(
            'emptied, no limits are kept at all',
            async () => kept() === null,
            '',
            {
                timeout: 15000,
            },
        );
        await page.keyboard.press('Escape');

        // ---- On a phone ----
        await page.setViewportSize({ width: 390, height: 844 });
        await button.click();
        await dialog.waitFor();
        await soon('on a phone the box fits the width', async () => {
            const box = await dialog.boundingBox();

            return box !== null && box.x >= 0 && box.x + box.width <= 390;
        });
        await page.screenshot({ path: `${SHOTS}/workflow-limits-phone.png` });
        await page.keyboard.press('Escape');
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
