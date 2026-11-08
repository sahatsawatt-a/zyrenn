// Tell it, filled in as rows (#176): a thing's message is made as names and
// values -- "set" and the other words its sketch understands offered at the
// top, its driven parts (servo, motor, LED...) by name under "set", its
// sensors not -- written out as JSON in the box below, and sent, reaching the
// board (a test client).
import mqtt from 'mqtt';
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e tell ${RUN}`;
const BROKER = process.env.E2E_MQTT ?? 'mqtt://127.0.0.1:1883';
const user = `App\\Models\\User::where('email', '${OWNER}')->firstOrFail()`;
const PARTS = JSON.stringify([
    { name: 'temp', kind: 'dht22', pins: { data: 'GPIO4' } },
    { name: 'arm', kind: 'servo', pins: { signal: 'GPIO13' } },
    { name: 'pump', kind: 'relay', pins: { signal: 'GPIO26' } },
]).replaceAll("'", "\\'");

await runBoard(
    '/things',
    async ({ page, check, soon, afterwards }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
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

        // ---- The board: online, and what it is told ----
        const board = await mqtt.connectAsync(BROKER, {
            username: ref,
            password: secret,
            clientId: `e2e-tell-${RUN}`,
            reconnectPeriod: 0,
        });
        afterwards(() => board.endAsync());
        const told = [];
        await board.subscribeAsync(`things/${ref}/in`);
        board.on('message', (_topic, payload) =>
            told.push(JSON.parse(payload.toString())),
        );
        await board.publishAsync(
            `things/${ref}/out`,
            JSON.stringify({ sensors: { temp: 24 }, joints: { arm: 90 } }),
        );

        await open(page, `${new URL(page.url()).origin}/things/${ref}`);
        await byTest('thing-tell').locator('summary').click();
        // (a group's own rows are marked the same: the outer ones)
        const rows = byTest('thing-tell-json-rows').first();
        const asRows = byTest('thing-tell-json-as-rows');
        await soon(
            'Tell it opens on its message',
            async () => (await rows.isVisible()) || (await asRows.isVisible()),
        );
        if (await asRows.isVisible()) {
            // (this browser may have been left on "Just the JSON")
            await asRows.click();
        }
        const names = rows.locator('[data-test="thing-tell-json-name"]');
        const offered = (at) =>
            names
                .nth(at)
                .evaluate((input) =>
                    [...(input.list?.options ?? [])].map((o) => o.value),
                );

        // ---- As rows: its first driven part, set to 90 ----
        await soon(
            'its message is filled in as rows: set, and under it its first driven part',
            async () =>
                (await names.count()) === 2 &&
                (await names.nth(0).inputValue()) === 'set' &&
                (await names.nth(1).inputValue()) === 'arm',
            async () =>
                `${await names.count()} rows: ${(
                    await names.evaluateAll((all) => all.map((i) => i.value))
                ).join(', ')}`,
            { timeout: 15000 },
        );
        check(
            'at the top, the words its sketch understands are offered',
            JSON.stringify(await offered(0)) ===
                JSON.stringify(['set', 'for', 'stop', 'test']),
            JSON.stringify(await offered(0)),
        );
        check(
            'under "set", its driven parts by name -- not its sensor',
            JSON.stringify(await offered(1)) ===
                JSON.stringify(['arm', 'pump']),
            JSON.stringify(await offered(1)),
        );

        // ---- Changed in the rows, written as JSON, sent ----
        await rows
            .locator('[data-test="thing-tell-json-value"]')
            .first()
            .fill('45');
        await soon(
            'changed in the rows, the box below holds it as JSON',
            async () =>
                JSON.stringify(
                    JSON.parse(await byTest('thing-send-text').inputValue()),
                ) === '{"set":{"arm":45}}',
            () => byTest('thing-send-text').inputValue(),
        );
        await page.screenshot({ path: `${SHOTS}/thing-tell.png` });
        await byTest('thing-send').click();
        await soon(
            'sent, the board hears it',
            async () => told.some((message) => message?.set?.arm === 45),
            JSON.stringify(told),
            { timeout: 10000 },
        );
    },
    { canvas: false },
);
