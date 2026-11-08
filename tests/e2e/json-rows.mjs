// A JSON setting filled in as rows above its box: a workflow's "Run by hand"
// test data read back as rows (a group a step in), a value changed and one
// added and written as valid JSON, a name given twice pointed out, JSON the
// rows can't show left as text, "Just the JSON", and on a phone. Makes a
// workflow for E2E_EMAIL, and takes it away again.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e json rows ${RUN}`;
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
    ],
    edges: [],
});
const ref = tinker(
    `$u = ${user}; $w = App\\Models\\Workflow\\Workflow::factory()->for($u)->create(['title' => '${TITLE}', 'definition' => App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${Buffer.from(definition).toString('base64')}'), true))]); echo $w->ref_id;`,
);

const opened = async (page) => {
    const base = new URL(page.url()).origin;
    await page.goto(`${base}/workflows/${ref}`);
    await page.locator('[data-step="start"]').click();
    const settings = page.locator('[data-step-settings]');
    await settings.waitFor();

    return settings;
};

await runBoard(
    '/workflows',
    async ({ page, check, soon }) => {
        const settings = await opened(page);
        const field = settings.locator('[data-test="setting-json-payload"]');
        const box = settings.locator('#setting-payload');
        const rows = field.locator('[data-test="setting-json-payload-row"]');
        const json = async () => {
            try {
                return JSON.parse(await box.inputValue());
            } catch {
                return null;
            }
        };

        // ------------------------------------------- read back as rows
        await soon(
            'the test data is read back as rows: a group, its values a step in',
            async () =>
                (await rows.count()) === 3 &&
                (await rows
                    .nth(0)
                    .locator('[data-test="setting-json-payload-name"]')
                    .first()
                    .inputValue()) === 'order' &&
                (await rows
                    .nth(0)
                    .locator('[data-test="setting-json-payload-kind"]')
                    .first()
                    .inputValue()) === 'group' &&
                (await rows
                    .nth(1)
                    .locator('[data-test="setting-json-payload-kind"]')
                    .inputValue()) === 'number' &&
                (await rows
                    .nth(1)
                    .locator('[data-test="setting-json-payload-value"]')
                    .inputValue()) === '120',
            async () => `${await rows.count()} rows`,
        );

        // ------------------------------------------- changed, and one added
        await rows
            .nth(1)
            .locator('[data-test="setting-json-payload-value"]')
            .fill('150');
        const top = field
            .locator('[data-test="setting-json-payload-add"]')
            .last();
        await top.click();
        const added = rows.last();
        await added
            .locator('[data-test="setting-json-payload-name"]')
            .fill('paid');
        await added
            .locator('[data-test="setting-json-payload-kind"]')
            .selectOption('yes');
        await soon(
            'changed and added in rows, written as valid JSON',
            async () => {
                const now = await json();

                return (
                    now?.order?.total === 150 &&
                    now?.order?.name === 'Bo' &&
                    now?.paid === true
                );
            },
            () => box.inputValue(),
        );
        await page.screenshot({ path: `${SHOTS}/json-rows.png` });

        // ------------------------------------------- a name twice
        await top.click();
        await rows
            .last()
            .locator('[data-test="setting-json-payload-name"]')
            .fill('paid');
        await soon('a name given twice is pointed out', async () =>
            (
                await field
                    .locator('[data-test="setting-json-payload-twice"]')
                    .innerText()
                    .catch(() => '')
            ).includes('paid'),
        );
        await rows
            .last()
            .locator('[data-test="setting-json-payload-remove"]')
            .click();

        // ------------------------------------------- JSON the rows can't show
        await box.fill('{"total": {{ trigger.total }}}');
        await soon(
            'JSON the rows can’t show is left as text, no rows offered',
            async () =>
                (await rows.count()) === 0 &&
                (await field
                    .locator('[data-test="setting-json-payload-as-rows"]')
                    .count()) === 0 &&
                (await box.inputValue()) === '{"total": {{ trigger.total }}}',
        );
        await box.fill('{"a": 1}');
        await field
            .locator('[data-test="setting-json-payload-as-rows"]')
            .click();
        await soon(
            'once it is a JSON object again, it is offered as rows',
            async () => (await rows.count()) === 1,
        );
        await field
            .locator('[data-test="setting-json-payload-as-json"]')
            .click();
        check(
            '“Just the JSON” folds the rows away, the box stays',
            (await rows.count()) === 0 && (await box.isVisible()),
        );
        // Back to rows for the phone (the choice is kept on this device)
        await field
            .locator('[data-test="setting-json-payload-as-rows"]')
            .click();
    },
    { canvas: false },
);

await runBoard(
    '/workflows',
    async ({ page, check, afterwards }) => {
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete(); echo 'ok';`,
            ),
        );
        const settings = await opened(page);
        const field = settings.locator('[data-test="setting-json-payload"]');
        await field
            .locator('[data-test="setting-json-payload-row"]')
            .first()
            .waitFor();
        const right = await field.evaluate(
            (el) => el.getBoundingClientRect().right,
        );
        check('on a phone the rows fit the screen', right <= 390, `${right}`);
        await page.screenshot({ path: `${SHOTS}/json-rows-phone.png` });
    },
    { canvas: false, width: 390, height: 844 },
);
