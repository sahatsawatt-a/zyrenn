// A test written in plain words above its formula box: a workflow If's
// condition read back as words, changed in words and written as its formula
// (worked out on the test data), two tests joined by All or Any, folded away
// with "Just the formula", a formula the words can't say left as text; an
// exercise's "Only when" built in words with a drawn example; and on a phone.
// Makes a workflow (run once by hand) and an exercise for E2E_EMAIL, and
// takes both away again.
import { makeExercise, open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e conditions ${RUN}`;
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
    ],
    edges: [
        { id: 'a1.out.b2', source: 'a1', sourceHandle: 'out', target: 'b2' },
    ],
});
const ref = tinker(
    `$u = ${user}; $w = App\\Models\\Workflow\\Workflow::factory()->for($u)->create(['title' => '${TITLE}', 'definition' => App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${Buffer.from(definition).toString('base64')}'), true))]); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Workflows\\RunWorkflow::class, ['ref_id' => $w->ref_id, 'wait' => 30]); echo $w->ref_id;`,
);

await runBoard(
    '/workflows',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const settings = page.locator('[data-step-settings]');
        const words = settings.locator('[data-test="workflow-condition"]');
        const rows = words.locator('[data-test="workflow-condition-row"]');
        const box = settings.locator('[data-test="workflow-formula"]').first();
        const result = () =>
            settings
                .locator('[data-test="workflow-formula-result"]')
                .first()
                .innerText()
                .catch(() => '');

        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-step="check"]').click();
        await settings.waitFor();

        // ------------------------------------------- read back as words
        await soon(
            'the If’s condition is read back as plain words, its formula under them',
            async () =>
                (await rows.count()) === 1 &&
                (await rows
                    .first()
                    .locator('[data-test="workflow-condition-left"]')
                    .inputValue()) === 'trigger.order.total' &&
                (await rows
                    .first()
                    .locator('[data-test="workflow-condition-op"]')
                    .inputValue()) === 'more' &&
                (await rows
                    .first()
                    .locator('[data-test="workflow-condition-right"]')
                    .inputValue()) === '100' &&
                (await box.isVisible()) &&
                (await result()).includes('true'),
            async () => `${await rows.count()} rows | ${await result()}`,
            { timeout: 15000 },
        );

        // ------------------------------------------- changed in words
        await rows
            .first()
            .locator('[data-test="workflow-condition-op"]')
            .selectOption('less');
        await soon(
            'a change in words is written as the formula, and worked out on the test data',
            async () =>
                (await box.inputValue()) === 'trigger.order.total < 100' &&
                (await result()).includes('false'),
            async () => `${await box.inputValue()} | ${await result()}`,
        );

        await words.locator('[data-test="workflow-condition-add"]').click();
        const second = rows.nth(1);
        await second
            .locator('[data-test="workflow-condition-left"]')
            .fill('trigger.order.name');
        await second
            .locator('[data-test="workflow-condition-right"]')
            .fill('Bo');
        await soon(
            'a second test joins it: all of them',
            async () =>
                (await box.inputValue()) ===
                    'trigger.order.total < 100 and trigger.order.name = "Bo"' &&
                (await result()).includes('false'),
            async () => `${await box.inputValue()} | ${await result()}`,
        );
        await words
            .locator('[data-test="workflow-condition-join"]')
            .selectOption('or');
        await soon(
            'or any of them',
            async () =>
                (await box.inputValue()) ===
                    'trigger.order.total < 100 or trigger.order.name = "Bo"' &&
                (await result()).includes('true'),
            async () => `${await box.inputValue()} | ${await result()}`,
        );
        await page.screenshot({ path: `${SHOTS}/condition-builder.png` });

        // ------------------------------------------- the formula, for experts
        await words
            .locator('[data-test="workflow-condition-as-formula"]')
            .click();
        check(
            '“Just the formula” folds the words away, the box stays',
            (await rows.count()) === 0 && (await box.isVisible()),
        );
        await box.fill('trigger.order.total + 1 > 100');
        await soon(
            'a formula the words can’t say is left as it is, with no offer of words',
            async () =>
                (await words
                    .locator('[data-test="workflow-condition-as-words"]')
                    .count()) === 0 && (await result()).includes('true'),
            result,
        );
        await box.fill('trigger.order.total > 100');
        await words
            .locator('[data-test="workflow-condition-as-words"]')
            .click();
        await soon(
            'one they can say is offered as words again',
            async () => (await rows.count()) === 1,
        );
    },
    { canvas: false },
);

// An exercise's "Only when", and the If on a phone
await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete(); echo 'ok';`,
            ),
        );
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const exercise = makeExercise(ctx, `Conditions ${RUN}`, [
            {
                id: 'q-start',
                kind: 'truefalse',
                prompt: 'A diode lets current one way.',
                answer: true,
            },
        ]);

        await open(page, `${base}/exercises/${exercise}`);
        await test('tab-edit').click();
        await test('exercise-editor').waitFor();
        await test('exercise-add-question').click();
        await test('exercise-add-number').click();
        await test('question-values-add').click();

        const where = test('question-where-condition');
        const row = where
            .locator('[data-test="question-where-condition-row"]')
            .first();
        await row
            .locator('[data-test="question-where-condition-left"]')
            .fill('a');
        await row
            .locator('[data-test="question-where-condition-op"]')
            .selectOption('more');
        await row
            .locator('[data-test="question-where-condition-right"]')
            .fill('8');
        await soon(
            'an exercise’s “Only when” built in words: its formula, and a draw it lets through',
            async () =>
                (await test('question-where').inputValue()) === 'a > 8' &&
                /With a = (9|10): true/.test(
                    await test('question-where-result')
                        .innerText()
                        .catch(() => ''),
                ),
            async () =>
                `${await test('question-where').inputValue()} | ${await test(
                    'question-where-result',
                )
                    .innerText()
                    .catch(() => '')}`,
        );

        // The If on a phone: the words wrap within the screen
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-step="check"]').click();
        const words = page.locator(
            '[data-step-settings] [data-test="workflow-condition"]',
        );
        await words
            .locator('[data-test="workflow-condition-row"]')
            .first()
            .waitFor();
        const right = await words.evaluate(
            (el) => el.getBoundingClientRect().right,
        );
        check('on a phone the words fit the screen', right <= 390, `${right}`);
        await page.screenshot({ path: `${SHOTS}/condition-builder-phone.png` });
    },
    { canvas: false },
);
