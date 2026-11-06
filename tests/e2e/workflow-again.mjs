// A failed run tried again from the run panel (#138): the box says what will
// happen before anything does, a retry keeps what was done and doesn't do it
// twice, the old run stays as it was, and a viewer is offered none of it.
import {
    SHOTS,
    deleteProject,
    reopen,
    runBoard,
    shareProject,
    signIn,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const PHONE = { width: 390, height: 844 };
const MADE = `made ${RUN}`;
const GATE = `gate ${RUN}`;

// start → make (writes a note, so it can be counted) → read (fails until the
// note it reads is there) → done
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
        node('make', 'note.create', { title: MADE }, 320, 'Write the note'),
        node('read', 'note.read', { note: GATE }, 640, 'Read the gate'),
        node('done', 'output.log', { message: 'for {{ trigger.name }}' }, 960),
    ],
    edges: [
        { id: 'e1', source: 'start', sourceHandle: 'out', target: 'make' },
        { id: 'e2', source: 'make', sourceHandle: 'out', target: 'read' },
        { id: 'e3', source: 'read', sourceHandle: 'out', target: 'done' },
    ],
};

await runBoard(
    '/workflows',
    async (ctx) => {
        const { page, check, soon, afterwards, browser } = ctx;
        const { base, project } = await shareProject(
            page,
            `Again ${RUN}`,
            MEMBER,
            'viewer',
        );
        afterwards(() => deleteProject(page, base, project));

        const owner = `App\\Models\\Project::where((new App\\Models\\Project)->getRouteKeyName(), '${project}')->first()`;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
        const ref = tinker(
            `$w = (new App\\Models\\Workflow\\Workflow)->ownedBy(${owner}, ${user}); $w->title = 'Again ${RUN}'; $w->definition = json_decode(base64_decode('${Buffer.from(JSON.stringify(definition)).toString('base64')}'), true); $w->save(); echo $w->ref_id;`,
        );
        const workflow = `App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first()`;
        const notesMade = () =>
            Number(
                tinker(
                    `echo ${owner}->notes()->where('title', '${MADE}')->count();`,
                ),
            );
        const runsMade = () =>
            Number(tinker(`echo ${workflow}->runs()->count();`));

        const status = page.locator('[data-run-status]');
        const stepIs = (key) =>
            page
                .locator(`[data-run-step="${key}"]`)
                .getAttribute('data-run-step-status');
        const ended = (word) =>
            status.filter({ hasText: word }).waitFor({ timeout: 30000 });
        const dialog = page.locator('[data-again-dialog]');
        const shot = (name, on = page) =>
            on.screenshot({ path: `${SHOTS}/${name}` });
        // The box fades in: read once it has finished, not through it
        const settled = () =>
            dialog.evaluate((el) =>
                Promise.all(
                    el
                        .getAnimations({ subtree: true })
                        .map((one) => one.finished),
                ),
            );

        await page.goto(`${base}/workflows/${ref}`);
        await page.locator('[data-step="read"]').waitFor();

        // ---- It fails ----
        await page.locator('[data-run]').click();
        await ended('Failed');
        await page.locator('[data-run-again]').waitFor();
        check('the note was written once before it failed', notesMade() === 1);
        check(
            'a failed run offers both ways, for someone who can edit',
            (await page.locator('[data-again-failed]').innerText()).includes(
                'Retry from the failed step',
            ) &&
                (await page.locator('[data-again-start]').innerText()).includes(
                    'Run again from the start',
                ),
        );
        await shot('again-failed.png');

        // Say a step sent something: only a real service could, so it is written down here
        tinker(
            `$s = ${workflow}->runs()->latest('id')->first()->steps()->where('node_key', 'make')->first(); App\\Models\\Workflow\\WorkflowDelivery::create(['workflow_node_run_id' => $s->id, 'service' => 'line', 'target' => 'test', 'status' => 'sent']); echo 'ok';`,
        );
        await reopen(page);
        await page.locator('[data-runs-toggle]').click();
        await page.locator('[data-history-run]').first().click();
        await page.locator('[data-run-again]').waitFor();

        // ---- The box says first, and nothing starts until it is answered ----
        const before = runsMade();
        await page.locator('[data-again-start]').click();
        await dialog.waitFor();
        const fromStart = (await dialog.innerText()).replace(/\s+/g, ' ');
        check(
            'from the start says everything is done again',
            fromStart.includes('Every step does its work again') &&
                fromStart.includes('same trigger data') &&
                fromStart.includes('This run stays as it is'),
            fromStart,
        );
        await settled();
        await shot('again-dialog-start.png');
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await dialog.waitFor({ state: 'detached' });

        await page.locator('[data-again-failed]').click();
        await dialog.waitFor();
        const retryText = (await dialog.innerText()).replace(/\s+/g, ' ');
        check(
            'a retry names what runs, what is kept, and what is not sent again',
            retryText.includes('Runs again: Read the gate') &&
                retryText.includes(
                    'Kept as they were, not run again: Write the note',
                ) &&
                retryText.includes(
                    'Already sent, and not sent again: Write the note',
                ),
            retryText,
        );
        await settled();
        await shot('again-dialog-retry.png');
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await dialog.waitFor({ state: 'detached' });
        check('cancelling starts nothing', runsMade() === before);

        // ---- Still broken: it fails again, without doing the kept step again ----
        await page.locator('[data-again-failed]').click();
        await dialog.locator('[data-again-go]').click();
        await page.locator('[data-run-again-of]').waitFor();
        await ended('Failed');
        check(
            'a retry that still fails wrote no second note',
            notesMade() === 1,
        );
        check(
            'it marks what it kept, and names where it came from',
            (await page
                .locator('[data-run-step="make"]')
                .getAttribute('data-run-step-kept')) !== null &&
                (
                    await page.locator('[data-run-step="make"]').innerText()
                ).includes('Kept from the run before') &&
                (
                    await page.locator('[data-run-again-of]').innerText()
                ).includes('from the failed step'),
        );

        // ---- Put right, retried: it ends, still with one note ----
        tinker(
            `$n = (new App\\Models\\Note\\Note(['title' => '${GATE}']))->ownedBy(${owner}, ${user}); $n->save(); echo 'ok';`,
        );
        await page.locator('[data-run-again]').waitFor();
        await page.locator('[data-again-failed]').click();
        await dialog.locator('[data-again-go]').click();
        await ended('Succeeded');
        await soon(
            'the retry ran what was left, down to the last step',
            async () => (await stepIs('done')) === 'succeeded',
        );
        check(
            'the kept step did not run again: still one note',
            notesMade() === 1,
            `${notesMade()} notes`,
        );
        check(
            'a run that succeeded offers no more trying',
            (await page.locator('[data-run-again]').count()) === 0,
        );
        await page.locator('[data-run-step="make"]').click();
        await shot('again-succeeded.png');
        await page.locator('[data-run-step="make"]').click();

        // ---- The run it came from is as it was, and says what came of it ----
        const secondRetry = tinker(
            `echo ${workflow}->runs()->latest('id')->first()->ref_id;`,
        );
        await page.locator('[data-run-again-of-link]').click();
        await page.locator('[data-run-tries]').waitFor();
        await soon(
            'the run before still says it failed, and that it was tried again',
            async () =>
                (await status.innerText()).includes('Failed') &&
                (await page
                    .locator(`[data-run-tried="${secondRetry}"]`)
                    .innerText()) === 'succeeded',
        );
        check(
            'a retry of it is refused now, saying why',
            await page.locator('[data-again-failed]').isDisabled(),
        );
        check(
            'in words',
            (await page.locator('[data-run-again-why]').innerText()).includes(
                'already came right',
            ),
            await page.locator('[data-run-again-why]').innerText(),
        );
        await shot('again-old-run.png');

        // ---- From the start: the note is written again, as it said ----
        await page.locator('[data-again-start]').click();
        await dialog.locator('[data-again-go]').click();
        await page.locator('[data-run-again-of]').waitFor();
        await ended('Succeeded');
        await until(() => notesMade() === 2);
        check(
            'from the start does every step again: a second note',
            notesMade() === 2,
            `${notesMade()} notes`,
        );
        check(
            'and keeps nothing',
            (await page
                .locator('[data-run-step="make"]')
                .getAttribute('data-run-step-kept')) === null,
        );

        await page.getByRole('button', { name: 'History' }).click();
        const history = await page.locator('[data-run-panel]').innerText();
        check(
            'the history says which were tried again',
            history.includes('retried') && history.includes('run again'),
            history.replace(/\s+/g, ' ').slice(0, 300),
        );
        await shot('again-history.png');

        // ---- On a phone ----
        const failed = tinker(
            `echo ${workflow}->runs()->where('status', 'failed')->orderBy('id')->first()->ref_id;`,
        );
        // A failed run with both ways open: its own run, and the note taken away
        tinker(
            `${owner}->notes()->where('title', '${GATE}')->first()->delete(); echo 'ok';`,
        );
        await page.goto('about:blank');
        await page.setViewportSize(PHONE);
        await page.goto(`${base}/workflows/${ref}?run=${failed}`);
        await page.locator('[data-run-again]').waitFor();
        await page.locator('[data-run-again]').scrollIntoViewIfNeeded();
        await shot('again-phone-old-run.png');
        await page.locator('[data-again-start]').click();
        await dialog.waitFor();
        const box = await dialog.boundingBox();
        check(
            'the box fits a phone',
            box &&
                box.x >= 0 &&
                box.x + box.width <= PHONE.width &&
                box.y + box.height <= PHONE.height,
            JSON.stringify(box),
        );
        await settled();
        await shot('again-phone-dialog-start.png');
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await dialog.waitFor({ state: 'detached' });

        // ---- A viewer sees how it went, and isn't offered it ----
        await page.setViewportSize({ width: 1500, height: 950 });
        const { context, page: them } = await signIn(
            browser,
            base,
            MEMBER,
            'password',
            `/workflows/${ref}?run=${failed}`,
        );
        afterwards(() => context.close());
        await them.locator('[data-run-status]').waitFor();
        await them.locator('[data-run-tries]').waitFor();
        check(
            'a viewer sees it failed and was tried again, with nothing to press',
            (await them.locator('[data-run-status]').innerText()).includes(
                'Failed',
            ) && (await them.locator('[data-run-again]').count()) === 0,
        );
        const refused = await them.evaluate(async (run) => {
            const token = decodeURIComponent(
                document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
            );
            const response = await fetch(`/workflow-runs/${run}/again`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': token,
                },
                body: JSON.stringify({ from: 'start' }),
            });

            return response.status;
        }, failed);
        check(
            'and is refused if they ask anyway',
            refused === 403,
            String(refused),
        );
        await shot('again-viewer.png', them);
    },
    { canvas: false },
);
