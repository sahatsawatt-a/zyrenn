// A thing's readings as live graphs (#167), a test client playing an ESP32
// that says {"sensors":{"knob","temp_c"},"joints":{"a"},"relay"} four times a
// second, as the owner's does: each number its own graph with its latest
// value large, the relay a light, Pause to read, a reading hidden or two on
// one graph (kept for the thing), one that stops greyed rather than 0, the
// messages as said folded away, and all of it at a phone's width. Needs the
// mqtt overlay (docker/mqtt) up, its port 1883 on this machine.
import mqtt from 'mqtt';
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e graphs ${RUN}`;
const BROKER = process.env.E2E_MQTT ?? 'mqtt://127.0.0.1:1883';
const user = `App\\Models\\User::where('email', '${OWNER}')->firstOrFail()`;

const failed = await runBoard(
    '/things',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const [ref, secret] = JSON.parse(
            tinker(
                `$u = ${user}; $t = (new App\\Models\\Thing\\Thing(['name' => '${NAME}']))->ownedBy($u, $u); $t->save(); echo json_encode([$t->ref_id, $t->secret]);`,
            ),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );

        // ---- The board, saying its readings four times a second ----
        const board = await mqtt.connectAsync(BROKER, {
            username: ref,
            password: secret,
            clientId: `e2e-graphs-${RUN}`,
            reconnectPeriod: 0,
        });
        afterwards(() => board.endAsync());
        let tick = 0;
        let withTemp = true;
        const say = () => {
            tick++;
            board.publish(
                `things/${ref}/out`,
                JSON.stringify({
                    sensors: {
                        knob: tick * 10,
                        ...(withTemp ? { temp_c: 27.4 } : {}),
                    },
                    joints: { a: 90 },
                    relay: Math.floor(tick / 4) % 2,
                }),
            );
        };
        const saying = setInterval(say, 250);
        afterwards(() => clearInterval(saying));

        await open(page, `${base}/things`);
        const row = page.locator('[data-test="thing"]', { hasText: NAME });
        await row.locator('[data-test="thing-open"]').click();
        await soon(
            'its page joins the broker and listens',
            async () =>
                (
                    (await byTest('thing-link-state').textContent()) ?? ''
                ).includes('Listening'),
            '',
            { timeout: 15000 },
        );

        const reading = (path) =>
            page.locator(`[data-test="thing-reading"][data-path="${path}"]`);
        const valueOf = async (path) =>
            (
                (await reading(path)
                    .locator('[data-test="thing-reading-value"]')
                    .textContent()) ?? ''
            ).trim();

        // ---- Each number its own graph, found by its path ----
        await soon(
            'each number it says is a graph of its own, found by its path',
            async () =>
                (await byTest('thing-graph').count()) === 4 &&
                (await valueOf('sensors.temp_c')) === '27.4' &&
                (await valueOf('joints.a')) === '90',
            async () =>
                JSON.stringify(
                    await byTest('thing-graph').evaluateAll((graphs) =>
                        graphs.map((graph) => graph.dataset.paths),
                    ),
                ),
            { timeout: 15000 },
        );
        const knob = Number(await valueOf('sensors.knob'));
        await soon(
            'its latest value, large, as it changes',
            async () => Number(await valueOf('sensors.knob')) > knob,
        );
        await soon(
            'and a line drawn for it, point by point',
            async () =>
                (
                    (await reading('sensors.knob')
                        .locator('xpath=ancestor::*[@data-test="thing-graph"]')
                        .locator('[data-test="thing-graph-line"]')
                        .getAttribute('d')) ?? ''
                ).split(' ').length > 6,
        );

        // ---- On and off: a light ----
        const light = reading('relay').locator(
            '[data-test="thing-reading-light"]',
        );
        await soon(
            'the relay, 0 and 1, is a light',
            async () => (await light.count()) === 1,
        );
        const seen = new Set();
        await soon(
            'that goes on and off with it',
            async () => {
                seen.add(await light.getAttribute('data-on'));

                return seen.has('true') && seen.has('false');
            },
            '',
            { timeout: 10000 },
        );
        await page.screenshot({ path: `${SHOTS}/things-graphs.png` });

        // ---- Pause ----
        await byTest('thing-graphs-pause').click();
        const held = await valueOf('sensors.knob');
        await soon(
            'paused, it holds still while the board goes on',
            async () => {
                const was = tick;

                await page.waitForFunction(
                    (until) => Date.now() > until,
                    Date.now() + 1000,
                );

                return tick > was && (await valueOf('sensors.knob')) === held;
            },
        );
        await byTest('thing-graphs-pause').click();
        await soon(
            'and goes on from now',
            async () => Number(await valueOf('sensors.knob')) > Number(held),
        );

        // ---- Hidden, and two on one graph ----
        const menuOf = (path) =>
            reading(path)
                .locator('xpath=ancestor::*[@data-test="thing-graph"]')
                .locator('[data-test="thing-graph-menu"]');
        await menuOf('joints.a').click();
        await byTest('thing-hide-joints.a').click();
        await soon(
            'a reading hidden goes, listed below to show again',
            async () =>
                (await reading('joints.a').count()) === 0 &&
                (await byTest('thing-show-joints.a').count()) === 1,
        );
        await menuOf('sensors.knob').click();
        await byTest('thing-pin-sensors.temp_c').click();
        await soon(
            'two on one graph, each with its value',
            async () =>
                (await page
                    .locator(
                        '[data-test="thing-graph"][data-paths="sensors.knob sensors.temp_c"]',
                    )
                    .locator('[data-test="thing-graph-line"]')
                    .count()) === 2,
        );

        // Kept for the thing: closed and opened again
        await page
            .getByRole('link', { name: 'Things', exact: true })
            .first()
            .click();
        await row.waitFor();
        await row.locator('[data-test="thing-open"]').click();
        await soon(
            'opened again, it is as it was left',
            async () =>
                (await byTest('thing-show-joints.a').count()) === 1 &&
                (await page
                    .locator(
                        '[data-test="thing-graph"][data-paths="sensors.knob sensors.temp_c"]',
                    )
                    .count()) === 1,
            '',
            { timeout: 15000 },
        );
        await byTest('thing-show-joints.a').click();
        await soon(
            'shown again',
            async () => (await reading('joints.a').count()) === 1,
        );

        // ---- One that stops coming ----
        // (heard again first: opened again, its link joins anew)
        await soon(
            'opened again, it goes on from where it was',
            async () => {
                const was = Number(await valueOf('sensors.knob'));

                await page.waitForFunction(
                    (until) => Date.now() > until,
                    Date.now() + 700,
                );

                return (
                    Number(await valueOf('sensors.knob')) > was &&
                    (await reading('sensors.temp_c').getAttribute(
                        'data-stale',
                    )) === 'false'
                );
            },
            '',
            { timeout: 20000 },
        );
        withTemp = false;
        await soon(
            'a reading that stops coming greys out, its last value kept',
            async () =>
                (await reading('sensors.temp_c').getAttribute('data-stale')) ===
                    'true' && (await valueOf('sensors.temp_c')) === '27.4',
            '',
            { timeout: 15000 },
        );
        check(
            'while the rest go on',
            (await reading('sensors.knob').getAttribute('data-stale')) ===
                'false',
        );

        // ---- The messages as said, folded away ----
        const raw = byTest('thing-raw');
        check(
            'the messages as said are folded away',
            (await raw.getAttribute('open')) === null,
        );
        await raw.locator('summary').click();
        await soon('and open to read', async () =>
            ((await byTest('thing-heard').innerText()) ?? '').includes(
                '"knob"',
            ),
        );
        await page.screenshot({ path: `${SHOTS}/things-graphs-greyed.png` });

        // ---- At a phone's width ----
        await page.setViewportSize({ width: 390, height: 844 });
        await soon(
            'at a phone’s width it fits, nothing wider than the screen',
            async () =>
                await page.evaluate(
                    () =>
                        document.documentElement.scrollWidth <=
                        window.innerWidth + 1,
                ),
        );
        await byTest('thing-graphs').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/things-graphs-phone.png` });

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
