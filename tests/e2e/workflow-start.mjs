// A new workflow starts with "Run by hand". A real trigger takes its place while
// it is untouched, so it doesn't sit in the flow for nothing. Once it is joined
// to a step it stays, and so does the Run button with it.
import { open, paletteStep, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e start ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

const made = (title, definition) =>
    tinker(
        `$u = ${user}; $w = (new App\\Models\\Workflow\\Workflow)->ownedBy($u, $u); $w->title = ${JSON.stringify(title)}; $w->definition = ${definition}; $w->save(); echo $w->ref_id;`,
    );
const BLANK = 'App\\Support\\Workflow\\Definition::blank()';
const blank = made(TITLE, BLANK);
const joined = made(
    `${TITLE} joined`,
    `(function () { $d = ${BLANK}; $d['nodes'][] = ['id' => 'next', 'key' => 'next', 'type' => 'data.set', 'position' => ['x' => 320, 'y' => 0], 'config' => []]; $d['edges'][] = ['id' => 'e', 'source' => $d['nodes'][0]['id'], 'sourceHandle' => 'out', 'target' => 'next', 'targetHandle' => 'in']; return App\\Support\\Workflow\\Definition::normalize($d); })()`,
);

const failed = await runBoard(
    '/workflows',
    async ({ page, check }) => {
        const base = new URL(page.url()).origin;
        const count = () => page.locator('.vue-flow__node').count();
        const hasRun = () => page.locator('[data-run]').count();

        await open(page, `${base}/workflows/${blank}`);
        await page.locator('.vue-flow__node').first().waitFor();
        await page
            .locator('[data-step-palette]')
            .getByText('Start a run')
            .first()
            .waitFor();
        check('the step list offers what starts a run', true);
        check(
            'a new workflow has its one start, and can be run',
            (await count()) === 1 && (await hasRun()) === 1,
        );

        await (await paletteStep(page, 'trigger.schedule')).click();
        await until(
            async () =>
                (await page.locator('.vue-flow__node').count()) === 1 &&
                (await page.locator('[data-run]').count()) === 0,
        );
        check(
            'a real trigger takes its place',
            (await count()) === 1 && (await hasRun()) === 0,
        );
        check(
            'and it is what stays',
            (await page.locator('.vue-flow__node').first().innerText())
                .toLowerCase()
                .includes('schedule'),
        );

        // What is kept, not only what is drawn
        const keptTypes = () =>
            tinker(
                `echo collect(App\\Models\\Workflow\\Workflow::where('ref_id', '${blank}')->first()->draft()['nodes'])->pluck('type')->implode(',');`,
            );
        const saved = await until(() => keptTypes() === 'trigger.schedule', {
            timeout: 15000,
        });
        check('it is saved that way', saved === true, keptTypes());
        await page.reload();
        await page.locator('.vue-flow__node').first().waitFor();
        check(
            'and a reload still shows only the new trigger',
            (await count()) === 1 && (await hasRun()) === 0,
        );

        // The starts and the step added for tables, the Drive and PDFs are offered
        for (const kind of ['trigger.table', 'trigger.drive', 'drive.pdf']) {
            check(
                `the step list offers ${kind}`,
                (await (await paletteStep(page, kind)).count()) === 1,
            );
        }

        await open(page, `${base}/workflows/${joined}`);
        await page.locator('.vue-flow__node').first().waitFor();
        await (await paletteStep(page, 'trigger.schedule')).click();
        await until(
            async () => (await page.locator('.vue-flow__node').count()) === 3,
        );
        check(
            'a start joined to a step stays',
            (await count()) === 3 && (await hasRun()) === 1,
        );
    },
    { width: 1400, height: 900, canvas: false },
);
tinker(
    `App\\Models\\Workflow\\Workflow::where('title', 'like', ${JSON.stringify(`${TITLE}%`)})->get()->each->forceDelete();`,
);
process.exit(failed ? 1 : 0);
