// A Run code step's code in the shared code editor: the test data's names
// offered as code is typed -- as they are in JavaScript, as a dict is read in
// Python -- a piece of code to start from put in, and Python coloured. Makes a
// workflow run once by hand (so there is test data) for E2E_EMAIL, and takes
// it away again. Its Python step is written as one already: whether the app's
// admins allow Python (workflow-code switches it) changes nothing here.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e code editor ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
// Run with its JavaScript step alone (a workflow with Python in it doesn't run
// while the app's admins have Python off); the Python step is put in after
const steps = (python) => ({
    nodes: [
        {
            id: 'a1',
            key: 'start',
            type: 'trigger.manual',
            position: { x: 0, y: 0 },
            config: { payload: '{"order": {"total": 120}}' },
        },
        {
            id: 'b2',
            key: 'work',
            type: 'data.code',
            position: { x: 300, y: 0 },
            config: {
                language: 'javascript',
                code: 'return { total: trigger.order.total };\n',
            },
        },
        ...(python
            ? [
                  {
                      id: 'c3',
                      key: 'py',
                      type: 'data.code',
                      position: { x: 300, y: 200 },
                      config: { language: 'python', code: 'result = 1\n' },
                  },
              ]
            : []),
    ],
    edges: [
        { id: 'a1.out.b2', source: 'a1', sourceHandle: 'out', target: 'b2' },
        ...(python
            ? [
                  {
                      id: 'a1.out.c3',
                      source: 'a1',
                      sourceHandle: 'out',
                      target: 'c3',
                  },
              ]
            : []),
    ],
});
const definition = (python) =>
    `App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${Buffer.from(JSON.stringify(steps(python))).toString('base64')}'), true))`;
const ref = tinker(
    `$u = ${user}; $w = App\\Models\\Workflow\\Workflow::factory()->for($u)->create(['title' => '${TITLE}', 'definition' => ${definition(false)}]); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Workflows\\RunWorkflow::class, ['ref_id' => $w->ref_id, 'wait' => 30]); $w->forceFill(['definition' => ${definition(true)}])->save(); echo $w->runs()->count() ? $w->ref_id : 'not run';`,
);

/** One of a dropdown's choices, picked as a person does: opened, then clicked. */
const choose = async (page, trigger, label) => {
    await trigger.click();
    await page.getByRole('option', { name: label, exact: true }).click();
};

await runBoard(
    '/workflows',
    async ({ page, check, soon, afterwards }) => {
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete(); echo 'ok';`,
            ),
        );
        check('the workflow ran once, for its test data', ref !== 'not run');
        const base = new URL(page.url()).origin;
        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-step="work"]').click();
        const settings = page.locator('[data-step-settings]');
        const editor = settings.locator('[data-test="setting-code-editor"]');
        const content = editor.locator('.cm-content');
        const offered = page.locator('.cm-tooltip-autocomplete');
        const text = () => content.innerText().catch(() => '');

        await soon(
            'the code is in the code editor',
            async () => (await text()).includes('trigger.order.total'),
            text,
            { timeout: 15000 },
        );

        // ------------------------------------------- names, in JavaScript
        // (the run's test data comes after the step opens: what is offered is
        // what it shows)
        await soon(
            'the run’s test data is shown',
            async () =>
                /total\s*120/.test(
                    await page
                        .locator('[data-test-data]')
                        .innerText()
                        .catch(() => ''),
                ),
            () =>
                page
                    .locator('[data-test-data]')
                    .innerText()
                    .catch(() => ''),
            { timeout: 15000 },
        );
        await content.click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type('\nconst t = trigger.or');
        await soon(
            'typing offers the test data’s names as code',
            async () =>
                (await offered.innerText().catch(() => '')).includes(
                    'trigger.order.total',
                ),
            () => offered.innerText().catch(() => ''),
        );
        await page.screenshot({ path: `${SHOTS}/run-code-editor.png` });
        await page.keyboard.press('Escape');

        // ------------------------------------------- a piece to start from
        await choose(
            page,
            settings.locator('[data-test="code-snippet"]'),
            'Add up a list',
        );
        await soon(
            'a piece of code is put in where the cursor is',
            async () => (await text()).includes('reduce('),
            text,
        );

        // ------------------------------------------- Python
        // (the open panels cover it: closed, the canvas shows it again)
        await settings.getByRole('button', { name: 'Close' }).click();
        await page.locator('[data-step="py"]').click();
        await soon(
            'a Python step’s code is in the editor too',
            async () => (await text()).includes('result = 1'),
            text,
        );
        await choose(
            page,
            settings.locator('[data-test="code-snippet"]'),
            'Count the words in a text',
        );
        await soon(
            'Python is coloured: its keywords marked',
            async () => (await editor.locator('.tok-keyword').count()) > 0,
            async () =>
                `${await editor.locator('.tok-keyword').count()} keywords`,
        );
        await content.click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type('\nt = trigger');
        await soon(
            'and the names are offered as a dict is read',
            async () =>
                (await offered.innerText().catch(() => '')).includes(
                    'trigger["order"]["total"]',
                ),
            () => offered.innerText().catch(() => ''),
        );
        await page.keyboard.press('Escape');
        check('nothing typed is lost', (await text()).includes('t = trigger'));
    },
    { canvas: false },
);
