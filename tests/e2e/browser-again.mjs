// A run that failed offers its failed checks again, alone: a suite of a check
// that passes and one that doesn't, run once; "Run the failed check again"
// starts a quick run of just that one. The checks open a page of their own (a
// data: URL), so nothing reaches the internet.
import { open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now();
const email = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${email}')->first()`;
const page_ = encodeURIComponent(
    '<body style="font:20px system-ui;padding:40px"><h1>Here</h1></body>',
);
const HEARD = { timeout: 60000 };

await runBoard(
    '/checks',
    async ({ page, check, soon, afterwards }) => {
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const base = new URL(page.url()).origin;
        const title = `Again ${RUN}`;
        const steps = (see) =>
            `[['do' => 'open', 'url' => 'data:text/html,${page_}'], ['do' => 'see', 'target' => '${see}']]`;

        // One check that finds what it looks for, one that never will
        const ref = tinker(
            `$u = ${user}; $s = (new App\\Models\\Browser\\BrowserSuite(['title' => '${title}', 'checks' => [
                ['id' => 'finds', 'title' => 'Finds it', 'steps' => ${steps('Here')}],
                ['id' => 'misses', 'title' => 'Misses it', 'steps' => ${steps('Nowhere to be seen')}]]]))->ownedBy($u, $u); $s->save(); echo $s->ref_id;`.replace(
                /\n\s*/g,
                ' ',
            ),
        );

        afterwards(() =>
            tinker(
                `App\\Models\\Browser\\BrowserSuite::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${base}/checks`);
        await page
            .locator('[data-test="suite-row"]', { hasText: title })
            .click();
        await until(
            async () =>
                (await test('suite-title')
                    .inputValue()
                    .catch(() => '')) === title,
        );

        // Run once, as quickly as a test runs
        const first = tinker(
            `$s = App\\Models\\Browser\\BrowserSuite::where('ref_id', '${ref}')->first(); $r = App\\Support\\Browser\\SuiteRun::start($s, $s->creator, App\\Support\\Browser\\SuiteRun::settings('quick'), App\\Support\\Browser\\SuiteRun::TIMETABLE); App\\Jobs\\RunBrowserChecks::dispatch($r->id); echo $r->ref_id;`,
        );
        const row = page.locator(`[data-test="run-row"][data-run="${first}"]`);
        const runs = page.getByRole('tab', { name: /Runs/ });

        await soon(
            'the run is there under its runs',
            async () => {
                if (!(await row.isVisible())) {
                    await runs.click({ timeout: 2000 }).catch(() => {});
                }

                return row.isVisible();
            },
            '',
            HEARD,
        );
        await soon('opened, it is the run shown', async () => {
            await row.click({ timeout: 2000 }).catch(() => {});

            return (
                (await page
                    .locator('[data-test="check-run"]')
                    .getAttribute('data-run')
                    .catch(() => null)) === first
            );
        });
        await soon(
            'it fails on the one check that misses',
            async () =>
                (
                    (await test('check-run-headline').textContent()) ?? ''
                ).startsWith('Failed: 1 of 2'),
            async () => test('check-run-headline').textContent(),
            HEARD,
        );

        // The failed check alone, again
        const again = test('check-run-again');
        check(
            'a failed run offers its failed check again',
            (await again.textContent())?.trim() ===
                'Run the failed check again',
            await again.textContent(),
        );
        const [asked] = await Promise.all([
            page.waitForRequest(
                (request) =>
                    request.method() === 'POST' &&
                    new URL(request.url()).pathname.endsWith('/runs'),
            ),
            again.click(),
        ]);
        check(
            'it asks for that check alone, as a quick test',
            JSON.stringify(asked.postDataJSON().checks) === '["misses"]' &&
                asked.postDataJSON().speed === 'quick',
            JSON.stringify(asked.postDataJSON()),
        );
        await soon(
            'and the new run does just that one',
            async () => {
                const shown = await page
                    .locator('[data-test="check-run"]')
                    .getAttribute('data-run')
                    .catch(() => null);
                const headline =
                    (await test('check-run-headline').textContent()) ?? '';

                return (
                    shown !== first &&
                    headline.startsWith('Failed: the check did not') &&
                    (await test('check-result').count()) === 1
                );
            },
            async () => test('check-run-headline').textContent(),
            HEARD,
        );
    },
    { canvas: false },
);
