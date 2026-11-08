// A thing's guided part tests (#171), on its Wired to it tab: a knob's
// test says to turn it end to end and passes once it has been; a relay's
// asks first, then the board does its own test (a test client plays the
// sketch Zyrenn makes: told {"test": "relay"}, it says "testing", moves,
// says "tested") and it passes, rested after; a test that sees nothing
// fails with its likely cause; each part's last result shown. At a phone's
// width too.
import mqtt from 'mqtt';
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e tests ${RUN}`;
const BROKER = process.env.E2E_MQTT ?? 'mqtt://127.0.0.1:1883';
const user = `App\\Models\\User::where('email', '${OWNER}')->firstOrFail()`;
const PARTS = JSON.stringify([
    { name: 'knob', kind: 'analog', pins: { signal: 'GPIO35' } },
    { name: 'relay', kind: 'relay', pins: { signal: 'GPIO26' } },
    {
        name: 'air',
        kind: 'dht22',
        pins: { data: 'GPIO4' },
        settings: { module: true },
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

        // ---- The board: says its knob's reading, and does its own tests ----
        const board = await mqtt.connectAsync(BROKER, {
            username: ref,
            password: secret,
            clientId: `e2e-tests-${RUN}`,
            reconnectPeriod: 0,
        });
        afterwards(() => board.endAsync());
        const out = (message) =>
            board.publish(`things/${ref}/out`, JSON.stringify(message));
        const told = [];
        let knob = 1800;
        let relay = 0;
        await board.subscribeAsync(`things/${ref}/in`);
        board.on('message', (_topic, payload) => {
            const message = JSON.parse(payload.toString());
            told.push(message);

            if (message.test === 'relay') {
                out({ event: 'testing', part: 'relay' });
                relay = 1;
                setTimeout(() => {
                    relay = 0;
                    out({ event: 'tested', part: 'relay' });
                }, 2000);
            }

            if (message.stop) {
                relay = 0;
            }
        });
        const saying = setInterval(
            () => out({ sensors: { knob }, joints: { relay } }),
            250,
        );
        afterwards(() => clearInterval(saying));

        await open(page, `${base}/things/${ref}?tab=wired`);
        await byTest('thing-tests').waitFor();
        const row = (name) =>
            page.locator(`[data-test="thing-test"][data-name="${name}"]`);
        await soon(
            'each part is listed, not tested yet, with what its test asks',
            async () =>
                (await row('knob').getAttribute('data-state')) === 'none' &&
                ((await row('knob').textContent()) ?? '').includes(
                    'Turn it to one end',
                ),
            '',
            { timeout: 20000 },
        );

        // ---- A knob: turned end to end ----
        await row('knob').locator('[data-test="thing-test-one"]').click();
        await soon(
            'its test says what to do, and how long is left',
            async () =>
                ((await byTest('thing-test-say').textContent()) ?? '').includes(
                    'Turn it to one end',
                ) && /\d+ s/.test(await byTest('thing-test-left').innerText()),
        );
        await page.screenshot({ path: `${SHOTS}/thing-tests-running.png` });
        knob = 90;
        await soon(
            'what it has seen shows as it is turned',
            async () =>
                (
                    (await byTest('thing-test-running').textContent()) ?? ''
                ).includes('lowest 90'),
            '',
            { timeout: 10000 },
        );
        knob = 4050;
        await soon(
            'turned end to end, it passes',
            async () =>
                (await row('knob').getAttribute('data-state')) === 'passed',
            async () => (await row('knob').textContent()) ?? '',
            { timeout: 20000 },
        );
        check(
            'and says how far it went',
            /It went from \d+ to \d+\./.test(
                (await row('knob').textContent()) ?? '',
            ),
        );

        // ---- A relay: asked first, then the board's own test ----
        await row('relay').locator('[data-test="thing-test-one"]').click();
        await byTest('thing-test-ready').click();
        await soon(
            'the board does its own test of the relay, and it passes',
            async () =>
                (await row('relay').getAttribute('data-state')) === 'passed',
            async () =>
                `told: ${JSON.stringify(told)} | ${(await row('relay').textContent()) ?? ''}`,
            { timeout: 20000 },
        );
        check(
            'told to test it, then to rest after',
            told.some((message) => message.test === 'relay') &&
                told.some((message) => message.stop === true),
        );

        // ---- A sensor that says nothing: failed, with its likely cause ----
        await row('air').locator('[data-test="thing-test-one"]').click();
        await soon(
            'a DHT22 that gives no reading fails, saying why',
            async () =>
                (await row('air').getAttribute('data-state')) === 'failed' &&
                ((await row('air').textContent()) ?? '').includes(
                    'No reading from it',
                ),
            async () => (await row('air').textContent()) ?? '',
            { timeout: 25000 },
        );
        await page.screenshot({ path: `${SHOTS}/thing-tests.png` });

        // ---- At a phone's width ----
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
        await page.screenshot({ path: `${SHOTS}/thing-tests-phone.png` });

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
