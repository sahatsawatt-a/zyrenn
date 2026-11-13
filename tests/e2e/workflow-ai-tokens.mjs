// AI tokens in the run panel (#162): each AI step shows what its answer
// used beside how long it took -- or that its host didn't tell -- and the
// run its total at the top. No AI host is reached: the run is written as
// it would have ended, an Ollama step that told 45 read and 8 written, and
// one whose host told nothing. Then Limits offers AI tokens.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `AI tokens ${RUN}`;
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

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
        node('ask', 'ai.chat', { prompt: 'Hi?' }, 320),
        node('other', 'ai.chat', { prompt: 'Hi?' }, 640),
    ],
    edges: [
        { id: 'e1', source: 'start', sourceHandle: 'out', target: 'ask' },
        { id: 'e2', source: 'ask', sourceHandle: 'out', target: 'other' },
    ],
};
const steps = [
    ['start', 'trigger.manual', {}],
    [
        'ask',
        'ai.chat',
        { text: 'Hello', model: 'm', tokens: { input: 45, output: 8 } },
    ],
    ['other', 'ai.chat', { text: 'Hi', model: 'm', tokens: null }],
];

const failed = await runBoard(
    '/workflows',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const [ref, run] = tinker(
            `$u = ${user}; $w = (new App\\Models\\Workflow\\Workflow)->ownedBy($u, $u); $w->title = '${TITLE}'; $w->definition = json_decode(base64_decode('${Buffer.from(JSON.stringify(definition)).toString('base64')}'), true); $w->save();` +
                ` $v = $w->freeze(App\\Models\\Workflow\\WorkflowVersion::TEST, $u);` +
                ` $r = App\\Models\\Workflow\\WorkflowRun::create(['workflow_id' => $w->id, 'workflow_version_id' => $v->id, 'status' => 'succeeded', 'trigger' => 'manual', 'trigger_node_id' => 'start', 'started_by' => $u->id, 'depth' => 0, 'executed_steps' => 3, 'max_executed_steps' => 1000, 'started_at' => now()->subSeconds(3), 'finished_at' => now()]);` +
                ` foreach (json_decode(base64_decode('${Buffer.from(JSON.stringify(steps)).toString('base64')}'), true) as [$key, $type, $out]) { $r->steps()->create(['node_id' => $key, 'node_key' => $key, 'node_type' => $type, 'node_version' => 1, 'status' => 'succeeded', 'attempt' => 1, 'handle' => 'out', 'output' => $out, 'started_at' => now()->subSeconds(2), 'finished_at' => now()]); }` +
                ` echo $w->ref_id.' '.$r->ref_id;`,
        ).split(' ');
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete(); echo 'ok';`,
            ),
        );

        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-runs-toggle]').click();
        const panel = page.locator('[data-run-panel]');
        await panel
            .getByRole('button', { name: 'History', exact: true })
            .click();
        await page.locator(`[data-history-run="${run}"]`).click();

        const told = page.locator('[data-run-step-tokens]');
        await soon(
            'each AI step shows what it used, or that its host didn’t say',
            async () => {
                const said = await told.allTextContents();

                return (
                    said.length === 2 &&
                    said[0].trim() === '53 tokens' &&
                    said[1].trim() === 'tokens not told'
                );
            },
        );
        check(
            'the run shows its total at the top',
            ((await page.locator('[data-run-tokens]').textContent()) ?? '')
                .replace(/\s+/g, ' ')
                .trim() === '53 AI tokens',
        );

        await told.first().hover();
        await soon(
            'held over, a step says how many were read and how many written',
            async () =>
                (await page.getByText('45 read · 8 written').count()) > 0,
        );
        await page.screenshot({ path: `${SHOTS}/workflow-ai-tokens.png` });

        // ---- Limits offers AI tokens, no limit unless set ----
        await page.mouse.move(0, 0);
        await page.locator('[data-test="workflow-limits"]').click();
        check(
            'Limits offers AI tokens a run may use, none unless set',
            (await page
                .locator('#limit-tokens')
                .getAttribute('placeholder')) === 'no limit',
        );
        await page.keyboard.press('Escape');
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
