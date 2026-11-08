// A thing's controls and readings (#172): on its Live tab each output its
// own control -- a relay's On, a servo's slider -- moved for the time
// chosen and capped by its part, and a big Stop all, each reaching the
// board (a test client); Tell it folded away; each reading by its part's
// name and unit, a soil sensor's made real by its calibration with the
// raw reading small beside it; and on Wired to it, Set from now fills a
// calibration point from what it says now. At a phone's width too.
import mqtt from 'mqtt';
import { open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e controls ${RUN}`;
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
    { name: 'a', kind: 'servo', pins: { signal: 'GPIO13' } },
    {
        name: 'relay',
        kind: 'relay',
        pins: { signal: 'GPIO26' },
        settings: { most_on: 2 },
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
                `App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );

        // ---- The board: its soil reading, and what it is told ----
        const board = await mqtt.connectAsync(BROKER, {
            username: ref,
            password: secret,
            clientId: `e2e-controls-${RUN}`,
            reconnectPeriod: 0,
        });
        afterwards(() => board.endAsync());
        const told = [];
        await board.subscribeAsync(`things/${ref}/in`);
        board.on('message', (_topic, payload) =>
            told.push(JSON.parse(payload.toString())),
        );
        let soil = 2450;
        const saying = setInterval(
            () =>
                board.publish(
                    `things/${ref}/out`,
                    JSON.stringify({ sensors: { soil }, joints: { a: 90 } }),
                ),
            250,
        );
        afterwards(() => clearInterval(saying));
        const heard = (want) =>
            told.some(
                (message) => JSON.stringify(message) === JSON.stringify(want),
            );

        await open(page, `${base}/things/${ref}`);
        const tile = page.locator(
            '[data-test="thing-reading"][data-path="sensors.soil"]',
        );

        // ---- Its readings, named and made real ----
        await soon(
            'a soil reading shows by its part’s name, made real: 2450 is 25%',
            async () =>
                (await tile.count()) === 1 &&
                (await tile
                    .locator('[data-test="thing-reading-name"]')
                    .innerText()) === 'soil' &&
                (await tile
                    .locator('[data-test="thing-reading-value"]')
                    .innerText()) === '25%',
            async () =>
                (await tile.count()) ? await tile.innerText() : 'no tile yet',
            { timeout: 20000 },
        );
        check(
            'its raw reading small beside it',
            (await tile
                .locator('[data-test="thing-reading-raw"]')
                .innerText()) === 'raw 2450',
        );
        check(
            'Tell it, the JSON box, is folded away under the controls',
            (await byTest('thing-tell').count()) === 1 &&
                !(await byTest('thing-send-text').isVisible()),
        );

        // ---- A relay: on for a while, capped by its part ----
        const relay = page.locator(
            '[data-test="thing-control"][data-name="relay"]',
        );
        await byTest('thing-control-for').click();
        await page.getByRole('option', { name: '10 s', exact: true }).click();
        await relay.locator('[data-test="thing-control-on"]').click();
        // On for 2 s at most: looked at straight away
        await soon(
            'the control says it is on, for its time',
            async () =>
                (await relay
                    .locator('[data-test="thing-control-value"]')
                    .innerText()) === 'On',
        );
        await soon(
            'On reaches the board for its own longest, 2 s, not the 10 asked',
            async () => heard({ set: { relay: 1 }, for: 2 }),
            async () => JSON.stringify(told),
        );

        // ---- A servo's slider ----
        await page
            .locator(
                '[data-test="thing-control"][data-name="a"] [data-test="thing-control-slider"]',
            )
            .fill('135');
        await soon(
            'a servo’s slider moves it there',
            async () => heard({ set: { a: 135 }, for: 3 }),
            async () => JSON.stringify(told),
        );

        // ---- Stop all ----
        await byTest('thing-stop-all').click();
        await soon(
            'Stop all reaches the board',
            async () => heard({ stop: true }),
            async () => JSON.stringify(told),
        );
        await page.screenshot({ path: `${SHOTS}/thing-controls.png` });

        // ---- Set from now, on Wired to it ----
        soil = 3010;
        await until(
            () =>
                tinker(
                    `echo App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->first()->last_message['sensors']['soil'] ?? '';`,
                ) === '3010',
            { timeout: 15000 },
        );
        await byTest('thing-tab-wired').click();
        await page
            .locator('[data-test="thing-part"][data-name="soil"] button')
            .first()
            .click();
        await byTest('thing-part-expert').click();
        await byTest('thing-part-from-now-0').click();
        await soon(
            'Set from now fills a calibration point from what it says now',
            async () =>
                (await byTest('thing-part-raw-0').inputValue()) === '3010',
            async () =>
                (await byTest('thing-part-from-now-said').count())
                    ? await byTest('thing-part-from-now-said').innerText()
                    : 'nothing said',
        );

        // ---- At a phone's width ----
        await byTest('thing-tab-live')
            .click()
            .catch(() => {});
        await page.setViewportSize({ width: 390, height: 844 });
        await soon(
            'at a phone’s width it fits',
            async () =>
                await page.evaluate(
                    () =>
                        document.documentElement.scrollWidth <=
                        window.innerWidth + 1,
                ),
        );
        await page.screenshot({ path: `${SHOTS}/thing-controls-phone.png` });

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
