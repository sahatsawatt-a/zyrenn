// Things over MQTT (#147), with a test client playing the board: it logs in
// to the app's broker with its thing's ref and secret, as a sketch does. The
// thing is seen online; what it says shows live on the thing's page and
// starts the workflow listening for it; what the page tells it, and what a
// workflow's "Tell a thing" step tells it, reach it. Needs the mqtt overlay
// (docker/mqtt) up, its port 1883 on this machine.
import mqtt from 'mqtt';
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e thing ${RUN}`;
const BROKER = process.env.E2E_MQTT ?? 'mqtt://127.0.0.1:1883';
const user = `App\\Models\\User::where('email', '${OWNER}')->firstOrFail()`;

const node = (id, type, config) => ({
    id,
    key: id,
    type,
    position: { x: 0, y: 0 },
    config,
});

const failed = await runBoard(
    '/things',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;

        // ---- The thing, and two workflows: one listening, one telling ----
        const [ref, secret] = JSON.parse(
            tinker(
                `$u = ${user}; $t = (new App\\Models\\Thing\\Thing(['name' => '${NAME}']))->ownedBy($u, $u); $t->save(); echo json_encode([$t->ref_id, $t->secret]);`,
            ),
        );
        const workflow = (title, nodes, edges, on) =>
            tinker(
                `$u = ${user}; $w = (new App\\Models\\Workflow\\Workflow)->ownedBy($u, $u); $w->title = '${title}'; $w->definition = App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${Buffer.from(JSON.stringify({ nodes, edges })).toString('base64')}'), true)); $w->save();` +
                    (on
                        ? ` $v = $w->freeze(App\\Models\\Workflow\\WorkflowVersion::PUBLISHED, $u); $w->forceFill(['published_version_id' => $v->id, 'enabled' => true])->save(); App\\Support\\Workflow\\Listeners::rebuild($w->fresh());`
                        : '') +
                    ` echo $w->ref_id;`,
            );
        const listening = workflow(
            `${NAME} listens`,
            [
                node('start', 'trigger.thing', {
                    thing: ref,
                    on: 'each',
                    gap: 0,
                }),
                node('keep', 'data.set', {
                    fields: [
                        {
                            name: 'temp',
                            value: '{{ trigger.message.sensors.temp }}',
                        },
                    ],
                }),
            ],
            [
                {
                    id: 'e1',
                    source: 'start',
                    sourceHandle: 'out',
                    target: 'keep',
                    targetHandle: 'in',
                },
            ],
            true,
        );
        const telling = workflow(
            `${NAME} tells`,
            [
                node('start', 'trigger.manual', { payload: '{}' }),
                node('tell', 'thing.tell', {
                    thing: ref,
                    message: '{"set": {"led": 1}}',
                }),
            ],
            [
                {
                    id: 'e1',
                    source: 'start',
                    sourceHandle: 'out',
                    target: 'tell',
                    targetHandle: 'in',
                },
            ],
            false,
        );
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', 'like', '${NAME}%')->delete(); App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );
        const runsOf = (ref) =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Workflow\\Workflow::where('ref_id', '${ref}')->first()->runs()->latest('id')->get()->map(fn ($r) => [$r->status->value, $r->steps()->where('node_key', 'keep')->value('output')])->all());`,
                ),
            );

        // ---- The board: a test client, as its sketch would log in ----
        const told = [];
        const board = await mqtt.connectAsync(BROKER, {
            username: ref,
            password: secret,
            clientId: `e2e-${RUN}`,
            reconnectPeriod: 0,
        });
        afterwards(() => board.endAsync());
        await board.subscribeAsync(`things/${ref}/in`);
        board.on('message', (_topic, payload) =>
            told.push(JSON.parse(payload.toString())),
        );
        check(
            'the test board logs in with its ref and secret',
            board.connected,
        );

        await open(page, `${base}/things`);
        const row = page.locator('[data-test="thing"]', { hasText: NAME });
        await soon(
            'the thing is seen online, its light green',
            async () => (await row.locator('.bg-emerald-500').count()) > 0,
            '',
            { timeout: 15000 },
        );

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

        // ---- It says something ----
        await board.publishAsync(
            `things/${ref}/out`,
            JSON.stringify({ sensors: { temp: 23.5 } }),
        );
        await soon(
            'what it says shows on its page as it says it',
            async () =>
                ((await byTest('thing-heard').textContent()) ?? '').includes(
                    '23.5',
                ),
            '',
            { timeout: 10000 },
        );
        await soon(
            'and starts the workflow listening for it, which reads it',
            async () => {
                const [last] = runsOf(listening);

                return (
                    last?.[0] === 'succeeded' &&
                    JSON.stringify(last[1]).includes('23.5')
                );
            },
            '',
            { timeout: 30000 },
        );
        await page.screenshot({ path: `${SHOTS}/things-heard.png` });

        // ---- Told from its page ----
        // Folded under the controls (#172): opened first
        await byTest('thing-tell').locator('summary').click();
        await byTest('thing-send-text').fill('{"set": {"arm": 45}}');
        await byTest('thing-send').click();
        await soon(
            'told from its page, the board hears it',
            async () => told.some((message) => message?.set?.arm === 45),
            JSON.stringify(told),
            { timeout: 10000 },
        );

        // ---- Told by a workflow ----
        tinker(
            `$w = App\\Models\\Workflow\\Workflow::where('ref_id', '${telling}')->first(); App\\Support\\Workflow\\Engine::start($w, $w->freeze(App\\Models\\Workflow\\WorkflowVersion::TEST, ${user}), ${user}); echo 'ok';`,
        );
        await soon(
            'a workflow’s “Tell a thing” reaches the board too',
            async () => told.some((message) => message?.set?.led === 1),
            JSON.stringify(told),
            { timeout: 30000 },
        );

        // ---- Gone ----
        await board.endAsync();
        // Back to the list, as a link there goes
        await page
            .getByRole('link', { name: 'Things', exact: true })
            .first()
            .click();
        await row.waitFor();
        check(
            'its card on the list says what it said last',
            ((await row.textContent()) ?? '').includes('23.5'),
        );
        await soon(
            'the board gone, the thing is seen offline',
            async () => (await row.locator('.bg-emerald-500').count()) === 0,
            '',
            { timeout: 20000 },
        );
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
