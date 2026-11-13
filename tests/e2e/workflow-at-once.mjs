// Steps a run may run at once (#163): Limits offers it, none unless set; a
// run of one fanning out to three, one at a time, runs every step in turn and
// succeeds; and a step held for its turn reads as waiting its turn, ready, in
// the run panel -- shown on a run written as it stands mid-way, since a real
// one passes that moment too quickly to look at.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `At once ${RUN}`;
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

const node = (id, type, config, x, y = 0) => ({
    id,
    key: id,
    type,
    label: id,
    position: { x, y },
    config,
});
// start → a, b, c, side by side
const definition = {
    nodes: [
        node('start', 'trigger.manual', { payload: '{}' }, 0),
        node('a', 'output.log', { message: 'a' }, 320, -120),
        node('b', 'output.log', { message: 'b' }, 320, 0),
        node('c', 'output.log', { message: 'c' }, 320, 120),
    ],
    edges: ['a', 'b', 'c'].map((to) => ({
        id: `start.out.${to}`,
        source: 'start',
        sourceHandle: 'out',
        target: to,
    })),
};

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
        const latest = () =>
            JSON.parse(
                tinker(
                    `$r = ${workflow}->runs()->latest('id')->first(); echo json_encode($r ? ['status' => $r->status->value, 'steps' => $r->steps()->pluck('status', 'node_key')] : null);`,
                ),
            );

        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-test="workflow-limits"]').click();
        const box = page.locator('#limit-at_once');
        check(
            'Limits offers steps at once, no limit unless set',
            (await box.getAttribute('placeholder')) === 'no limit',
        );
        await box.fill('1');
        await soon(
            'one at a time, saved with the draft',
            async () =>
                JSON.parse(
                    tinker(
                        `echo json_encode(${workflow}->definition['settings']['limits'] ?? null);`,
                    ),
                )?.at_once === 1,
            '',
            { timeout: 15000 },
        );
        await page.keyboard.press('Escape');

        // ---- A real run: each in its turn, all done ----
        await page.locator('[data-run]').click();
        await soon(
            'run one at a time, every step still runs and the run succeeds',
            async () => {
                const run = latest();

                return (
                    run?.status === 'succeeded' &&
                    ['a', 'b', 'c'].every(
                        (key) => run.steps[key] === 'succeeded',
                    )
                );
            },
            '',
            { timeout: 30000 },
        );

        // ---- Mid-way, as it stands: a going, b and c waiting their turn ----
        const mid = tinker(
            `$w = ${workflow}; $u = ${user}; $v = $w->freeze(App\\Models\\Workflow\\WorkflowVersion::TEST, $u);` +
                ` $r = App\\Models\\Workflow\\WorkflowRun::create(['workflow_id' => $w->id, 'workflow_version_id' => $v->id, 'status' => 'running', 'trigger' => 'manual', 'trigger_node_id' => 'start', 'started_by' => $u->id, 'depth' => 0, 'executed_steps' => 2, 'max_executed_steps' => 1000, 'started_at' => now()]);` +
                ` $r->steps()->create(['node_id' => 'start', 'node_key' => 'start', 'node_type' => 'trigger.manual', 'node_version' => 1, 'status' => 'succeeded', 'attempt' => 1, 'handle' => 'out', 'output' => [], 'started_at' => now(), 'finished_at' => now()]);` +
                ` $r->steps()->create(['node_id' => 'a', 'node_key' => 'a', 'node_type' => 'output.log', 'node_version' => 1, 'status' => 'running', 'attempt' => 1, 'started_at' => now()]);` +
                ` foreach (['b', 'c'] as $k) { $r->steps()->create(['node_id' => $k, 'node_key' => $k, 'node_type' => 'output.log', 'node_version' => 1, 'status' => 'pending', 'attempt' => 0, 'waiting_for' => 'turn']); }` +
                ` echo $r->ref_id;`,
        );
        await page.reload();
        await page.locator('[data-runs-toggle]').click();
        const panel = page.locator('[data-run-panel]');
        await panel
            .getByRole('button', { name: 'History', exact: true })
            .click();
        await page.locator(`[data-history-run="${mid}"]`).click();
        await soon(
            'a step held reads as waiting its turn, ready, one going at once',
            async () => {
                const row = page.locator('[data-run-step="b"]');
                const text = ((await row.textContent()) ?? '').replace(
                    /\s+/g,
                    ' ',
                );

                return text.includes('ready: 1 step goes at once');
            },
        );
        check(
            'it says Waiting its turn, not failed',
            (await page
                .locator('[data-run-step="b"] [aria-label="Waiting its turn"]')
                .count()) === 1,
        );
        await page.screenshot({ path: `${SHOTS}/workflow-at-once.png` });
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
