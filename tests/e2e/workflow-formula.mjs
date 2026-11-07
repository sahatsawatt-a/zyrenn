// A workflow's formulas written in the shared formula box: an If's condition
// worked out on the test data as it is typed, a root mistyped put right in a
// click, a path offered as it is typed, the test data's names as chips, and a
// Log's template filled in from the test data. Makes a workflow run once by
// hand (so there is test data) for E2E_EMAIL, and takes it away again.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e formulas ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

const definition = JSON.stringify({
    nodes: [
        {
            id: 'a1',
            key: 'start',
            type: 'trigger.manual',
            position: { x: 0, y: 0 },
            config: { payload: '{"order": {"total": 120, "name": "Bo"}}' },
        },
        {
            id: 'b2',
            key: 'check',
            type: 'logic.if',
            position: { x: 300, y: 0 },
            config: { condition: 'trigger.order.total > 100' },
        },
        {
            id: 'c3',
            key: 'log',
            type: 'output.log',
            position: { x: 600, y: 0 },
            config: { message: 'Hi {{ trigger.order.name }}' },
        },
    ],
    edges: [
        { id: 'a1.out.b2', source: 'a1', sourceHandle: 'out', target: 'b2' },
        { id: 'b2.true.c3', source: 'b2', sourceHandle: 'true', target: 'c3' },
    ],
});
const ref = tinker(
    `$u = ${user}; $w = App\\Models\\Workflow\\Workflow::factory()->for($u)->create(['title' => '${TITLE}', 'definition' => App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${Buffer.from(definition).toString('base64')}'), true))]); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Workflows\\RunWorkflow::class, ['ref_id' => $w->ref_id, 'wait' => 30]); echo $w->ref_id;`,
);

await runBoard(
    '/workflows',
    // The workflow is taken away after the phone's run, below
    async ({ page, soon }) => {
        const base = new URL(page.url()).origin;
        const settings = page.locator('[data-step-settings]');
        const box = settings.locator('[data-test="workflow-formula"]').first();
        const result = () =>
            settings
                .locator('[data-test="workflow-formula-result"]')
                .first()
                .innerText()
                .catch(() => '');
        const openStep = async (key) => {
            if (await settings.count()) {
                await settings.getByRole('button', { name: 'Close' }).click();
                await settings.waitFor({ state: 'detached' });
            }
            await page.locator(`[data-step="${key}"]`).click();
            await settings.waitFor();
        };

        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-step="check"]').waitFor();

        // ------------------------------------------- an If's condition
        await openStep('check');
        await soon(
            'the condition is worked out on the test data as it stands',
            async () =>
                (await box.inputValue()) === 'trigger.order.total > 100' &&
                (await result()).includes('On the test data: true'),
            result,
            { timeout: 15000 },
        );
        await soon(
            'the test data’s names are chips above it',
            async () =>
                (
                    await settings
                        .locator('[data-test="formula-chips"]')
                        .innerText()
                ).includes('trigger'),
            () =>
                settings
                    .locator('[data-test="formula-chips"]')
                    .innerText()
                    .catch(() => ''),
        );

        // ------------------------------------------- a slip, put right
        await box.fill('trigeer.order.total > 100');
        await soon(
            'a mistyped root is underlined, with what it likely meant',
            async () =>
                (
                    await settings
                        .locator('[data-test="formula-slips"]')
                        .innerText()
                ).includes('did you mean'),
            () =>
                settings
                    .locator('[data-test="formula-slips"]')
                    .innerText()
                    .catch(() => ''),
        );
        await page.screenshot({ path: `${SHOTS}/workflow-formula-slip.png` });
        await settings.locator('[data-test="formula-fix-0"]').click();
        await soon(
            'one click puts it right, and it is worked out again',
            async () =>
                (await box.inputValue()) === 'trigger.order.total > 100' &&
                (await result()).includes('true'),
            async () => `${await box.inputValue()} | ${await result()}`,
        );

        // ------------------------------------------- a path, as it is typed
        await box.fill('trigger.order.t');
        await box.focus();
        await box.press('End');
        await soon(
            'typing offers the paths the test data gives',
            async () =>
                (
                    await settings
                        .locator('[data-test="formula-suggestions"]')
                        .innerText()
                ).includes('trigger.order.total'),
            () =>
                settings
                    .locator('[data-test="formula-suggestions"]')
                    .innerText()
                    .catch(() => ''),
        );
        await box.press('Tab');
        await soon(
            'Tab takes it, and it comes to 120',
            async () =>
                (await box.inputValue()) === 'trigger.order.total' &&
                (await result()).includes('120'),
            async () => `${await box.inputValue()} | ${await result()}`,
        );
        await box.fill('trigger.order.total > 100');

        // ------------------------------------------- a template
        await openStep('log');
        await soon(
            'a template is filled in from the test data',
            async () => (await result()).includes('Hi Bo'),
            result,
            { timeout: 15000 },
        );
        await page.screenshot({
            path: `${SHOTS}/workflow-formula-template.png`,
        });
    },
    { canvas: false },
);

// The same box on a phone: the step's settings over the canvas, the box within the screen
await runBoard(
    `/workflows/${ref}`,
    async ({ page, check, soon, afterwards }) => {
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete();`,
            ),
        );
        const settings = page.locator('[data-step-settings]');
        const box = settings.locator('[data-test="workflow-formula"]').first();

        await page.locator('[data-step="check"]').click();
        await settings.waitFor();
        await soon(
            'on a phone, the condition is worked out there too',
            async () =>
                (
                    await settings
                        .locator('[data-test="workflow-formula-result"]')
                        .innerText()
                        .catch(() => '')
                ).includes('true'),
        );
        const right = await box.evaluate(
            (el) => el.getBoundingClientRect().right,
        );
        check('and the box fits the screen', right <= 390, `${right}`);
        await page.screenshot({ path: `${SHOTS}/workflow-formula-phone.png` });
    },
    { canvas: false, width: 390, height: 844 },
);
