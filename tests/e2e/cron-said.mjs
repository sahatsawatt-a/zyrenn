// A workflow's schedule read back in words, with its next three runs in its
// own time zone: a line of one's own said ("Every 15 minutes, weekdays"),
// changed and said again, a line that isn't one said at once -- and on a
// phone. Makes a workflow for E2E_EMAIL, and takes it away again.
import { runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `e2e schedule ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const definition = JSON.stringify({
    nodes: [
        {
            id: 'a1',
            key: 'when',
            type: 'trigger.schedule',
            position: { x: 0, y: 0 },
            config: { cron: '*/15 * * * 1-5', timezone: 'Asia/Bangkok' },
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
    await page.locator('[data-step="when"]').click();
    const settings = page.locator('[data-step-settings]');
    await settings.waitFor();

    return settings;
};

await runBoard(
    '/workflows',
    async ({ page, check, soon }) => {
        const settings = await opened(page);
        const words = settings.locator('[data-test="cron-words"]');
        const next = settings.locator('[data-test="cron-next"]');
        const line = settings.getByLabel('Cron line');

        await soon(
            'its own line is read back in words, with its next three runs in its zone',
            async () =>
                (await words.innerText().catch(() => '')) ===
                    'Every 15 minutes, weekdays' &&
                (await next.innerText()).split('·').length === 3 &&
                (await next.innerText()).includes('Asia/Bangkok'),
            async () =>
                `${await words.innerText().catch(() => '')} | ${await next.innerText().catch(() => '')}`,
        );

        await line.fill('every day at nine');
        await soon(
            'a line that isn’t one is said at once, in red, with no runs',
            async () =>
                (await words.innerText()).startsWith('Not a schedule yet') &&
                (await next.count()) === 0 &&
                (
                    await settings
                        .locator('[data-test="cron-said"]')
                        .getAttribute('class')
                ).includes('text-destructive'),
            () => words.innerText(),
        );

        await line.fill('15 8,17 * * 1,5');
        await soon(
            'changed, it is said again',
            async () =>
                (await words.innerText()) ===
                    'Mondays and Fridays at 8:15 and 17:15' &&
                (await next.count()) === 1,
            () => words.innerText(),
        );
        check(
            'its next runs are on Mondays and Fridays',
            /^Next: (Mon|Fri) /.test(await next.innerText()) &&
                !/Tue|Wed|Thu|Sat|Sun/.test(await next.innerText()),
            await next.innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/cron-said.png` });
    },
    { canvas: false },
);

await runBoard(
    `/workflows/${ref}`,
    async ({ page, check, soon, afterwards }) => {
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${TITLE}')->delete(); echo 'ok';`,
            ),
        );
        const settings = await opened(page);
        // (a phone's page opens cold and slower: a longer wait)
        await soon(
            'on a phone it is said too',
            async () =>
                (await settings.locator('[data-test="cron-words"]').count()) ===
                1,
            undefined,
            { timeout: 15000 },
        );
        const right = await settings
            .locator('[data-test="cron-said"]')
            .evaluate((el) => el.getBoundingClientRect().right);
        check('and fits the screen', right <= 390, `${right}`);
        await page.screenshot({ path: `${SHOTS}/cron-said-phone.png` });
    },
    { canvas: false, width: 390, height: 844 },
);
