// A step's error path (#138): chosen under More, it is a way out of its own,
// drawn on the canvas; the run follows it only when the step has failed, and
// says so; a failure along it ends the run. A step not set so looks as it did.
import {
    SHOTS,
    paletteStep,
    reopen,
    runBoard,
    saved,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const PHONE = { width: 390, height: 844 };
const GATE = `path gate ${RUN}`;
const TITLE = `Path ${RUN}`;
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

const node = (id, type, config, x, y, label, more = {}) => ({
    id,
    key: id,
    type,
    label,
    position: { x, y },
    config,
    ...more,
});
const make = (title, definition) =>
    tinker(
        `$w = (new App\\Models\\Workflow\\Workflow)->ownedBy(${user}, ${user}); $w->title = '${title}'; $w->definition = json_decode(base64_decode('${Buffer.from(JSON.stringify(definition)).toString('base64')}'), true); $w->save(); echo $w->ref_id;`,
    );

// start → read (fails while its note isn't there) → ok, with a step to join
const ref = make(TITLE, {
    nodes: [
        node('start', 'trigger.manual', { payload: '{"name": "Ada"}' }, 0, 0),
        node('read', 'note.read', { note: GATE }, 320, 0, 'Read the gate'),
        node('ok', 'output.log', { message: 'went on' }, 640, -80, 'Went on'),
        node(
            'spare',
            'output.log',
            { message: 'also told' },
            640,
            240,
            'Also told',
        ),
    ],
    edges: [
        { id: 'e1', source: 'start', sourceHandle: 'out', target: 'read' },
        { id: 'e2', source: 'read', sourceHandle: 'out', target: 'ok' },
    ],
});
// start → first → (on error) rescue, which fails too
const nested = make(`${TITLE} nested`, {
    nodes: [
        node('start', 'trigger.manual', { payload: '{}' }, 0, 0),
        node('first', 'note.read', { note: GATE }, 320, 0, 'First', {
            onError: 'branch',
        }),
        node(
            'rescue',
            'note.read',
            { note: `${GATE} never` },
            640,
            0,
            'The rescue',
        ),
    ],
    edges: [
        { id: 'e1', source: 'start', sourceHandle: 'out', target: 'first' },
        {
            id: 'e2',
            source: 'first',
            sourceHandle: 'on-error',
            target: 'rescue',
        },
    ],
});
const workflow = `App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first()`;

await runBoard(
    `/workflows/${ref}`,
    async ({ page, check, soon, afterwards }) => {
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', 'like', '${TITLE}%')->delete(); ${user}->notes()->where('title', '${GATE}')->delete(); echo 'ok';`,
            ),
        );

        const base = new URL(page.url()).origin;
        const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}` });
        const status = page.locator('[data-run-status]');
        const stepIs = (key) =>
            page
                .locator(`[data-run-step="${key}"]`)
                .getAttribute('data-run-step-status');
        const ended = (word) =>
            status.filter({ hasText: word }).waitFor({ timeout: 30000 });
        const redDot = page.locator('[data-step="read"] .step-handle-false');
        const redEdges = page.locator('.vue-flow__edge.edge-on-error');
        const kept = () =>
            JSON.parse(
                tinker(`echo json_encode(${workflow}->fresh()->definition);`),
            );
        const pathsIn = (definition) =>
            definition.edges
                .filter((edge) => edge.sourceHandle === 'on-error')
                .map((edge) => edge.target)
                .sort()
                .join(',');

        await page.locator('[data-step="read"]').waitFor();

        // ---- Nothing new until it is asked for ----
        check(
            'a step not set so has no red dot, and no second way out',
            (await redDot.count()) === 0 &&
                (await page
                    .locator('[data-step="read"] .vue-flow__handle-right')
                    .count()) === 1,
        );
        await shot('path-before.png');

        // ---- Chosen under More ----
        await page.locator('[data-step="read"]').click();
        await page.locator('[data-more-settings]').click();
        await page.locator('#step-on-error').click();
        check(
            'If it fails offers the three ways, the two there were among them',
            (await page.locator('[data-pick-option="stop"]').count()) === 1 &&
                (await page
                    .locator('[data-pick-option="continue"]')
                    .count()) === 1 &&
                (await page.locator('[data-pick-option="branch"]').count()) ===
                    1,
        );
        const alert = page.locator('[data-test="step-error-alert"]');
        const alertKept = () =>
            kept().nodes.find((step) => step.key === 'read').errorAlert ===
            true;
        check(
            'being told of it is not offered while it stops the run',
            (await alert.count()) === 0,
        );
        await page.locator('[data-pick-option="branch"]').click();
        await redDot.waitFor();
        check(
            'it says what it does',
            (await page.locator('[data-error-path-help]').innerText()).includes(
                'input.message',
            ),
        );
        await alert.waitFor();
        check(
            'being told of it is offered, off at first',
            (await alert.getAttribute('data-state')) === 'unchecked' &&
                (await page
                    .getByText('Also tell me, as for a failed run')
                    .count()) === 1,
        );
        await alert.click();
        await saved(page);
        check(
            'switched on, it is kept on the step',
            !!(await until(alertKept)),
            JSON.stringify(kept().nodes.find((step) => step.key === 'read')),
        );
        await soon(
            'nothing joined to it yet stands in the way, saying so',
            async () =>
                (await page
                    .locator('[data-step="read"] [data-step-problems]')
                    .count()) === 1,
        );
        await shot('path-chosen.png');

        // ---- A step added from its own "+" ----
        await page
            .locator('[data-step="read"] [data-step-next="on-error"]')
            .click();
        await page.locator('[data-palette-after]').waitFor();
        check(
            'the step list says which way it goes after',
            (await page.locator('[data-palette-after]').innerText()).includes(
                'on error',
            ),
            await page.locator('[data-palette-after]').innerText(),
        );
        const log = await paletteStep(page, 'output.log');
        await log.click();
        await redEdges.first().waitFor();
        check(
            'it is joined by a line of its own',
            (await redEdges.count()) === 1,
        );

        // The new step is open: it is told what it will read before any run went that way
        const testData = page.locator('[data-test-data]');
        await testData.getByText('What came in').click();
        await soon(
            'a step after it is shown what it will read, before any run went that way',
            async () =>
                (await testData.innerText()).includes('What went wrong'),
            async () =>
                (await testData.innerText()).replace(/\s+/g, ' ').slice(0, 200),
        );
        await page
            .locator('#setting-message')
            .fill(
                'Told: {{ input.step }} try {{ input.attempt }}: {{ input.message }}',
            );
        await saved(page);
        await shot('path-joined.png');
        await page
            .locator('.vue-flow__pane')
            .click({ position: { x: 5, y: 5 } });

        // ---- Or drawn: from the red dot to another step ----
        const from = await redDot.boundingBox();
        const to = await page
            .locator('[data-step="spare"] .vue-flow__handle-left')
            .boundingBox();
        await page.mouse.move(
            from.x + from.width / 2,
            from.y + from.height / 2,
        );
        await page.mouse.down();
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
            steps: 8,
        });
        await page.mouse.up();
        await until(async () => (await redEdges.count()) === 2);
        check(
            'a line drawn from the red dot joins it',
            (await redEdges.count()) === 2,
        );
        await saved(page);
        const added = await until(() => {
            const paths = pathsIn(kept()).split(',');

            return paths.length === 2 && paths.includes('spare') ? paths : null;
        });
        check('what was drawn is kept', !!added, pathsIn(kept()));

        await reopen(page);
        await redEdges.first().waitFor();
        check(
            'and is there when the page is opened again',
            (await redEdges.count()) === 2 && (await redDot.count()) === 1,
        );

        // ---- It fails: the run goes that way, and says so ----
        await page.locator('[data-run]').click();
        await ended('Succeeded');
        await soon(
            'the step that failed reads neither failed nor succeeded',
            async () => (await stepIs('read')) === 'errored',
        );
        // The socket says which way it went at once; the words come a moment after
        await soon(
            'it says it took its error path, and why',
            async () =>
                (
                    await page.locator('[data-run-step="read"]').innerText()
                ).includes(
                    `Took its error path: There is no note "${GATE}" here`,
                ),
            async () => page.locator('[data-run-step="read"]').innerText(),
        );
        check(
            'its usual way was not taken',
            (await stepIs('ok')) === 'skipped',
        );
        check(
            'both steps on the path ran',
            (await stepIs('spare')) === 'succeeded',
        );
        await page
            .locator('[data-run-logs]', {
                hasText: 'Told: Read the gate try 1',
            })
            .waitFor();
        check(
            'what followed read the step, the try and the words',
            (await page.locator('[data-run-logs]').innerText()).includes(
                `Told: Read the gate try 1: There is no note "${GATE}" here.`,
            ),
            (await page.locator('[data-run-logs]').innerText()).replace(
                /\s+/g,
                ' ',
            ),
        );
        check(
            'the canvas shows it apart',
            (await page
                .locator('[data-step="read"]')
                .getAttribute('data-step-status')) === 'errored',
        );
        await shot('path-taken.png');

        // ---- Put right: its usual way ----
        tinker(
            `$n = (new App\\Models\\Note\\Note(['title' => '${GATE}']))->ownedBy(${user}, ${user}); $n->save(); echo 'ok';`,
        );
        await page.locator('[data-run]').click();
        await page
            .locator(
                '[data-run-step-status="queued"], [data-run-step-status="running"], [data-run-step-status="pending"]',
            )
            .first()
            .waitFor()
            .catch(() => {});
        await soon(
            'a step that works goes its usual way, and the path is passed over',
            async () =>
                (await stepIs('read')) === 'succeeded' &&
                (await stepIs('ok')) === 'succeeded' &&
                (await stepIs('spare')) === 'skipped',
            undefined,
            { timeout: 20000 },
        );

        // ---- As published ----
        tinker(
            `${user}->notes()->where('title', '${GATE}')->delete(); echo 'ok';`,
        );
        await page.locator('[data-publish]').click();
        await page.locator('[data-publish]:disabled').waitFor();
        const published = tinker(
            `$w = ${workflow}; echo App\\Support\\Workflow\\Engine::start($w, $w->publishedVersion, ${user})->ref_id;`,
        );
        await page.goto(`${base}/workflows/${ref}?run=${published}`);
        await status
            .filter({ hasText: 'Succeeded' })
            .waitFor({ timeout: 30000 });
        await soon(
            'a published run shows which way it went',
            async () =>
                (await stepIs('read')) === 'errored' &&
                (await page.locator('[data-run-panel]').innerText()).includes(
                    'version',
                ),
            async () =>
                (await page.locator('[data-run-panel]').innerText())
                    .replace(/\s+/g, ' ')
                    .slice(0, 200),
        );
        await shot('path-published.png');

        // ---- Set back: the way and what was joined to it go ----
        await page.locator('[data-step="read"]').click();
        const more = page.locator('#step-on-error');
        await more.click();
        await page.locator('[data-pick-option="stop"]').click();
        await until(async () => (await redDot.count()) === 0);
        await saved(page);
        check(
            'set back to stop, the red dot and its lines are gone',
            (await redDot.count()) === 0 && (await redEdges.count()) === 0,
        );
        check('and being told of it with them', (await alert.count()) === 0);
        await until(() => pathsIn(kept()) === '');
        check(
            'and are gone from what is kept',
            pathsIn(kept()) === '' && !alertKept(),
            pathsIn(kept()),
        );

        // ---- A failure on the path ends the run ----
        await page.goto(`${base}/workflows/${nested}`);
        await page.locator('[data-step="first"]').waitFor();
        await page.locator('[data-run]').click();
        await ended('Failed');
        await soon(
            'a step failing on the path ends the run failed',
            async () =>
                (await stepIs('first')) === 'errored' &&
                (await stepIs('rescue')) === 'failed',
        );
        check(
            'and it can be retried from there',
            await page.locator('[data-again-failed]').isEnabled(),
        );
        await shot('path-nested.png');

        // ---- On a phone ----
        await page.goto('about:blank');
        await page.setViewportSize(PHONE);
        await page.goto(
            `${base}/workflows/${nested}?run=${tinker(`echo App\\Models\\Workflow\\Workflow::where('ref_id', '${nested}')->first()->runs()->latest('id')->first()->ref_id;`)}`,
        );
        await page.locator('[data-run-step="first"]').waitFor();
        await page.locator('[data-run-step="first"]').scrollIntoViewIfNeeded();
        await shot('path-phone.png');
    },
    { canvas: false },
);
