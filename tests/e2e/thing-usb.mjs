// A thing's board on USB (#170), with Web Serial faked by a pretend ESP32
// (fake-esp32.js): Set up compiles its program on the server and writes it
// to the board with esptool-js, each file at its offset; the board starts
// again running it; its Wi-Fi is given to it over serial, the password
// never shown on the page; its serial monitor sends and reads; let go. At
// a phone's width too.
import { fileURLToPath } from 'node:url';
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e usb ${RUN}`;
const PASSWORD = `pw-${RUN}-not-shown`;
const user = `App\\Models\\User::where('email', '${OWNER}')->firstOrFail()`;
const PARTS = JSON.stringify([
    { name: 'knob', kind: 'analog', pins: { signal: 'GPIO35' } },
    { name: 'relay', kind: 'relay', pins: { signal: 'GPIO26' } },
]).replaceAll("'", "\\'");

const failed = await runBoard(
    '/things',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = tinker(
            `$u = ${user}; $t = (new App\\Models\\Thing\\Thing(['name' => '${NAME}']))->ownedBy($u, $u); $t->save(); App\\Support\\Things\\ThingSetup::save($t, json_decode('${PARTS}', true)); echo $t->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );

        // The pretend board stands in for navigator.serial on every page from here
        await page.addInitScript((name) => {
            globalThis.__fakeSerial = { name };
        }, NAME);
        await page.addInitScript({
            path: fileURLToPath(new URL('./fake-esp32.js', import.meta.url)),
        });
        const board = () => page.evaluate(() => globalThis.__fakeBoard);
        const said = async () =>
            (await byTest('thing-usb-said').count())
                ? `said: ${await byTest('thing-usb-said').innerText()}`
                : `lines: ${(await byTest('thing-usb-lines').count()) ? (await byTest('thing-usb-lines').innerText()).slice(-300) : 'none'}`;
        const lines = async () =>
            (await byTest('thing-usb-lines').count())
                ? await byTest('thing-usb-lines').innerText()
                : '';

        await open(page, `${base}/things/${ref}?tab=program`);
        await byTest('thing-usb').waitFor();

        // ---- Set up: its program compiled on the server and written to it ----
        await byTest('thing-usb-setup').click();
        await soon(
            'Set up compiles its program and writes it to the board, each file at its offset',
            async () =>
                JSON.stringify(
                    (await board()).flashed.map((file) => file.offset),
                ) === JSON.stringify([0x1000, 0x8000, 0xe000, 0x10000]) &&
                (await byTest('thing-usb-progress').getAttribute(
                    'data-share',
                )) === '1.00',
            said,
            { timeout: 300000 },
        );
        await soon(
            'it starts again running its program, heard in the serial monitor',
            async () => (await lines()).includes(`${NAME} ready. Type status.`),
            said,
            { timeout: 20000 },
        );
        check(
            'the program is a whole ESP32 program, some hundreds of KB',
            (await board()).flashed.at(-1).size > 200_000,
        );

        // ---- Its Wi-Fi, given to the board only ----
        await byTest('thing-usb-wifi-name').fill('Bench Wi-Fi');
        await byTest('thing-usb-wifi-password').fill(PASSWORD);
        await byTest('thing-usb-wifi-give').click();
        await soon(
            'its Wi-Fi is given to it over serial, and it logs in',
            async () =>
                (await lines()).includes('zyrenn: logged in') &&
                (await board()).wifi?.password === PASSWORD,
            said,
        );
        check(
            'the password is never shown, and gone from the form once given',
            (await lines()).includes('join Bench Wi-Fi | ••••••••') &&
                !(await page.content()).includes(PASSWORD) &&
                (await byTest('thing-usb-wifi-password').inputValue()) === '',
        );

        // ---- The serial monitor, by hand ----
        await byTest('thing-usb-line').fill('status');
        await byTest('thing-usb-send').click();
        await soon(
            'a line sent by hand is answered in the monitor',
            async () =>
                (await lines()).includes(
                    'status: wifi joined 10.16.203.77, zyrenn logged in',
                ),
            said,
        );
        await page.screenshot({ path: `${SHOTS}/thing-usb.png` });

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
        await page.screenshot({ path: `${SHOTS}/thing-usb-phone.png` });

        // ---- Let go ----
        await byTest('thing-usb-let-go').click();
        await soon(
            'let go, the port is free again',
            async () => (await byTest('thing-usb-lines').count()) === 0,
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
