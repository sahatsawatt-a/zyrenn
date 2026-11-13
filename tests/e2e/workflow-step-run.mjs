// One step run alone (#159): beside a step, its Test data offers "Run this
// step" once there is a run to read from; it runs that step on what the steps
// before it gave there, shown in the run panel like any run, and nothing after
// it runs. Then on a phone, the button in the Test data tab.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Step alone ${RUN}`;

// start → greet (says the trigger's name) → after
const node = (id, type, config, x, label) => ({
    id,
    key: id,
    type,
    label,
    position: { x, y: 0 },
    config,
});
const definition = {
    nodes: [
        node('start', 'trigger.manual', { payload: '{"name": "Ada"}' }, 0),
        node(
            'greet',
            'output.log',
            { message: 'Hi {{ trigger.name }}' },
            320,
            'Greet',
        ),
        node('after', 'output.log', { message: 'after' }, 640, 'After'),
    ],
    edges: [
        { id: 'e1', source: 'start', sourceHandle: 'out', target: 'greet' },
        { id: 'e2', source: 'greet', sourceHandle: 'out', target: 'after' },
    ],
};

const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

const failed = await runBoard(
    '/workflows',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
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
        const latest = () =>
            JSON.parse(
                tinker(
                    `$r = ${workflow}->runs()->latest('id')->first(); echo json_encode($r ? ['trigger' => $r->trigger, 'status' => $r->status->value, 'steps' => $r->steps()->pluck('status', 'node_key')] : null);`,
                ),
            );

        const runStep = page.locator('[data-test="run-step"]');
        const status = page.locator('[data-run-status]');

        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-step="greet"]').click();
        await page.locator('[data-step-settings]').waitFor();
        // Test data beside it: open, unless it was left open
        const show = page.getByRole('button', { name: 'Show the test data' });

        if (await show.count()) {
            await show.click();
        }
        await runStep.waitFor();
        check(
            'before any run, it can’t: there is nothing to read from',
            await runStep.isDisabled(),
        );

        // ---- A whole run first ----
        await page.locator('[data-run]').click();
        await soon(
            'the whole workflow runs once',
            async () => latest()?.status === 'succeeded',
            '',
            { timeout: 30000 },
        );
        await soon(
            'then the step can be run alone on that run',
            async () => !(await runStep.isDisabled()),
            '',
            { timeout: 15000 },
        );

        // ---- The step alone ----
        await runStep.click();
        await soon(
            'it runs only that step, on what came before it, and nothing after it',
            async () => {
                const run = latest();

                return (
                    run?.trigger === 'step' &&
                    run.status === 'succeeded' &&
                    run.steps.greet === 'succeeded' &&
                    run.steps.after === 'skipped'
                );
            },
            '',
            { timeout: 30000 },
        );
        await status
            .filter({ hasText: 'Succeeded' })
            .waitFor({ timeout: 15000 });
        check(
            'the run panel shows it like any run: the step done, the one after it not run',
            (await page
                .locator('[data-run-step="greet"]')
                .getAttribute('data-run-step-status')) === 'succeeded' &&
                (await page
                    .locator('[data-run-step="after"]')
                    .getAttribute('data-run-step-status')) === 'skipped',
        );
        await page.screenshot({ path: `${SHOTS}/workflow-step-run.png` });
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
