// What is wired to a thing (#168): parts added on its panel, each by its
// kind on its pins with its settings -- the everyday ones shown, an
// expert's behind "Expert settings" -- kept on the server, which says what
// is wired so it won't work beside the part; and parts read off a Circuits
// drawing, looked at, then used. Then at a phone's width.
import { open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e parts ${RUN}`;
const user = `App\\Models\\User::where('email', '${OWNER}')->firstOrFail()`;

const failed = await runBoard(
    '/things',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = tinker(
            `$u = ${user}; $t = (new App\\Models\\Thing\\Thing(['name' => '${NAME}']))->ownedBy($u, $u); $t->save(); echo $t->ref_id;`,
        );
        const circuit = tinker(
            `$u = ${user}; App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Boards\\CreateCircuit::class, ['title' => 'Parts step ${RUN}', 'circuit' => "U1: esp32\\nS1: dht22 module\\nS2: soil\\nU1.3V3 -- S1.VCC\\nS1.DATA -- U1.GPIO4\\nS1.GND -- U1.GND\\nU1.3V3 -- S2.VCC\\nS2.GND -- U1.GND\\nS2.AOUT -- U1.GPIO34"]); echo App\\Models\\Board\\Board::where('title', 'Parts step ${RUN}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->delete(); App\\Models\\Board\\Board::where('ref_id', '${circuit}')->delete(); echo 'ok';`,
            ),
        );
        const kept = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->first()->partsOf());`,
                ),
            );
        const choose = async (trigger, option) => {
            await byTest(trigger).click();
            await page
                .getByRole('option', { name: option, exact: true })
                .click();
        };

        await open(page, `${base}/things`);
        await page
            .locator('[data-test="thing"]', { hasText: NAME })
            .locator('[data-test="thing-open"]')
            .click();
        // Its own page (#178): what is wired to it on its own tab
        await byTest('thing-tab-wired').click();
        await byTest('thing-parts').waitFor();
        check(
            'a new thing has nothing wired to it',
            ((await byTest('thing-parts').textContent()) ?? '').includes(
                'Nothing yet',
            ),
        );

        // ---- A servo, on its pin, the everyday settings shown ----
        await byTest('thing-part-add').click();
        await page.getByRole('option', { name: 'Servo', exact: true }).click();
        await choose('thing-part-pin-signal', 'GPIO13 · ADC2');
        check(
            'a servo shows how far it turns and how long it may stay on',
            (await byTest('thing-part-turn').count()) === 1 &&
                (await byTest('thing-part-most_on').count()) === 1 &&
                (await byTest('thing-part-min_us').count()) === 0,
        );
        await byTest('thing-part-expert').click();
        await soon(
            'and an expert’s settings behind them: its pulse range',
            async () => (await byTest('thing-part-min_us').count()) === 1,
        );
        await byTest('thing-part-max_us').fill('2500');
        await byTest('thing-part-max_us').press('Tab');
        await byTest('thing-parts-save').click();
        await until(
            () => {
                const [servo] = kept();

                return (
                    servo?.kind === 'servo' &&
                    servo.pins.signal === 'GPIO13' &&
                    servo.settings.max_us === 2500 &&
                    servo.settings.most_on === 3
                );
            },
            { timeout: 10000 },
        );
        check('it is kept, its defaults filled in: on for 3 s at most', true);
        // Kept, the panel is sent the thing again and the section re-drawn
        // from it: Keep greys once it has, and only then is it clicked on
        await soon(
            'the thing sent again, nothing left to keep',
            async () => await byTest('thing-parts-save').isDisabled(),
            '',
            { timeout: 10000 },
        );

        // ---- A relay on a pin that only reads: kept, and said ----
        await byTest('thing-part-add').click();
        await page.getByRole('option', { name: 'Relay', exact: true }).click();
        await choose('thing-part-pin-signal', 'GPIO34 · reads only · ADC1');
        await byTest('thing-parts-save').click();
        await soon(
            'wired so it won’t work, it says so beside the part',
            async () =>
                (
                    (await page
                        .locator('[data-test="thing-part"][data-name="relay"]')
                        .textContent()) ?? ''
                ).includes('GPIO34 only reads'),
            '',
            { timeout: 10000 },
        );
        await page.screenshot({ path: `${SHOTS}/thing-parts.png` });

        // ---- Read off a Circuits drawing ----
        await byTest('thing-parts-circuit').fill(`${base}/circuits/${circuit}`);
        await byTest('thing-parts-read').click();
        await soon(
            'a circuit’s parts are read, to look at first',
            // Read off the drawing by the server's Node: asked again until it
            // shows, and what the page said, if anything, given when it doesn't
            async () =>
                (await byTest('thing-parts-read-out').count()) === 1 &&
                /dht \(DHT22[^)]*GPIO4\).*soil \(Soil[^)]*GPIO34\)/.test(
                    (await byTest('thing-parts-read-out').innerText()) ?? '',
                ),
            async () =>
                (await byTest('thing-parts-said').count())
                    ? `said: ${await byTest('thing-parts-said').innerText()}`
                    : (await byTest('thing-parts-read-out').count())
                      ? await byTest('thing-parts-read-out').innerText()
                      : 'nothing read yet',
            { timeout: 40000 },
        );
        check('and nothing kept yet', kept().length === 2);
        await byTest('thing-parts-use').click();
        await byTest('thing-parts-save').click();
        await until(
            () => {
                const parts = kept();

                return (
                    parts.map((part) => part.name).join(',') === 'dht,soil' &&
                    parts[0].settings.module === true
                );
            },
            { timeout: 10000 },
        );
        check('used, they are its parts: the DHT22 a module', true);

        // ---- At a phone's width ----
        await page.setViewportSize({ width: 390, height: 844 });
        await page
            .locator('[data-test="thing-part"][data-name="soil"] button')
            .first()
            .click();
        await soon(
            'at a phone’s width the part’s settings fit',
            async () =>
                await page.evaluate(
                    () =>
                        document.documentElement.scrollWidth <=
                        window.innerWidth + 1,
                ),
        );
        await page.screenshot({ path: `${SHOTS}/thing-parts-phone.png` });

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
