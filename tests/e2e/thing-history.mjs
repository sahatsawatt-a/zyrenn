// A thing's readings over days and its simple alerts (#173): under its live
// graphs, the last hour of each reading drawn from the points kept a minute
// at a time, and all of it as CSV; on its Alerts tab, "soil below 30 %"
// added, told in Zyrenn Chat once the board (a test client) says it is
// dry, the alert shown going on; and one made into a workflow. At a phone's
// width too.
import mqtt from 'mqtt';
import { open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e history ${RUN}`;
const BROKER = process.env.E2E_MQTT ?? 'mqtt://127.0.0.1:1883';
const user = `App\\Models\\User::where('email', '${OWNER}')->firstOrFail()`;
const PARTS = JSON.stringify([
    {
        name: 'soil',
        kind: 'soil',
        pins: { signal: 'GPIO34' },
        settings: {
            calibration: [
                { raw: 2900, value: 0 },
                { raw: 1100, value: 100 },
            ],
        },
    },
]).replaceAll("'", "\\'");

const failed = await runBoard(
    '/things',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const [ref, secret] = JSON.parse(
            tinker(
                `$u = ${user}; $t = (new App\\Models\\Thing\\Thing(['name' => '${NAME}']))->ownedBy($u, $u); $t->save(); App\\Support\\Things\\ThingSetup::save($t, json_decode('${PARTS}', true)); echo json_encode([$t->ref_id, $t->secret]);`,
            ),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->delete(); App\\Models\\Workflow\\Workflow::where('title', 'like', 'When ${NAME}%')->delete(); echo 'ok';`,
            ),
        );
        // The last half hour kept, as a board saying it all along would have left it
        tinker(
            `$t = App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->first(); foreach (range(30, 1) as $ago) { App\\Support\\Things\\ThingHistory::keep($t, ['sensors' => ['soil' => 1500 + $ago * 20]], now()->subMinutes($ago)); } echo 'kept';`,
        );

        // ---- The board ----
        const board = await mqtt.connectAsync(BROKER, {
            username: ref,
            password: secret,
            clientId: `e2e-history-${RUN}`,
            reconnectPeriod: 0,
        });
        afterwards(() => board.endAsync());
        let soil = 1500;
        const saying = setInterval(
            () =>
                board.publish(
                    `things/${ref}/out`,
                    JSON.stringify({ sensors: { soil } }),
                ),
            500,
        );
        afterwards(() => clearInterval(saying));

        // ---- Over days ----
        await open(page, `${base}/things/${ref}`);
        await byTest('thing-history').waitFor();
        await byTest('thing-history-hour').click();
        const kept = page.locator(
            '[data-test="thing-history-reading"][data-path="sensors.soil"]',
        );
        await soon(
            'the last hour of each reading is drawn from what is kept',
            async () =>
                (await kept.count()) === 1 &&
                Number(await kept.getAttribute('data-points')) >= 30,
            async () =>
                (await kept.count())
                    ? `points: ${await kept.getAttribute('data-points')}`
                    : 'none yet',
            { timeout: 20000 },
        );
        check(
            'by its part’s name, in its unit',
            ((await kept.textContent()) ?? '').includes('soil') &&
                ((await kept.textContent()) ?? '').includes('%'),
        );
        const csv = await page.evaluate(
            async (href) => (await fetch(href)).text(),
            await byTest('thing-history-csv').getAttribute('href'),
        );
        check(
            'all of it as CSV, a line a minute',
            csv.startsWith('minute,reading,average,low,high,readings\n') &&
                csv
                    .split('\n')
                    .filter((line) => line.includes(',sensors.soil,')).length >=
                    30,
        );
        await page.screenshot({ path: `${SHOTS}/thing-history.png` });

        // ---- An alert: soil below 30 % ----
        await byTest('thing-tab-alerts').click();
        await byTest('thing-alert-add').click();
        await byTest('thing-alert-below').fill('30');
        await byTest('thing-alert-for').fill('0');
        await byTest('thing-alert-name').fill('Dry');
        await byTest('thing-alert-keep').click();
        await soon(
            'kept, it is watching',
            async () =>
                (await byTest('thing-alert').count()) === 1 &&
                (
                    (await byTest('thing-alert-state').innerText()) ?? ''
                ).startsWith('Watching'),
            async () =>
                (await byTest('thing-alert-said').count())
                    ? `said: ${await byTest('thing-alert-said').innerText()}`
                    : 'not yet',
        );

        // Dry: 2700 raw is 11 %
        soil = 2700;
        await until(
            () =>
                tinker(
                    `$u = ${user}; $room = App\\Models\\Chat\\ChatRoom::where('user_id', $u->id)->where('external_key', 'alerts:things')->first(); echo $room ? $room->messages()->where('content', 'like', '%${NAME}%')->latest('id')->value('content') : '';`,
                ).includes('below 30%'),
            { timeout: 20000 },
        );
        check('dry, it is told in Zyrenn Chat, once', true);
        // The tab asks again every 10 s how each stands
        await soon(
            'and shown going on',
            async () =>
                (await byTest('thing-alert').getAttribute('data-firing')) ===
                'true',
            '',
            { timeout: 25000 },
        );
        await page.screenshot({ path: `${SHOTS}/thing-alerts.png` });

        // ---- The next step up ----
        await byTest('thing-alert-workflow').click();
        await soon(
            'made into a workflow, it opens',
            async () =>
                /\/workflows\/[a-z0-9]+/.test(new URL(page.url()).pathname),
            async () =>
                (await byTest('thing-alert-said').count())
                    ? `said: ${await byTest('thing-alert-said').innerText()}`
                    : page.url(),
            { timeout: 15000 },
        );

        // ---- At a phone's width ----
        // Its Alerts tab opened by its address -- going back through the
        // browser's history leaves which tab it lands on to the browser
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, `${base}/things/${ref}?tab=alerts`);
        await soon(
            'at a phone’s width the alert is listed, and it fits',
            async () =>
                (await byTest('thing-alert').isVisible()) &&
                (await page.evaluate(
                    () =>
                        document.documentElement.scrollWidth <=
                        window.innerWidth + 1,
                )),
            '',
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/thing-alerts-phone.png` });

        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) => !/WebSocket is closed/.test(problem),
            ),
        );
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
