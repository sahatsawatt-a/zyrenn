// A thing on its own page (#178): opened from the Things list; its header
// says whether it is on and its board; its tabs -- Live, Wired to it,
// Program -- each open, the one open kept in the address and through a
// reload; Live's graphs go on while another tab is open; renamed in place;
// and at a phone's width the tabs are a menu. A test client plays the board.
import mqtt from 'mqtt';
import { open, reopen, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e page ${RUN}`;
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

        // The board, saying a reading four times a second
        const board = await mqtt.connectAsync(BROKER, {
            username: ref,
            password: secret,
            clientId: `e2e-page-${RUN}`,
            reconnectPeriod: 0,
        });
        afterwards(() => board.endAsync());
        let tick = 0;
        const saying = setInterval(() => {
            tick++;
            board.publish(
                `things/${ref}/out`,
                JSON.stringify({ sensors: { knob: tick } }),
            );
        }, 250);
        afterwards(() => clearInterval(saying));

        // ---- From the list ----
        await open(page, `${base}/things`);
        await page
            .locator('[data-test="thing"]', { hasText: NAME })
            .locator('[data-test="thing-open"]')
            .click();
        await byTest('thing-page').waitFor();
        check(
            'a card opens the thing’s own page',
            new URL(page.url()).pathname === `/things/${ref}`,
        );
        await soon(
            'its header says it is on, and its board',
            async () =>
                (await byTest('thing-online').getAttribute('data-online')) ===
                    'true' &&
                ((await byTest('thing-seen').textContent()) ?? '').includes(
                    'ESP32 DevKit',
                ),
            '',
            { timeout: 20000 },
        );

        // ---- Live, the tab it opens on ----
        const knob = async () =>
            Number(
                (
                    (await page
                        .locator(
                            '[data-test="thing-reading"][data-path="sensors.knob"] [data-test="thing-reading-value"]',
                        )
                        .textContent()) ?? '0'
                ).trim(),
            );
        await soon(
            'Live shows its readings as they come',
            async () => (await knob()) > 0,
            '',
            {
                timeout: 15000,
            },
        );

        // ---- Each tab, kept in the address ----
        await byTest('thing-tab-wired').click();
        await byTest('thing-parts').waitFor();
        check(
            'Wired to it lists its parts, the tab in the address',
            new URL(page.url()).searchParams.get('tab') === 'wired',
        );
        const before = tick;
        await byTest('thing-tab-program').click();
        await byTest('thing-ref').waitFor();
        check(
            'Program shows how it logs in',
            ((await byTest('thing-ref').textContent()) ?? '').includes(ref) &&
                new URL(page.url()).searchParams.get('tab') === 'program',
        );
        await reopen(page);
        await byTest('thing-ref').waitFor();
        check(
            'reloaded, it opens on the same tab',
            (await byTest('thing-program').count()) === 1,
        );

        // Live went on while another tab was open
        await byTest('thing-tab-live').click();
        await soon(
            'back on Live, its graphs have gone on meanwhile',
            async () => (await knob()) > before,
            '',
            { timeout: 15000 },
        );
        check(
            'Live is the tab left out of the address',
            new URL(page.url()).searchParams.get('tab') === null,
        );

        // ---- Renamed in place ----
        await byTest('thing-rename').click();
        await page.getByRole('dialog').getByRole('textbox').fill(`${NAME} b`);
        await page
            .getByRole('dialog')
            .getByRole('button', { name: 'Rename' })
            .click();
        await soon('renamed in place', async () =>
            ((await byTest('thing-name').textContent()) ?? '').includes(
                `${NAME} b`,
            ),
        );
        await page.getByRole('dialog').waitFor({ state: 'detached' });
        await page.screenshot({ path: `${SHOTS}/thing-page.png` });

        // ---- A phone: the tabs are a menu ----
        await page.setViewportSize({ width: 390, height: 844 });
        await byTest('thing-tab-menu').click();
        await page
            .getByRole('option', { name: 'Wired to it', exact: true })
            .click();
        await page.getByRole('listbox').waitFor({ state: 'detached' });
        await soon(
            'on a phone the tabs are a menu, not a bar, and it fits',
            async () =>
                (await byTest('thing-parts').isVisible()) &&
                !(await byTest('thing-tab-live').isVisible()) &&
                (await page.evaluate(
                    () =>
                        document.documentElement.scrollWidth <=
                        window.innerWidth + 1,
                )),
        );
        await page.screenshot({ path: `${SHOTS}/thing-page-phone.png` });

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
