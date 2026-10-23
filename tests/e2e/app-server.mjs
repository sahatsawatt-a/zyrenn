// The app served by PHP-FPM's workers: five slow requests at once take five
// workers and finish together, and a quick one asked beside them is answered
// at once. Five, as a browser opens six connections to a site
// at most: the sixth is the quick one's. And the admins' Server page, which
// shows the workers and tries the same.
import { open, runBoard, tinker } from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';

await runBoard(
    '/dashboard',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const admin = (on) =>
            tinker(
                `App\\Models\\User::where('email', '${EMAIL}')->update(['is_admin' => ${on}]); echo 'ok';`,
            );

        // The page is the admins': this account is one while the suite runs
        const was = tinker(
            `echo App\\Models\\User::where('email', '${EMAIL}')->value('is_admin') ? 'true' : 'false';`,
        );
        admin('true');
        afterwards(() => admin(was));

        await open(page, `${base}/admin/server`);
        await soon(
            'the Server page says it is PHP-FPM, with workers',
            async () =>
                /PHP-FPM/.test(
                    await page.locator('[data-test="server-pool"]').innerText(),
                ) &&
                Number(
                    await page
                        .locator('[data-test="server-workers"]')
                        .innerText(),
                ) > 0,
        );

        // Timed in the page itself: six slow ones, then a quick one
        const timings = await page.evaluate(async () => {
            const timed = async (url) => {
                const began = performance.now();
                const answer = await (
                    await fetch(url, {
                        headers: { Accept: 'application/json' },
                    })
                ).json();

                return { ...answer, ms: performance.now() - began };
            };
            const began = performance.now();
            // Each its own address: a browser asks for one address one
            // request at a time, whatever the server can do
            const slow = Array.from({ length: 5 }, (_, at) =>
                timed(`/admin/server/slow?seconds=2&n=${at}`),
            );
            await new Promise((resolve) => setTimeout(resolve, 200));
            const quick = await timed('/admin/server/quick');
            const slowOnes = await Promise.all(slow);

            return {
                quick: quick.ms,
                quickWorker: quick.worker,
                slowWorkers: slowOnes.map((one) => one.worker),
                all: performance.now() - began,
            };
        });

        check(
            'a quick request beside five slow ones is answered at once',
            timings.quick < 1000,
            `${Math.round(timings.quick)} ms`,
        );
        check(
            'the five slow ones ran side by side, each on its own worker',
            timings.all < 3500 && new Set(timings.slowWorkers).size === 5,
            `${Math.round(timings.all)} ms, workers ${timings.slowWorkers.join(' ')}`,
        );
        check(
            'and the quick one had a worker of its own',
            !timings.slowWorkers.includes(timings.quickWorker),
        );

        // The same, from the page
        await page.locator('[data-test="server-try"]').click();
        await soon(
            'the page tries it too, and says the quick one did not wait',
            async () =>
                (await page
                    .locator('[data-test="server-answers"] li')
                    .count()) === 6 &&
                Number(
                    (
                        await page
                            .locator('[data-test="server-verdict"]')
                            .innerText()
                    ).match(/(\d+) ms/)?.[1] ?? 9999,
                ) < 1000,
            async () =>
                await page
                    .locator('[data-test="server-verdict"]')
                    .innerText()
                    .catch(() => 'no verdict'),
            { timeout: 10_000 },
        );
    },
    { canvas: false },
);
