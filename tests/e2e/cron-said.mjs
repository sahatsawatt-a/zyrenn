// A workflow's schedule read back in words, with its next three runs in its
// own time zone: a line of one's own said ("Every 15 minutes, weekdays"),
// changed and said again, a line that isn't one said at once -- and on a
// phone. Makes a workflow for E2E_EMAIL, and takes it away again.
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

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

/** One of a dropdown's choices, picked as a person does: opened, then clicked. */
const choose = async (page, trigger, label) => {
    await trigger.click();
    await page.getByRole('option', { name: label, exact: true }).click();
};

const opened = async (page) => {
    const base = new URL(page.url()).origin;
    // (open: a page cut off by the network changing is asked for again)
    await open(page, `${base}/workflows/${ref}`);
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

        // ---------------------------- picked, not written: what it is now
        const pick = settings.locator('[data-test="cron-pick"]');
        const day = (n) =>
            pick.locator(`[data-test="cron-day"][data-day="${n}"]`);
        const pressed = async () =>
            pick
                .locator('[data-test="cron-day"][aria-pressed="true"]')
                .evaluateAll((all) => all.map((one) => one.dataset.day));
        check(
            'its own line is shown as choices: every 15 minutes, Monday to Friday',
            (await pick.locator('[data-test="cron-often"]').innerText()) ===
                'Every few minutes' &&
                (await pick.locator('[data-test="cron-every"]').innerText()) ===
                    '15' &&
                JSON.stringify(await pressed()) ===
                    JSON.stringify(['1', '2', '3', '4', '5']),
            JSON.stringify(await pressed()),
        );
        check('and its cron line is folded away', !(await line.isVisible()));

        // Picked: some days of the week, two of them, at a time
        await choose(
            page,
            pick.locator('[data-test="cron-often"]'),
            'On some days of the week',
        );
        for (const n of [2, 3, 4]) {
            await day(n).click();
            await soon(
                `${n} taken off`,
                async () => !(await pressed()).includes(String(n)),
            );
        }
        await choose(page, pick.locator('[data-test="cron-hour"]'), '8');
        await choose(page, pick.locator('[data-test="cron-at-minute"]'), ':15');
        await soon(
            'picked -- Mondays and Fridays at 8:15 -- it is written for you, and said',
            async () =>
                (await words.innerText()) === 'Mondays and Fridays at 8:15' &&
                tinker(
                    `echo App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first()->definition['nodes'][0]['config']['cron'];`,
                ) === '15 8 * * 1,5',
            () => words.innerText(),
            { timeout: 15000 },
        );

        // ------------------------------ the line itself, for what can't be picked
        await settings.locator('[data-test="cron-line"] summary').click();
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

        // (as JSON: a schedule of several times is several lines)
        const saved = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first()->definition['nodes'][0]['config']['cron']);`,
                ),
            );
        const parts = settings.locator('[data-test="cron-parts"]');
        const ticks = (part) =>
            parts
                .locator(
                    `[data-part="${part}"] [data-test="cron-part-value"][aria-pressed="true"]`,
                )
                .evaluateAll((all) => all.map((one) => one.dataset.value));

        await line.fill('15 8,17 * * 1,5');
        await soon(
            'what the simple choices can’t say is said, and shown part by part',
            async () =>
                (await words.innerText()) ===
                    'Mondays and Fridays at 8:15 and 17:15' &&
                (await parts.isVisible()) &&
                JSON.stringify(await ticks('hour')) === '["8","17"]' &&
                JSON.stringify(await ticks('weekday')) === '["1","5"]' &&
                JSON.stringify(await ticks('minute')) === '["15"]',
            async () =>
                `${await words.innerText()} | hours ${JSON.stringify(await ticks('hour'))}`,
        );
        check(
            'its next runs are on Mondays and Fridays',
            /^Next: (Mon|Fri) /.test(await next.innerText()) &&
                !/Tue|Wed|Thu|Sat|Sun/.test(await next.innerText()),
            await next.innerText(),
        );

        // Picked part by part: noon ticked too
        await parts
            .locator(
                '[data-part="hour"] [data-test="cron-part-value"][data-value="12"]',
            )
            .click();
        await soon(
            'a part ticked is written for you',
            async () => saved() === '15 8,12,17 * * 1,5',
            saved,
            { timeout: 15000 },
        );

        // A line not even the parts can say stays a line, open, to write
        await line.fill('0-30/5 9 * * *');
        await soon(
            'a line not even the parts can say stays a line',
            async () =>
                (await parts.count()) === 0 &&
                (await settings
                    .locator('[data-test="cron-pick-instead"]')
                    .isVisible()),
        );
        await soon(
            'and it is said in plain words, with its own next runs',
            async () =>
                (await words.innerText()) === 'Every 5 minutes, 9:00–9:30' &&
                (await next.innerText()).includes('9:05'),
            async () =>
                `${await words.innerText()} | ${await next.innerText()}`,
        );
        // ------------------------------------- several times in one schedule
        const rows = settings.locator('[data-test="cron-time-row"]');
        await settings.locator('[data-test="cron-time-add"]').click();
        await soon(
            'another time is added, a row of its own',
            async () => (await rows.count()) === 2,
        );
        await choose(
            page,
            rows.nth(1).locator('[data-test="cron-hour"]'),
            '17',
        );
        await choose(
            page,
            rows.nth(1).locator('[data-test="cron-at-minute"]'),
            ':30',
        );
        await soon(
            'set to 17:30, both are said and kept, a line each',
            async () =>
                (await words.innerText()) ===
                    'Every 5 minutes, 9:00–9:30 · Every day at 17:30' &&
                saved() === '0-30/5 9 * * *\n30 17 * * *',
            async () =>
                `${await words.innerText()} | ${JSON.stringify(saved())}`,
            { timeout: 15000 },
        );
        check(
            'its next runs are of both, the soonest first',
            /9:00 ·.*9:05/.test(await next.innerText()) ||
                /17:30/.test(await next.innerText()),
            await next.innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/cron-said-two.png` });
        await rows.nth(1).locator('[data-test="cron-time-remove"]').click();
        await soon(
            'taken away again, one time is left',
            async () =>
                (await rows.count()) === 1 && saved() === '0-30/5 9 * * *',
            saved,
            { timeout: 15000 },
        );

        // ------------------------------------------- once, on a date
        await settings.locator('[data-test="cron-time-add"]').click();
        await soon(
            'a second time again',
            async () => (await rows.count()) === 2,
        );
        await choose(
            page,
            rows.nth(1).locator('[data-test="cron-often"]'),
            'Once, on a date',
        );
        await soon(
            'once, on a date: said with its date and year, and kept apart from cron',
            async () =>
                /· Once, \w{3} \d{1,2} \w{3} \d{4} at 9:00$/.test(
                    await words.innerText(),
                ) && /\n@once \d{4}-\d{2}-\d{2}T09:00$/.test(saved()),
            async () =>
                `${await words.innerText()} | ${JSON.stringify(saved())}`,
            { timeout: 15000 },
        );
        check(
            'with the app’s calendar for its date',
            (await rows.nth(1).locator('[data-test="cron-on"]').count()) === 1,
        );
        await rows.nth(1).locator('[data-test="cron-time-remove"]').click();
        await soon(
            'and taken away again',
            async () => (await rows.count()) === 1,
        );

        await page.screenshot({ path: `${SHOTS}/cron-said.png` });

        // ------------------------------------- a time once that was missed
        // An hour ago, and not run (the machine asleep, say): said so, as
        // the workflow's own step, which is still caught up within a day
        tinker(
            `$w = App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first(); $d = $w->definition; $d['nodes'][0]['config']['cron'] = '@once '.now('Asia/Bangkok')->subHour()->format('Y-m-d\\TH:i'); $w->forceFill(['definition' => $d])->save(); echo 'ok';`,
        );
        const again = await opened(page);
        await soon(
            'a time once that has passed and not run is said to be missed, to run as soon as it can',
            async () =>
                (
                    await again
                        .locator('[data-test="cron-words"]')
                        .innerText()
                        .catch(() => '')
                ).endsWith(': missed so far, runs as soon as it can'),
            () =>
                again
                    .locator('[data-test="cron-words"]')
                    .innerText()
                    .catch(() => ''),
            { timeout: 15000 },
        );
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
        // Back to the line it started with: what the desktop's checks left
        // (a line not even the parts can say) is theirs
        tinker(
            `$w = App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first(); $d = $w->definition; $d['nodes'][0]['config']['cron'] = '*/15 * * * 1-5'; $w->forceFill(['definition' => $d])->save(); echo 'ok';`,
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
        // Its choices, part by part too, fit a phone
        await choose(
            page,
            settings.locator('[data-test="cron-often"]'),
            'Pick each part (any schedule)',
        );
        await settings.locator('[data-test="cron-parts"]').waitFor();
        const widest = await settings
            .locator('[data-test="cron-pick"]')
            .evaluate((el) =>
                Math.max(
                    ...[el, ...el.querySelectorAll('*')].map(
                        (one) => one.getBoundingClientRect().right,
                    ),
                ),
            );
        check(
            'and its choices fit it, part by part',
            widest <= 390,
            `${widest}`,
        );
        await page.screenshot({ path: `${SHOTS}/cron-said-phone.png` });
    },
    { canvas: false, width: 390, height: 844 },
);
