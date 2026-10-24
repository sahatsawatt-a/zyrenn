// A diagram built on a breadboard (#105): a circuit written as text in the new
// circuit's dialog, said wrong while it can't be built, then built and wired
// -- a battery, a resistor and an LED; and the schematic drawn on a board
// built from its Circuit dialog, the Uno's pin wired through to the LED as it
// was drawn, so setting it HIGH on the bench drives it. Laid out again from
// its diagram, it keeps its parts and its place.
import {
    boardKept,
    open,
    removeAt,
    runBoard,
    saved,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

const kinds = (items) =>
    Object.values(items).map((item) => item.symbol || item.kind);
const byName = (a, b) => a.localeCompare(b);

await runBoard(
    '/circuits',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const made = async () => {
            await page.waitForURL(/\/circuits\/[A-Za-z0-9]+$/);
            const ref = page.url().split('/').pop();
            afterwards(() => removeAt(page, `/boards/${ref}`));

            return ref;
        };

        // --------------------------------------- Written as text, in the dialog
        await byTest('circuit-new').first().click();
        await byTest('circuit-new-dialog').waitFor();
        await page.locator('[data-start="diagram"]').click();
        const text = byTest('circuit-new-diagram');
        const example = await text.inputValue();
        check(
            'it starts from an example to change',
            /R1/.test(example),
            example,
        );

        await text.fill('R1: 330\nR1 -- ');
        await soon(
            'a circuit that cannot be read is said so, and is not made',
            async () =>
                (
                    await byTest('circuit-new-diagram-note').getAttribute(
                        'class',
                    )
                ).includes('text-destructive') &&
                (await byTest('circuit-new-make').isDisabled()),
            () => byTest('circuit-new-diagram-note').innerText(),
        );

        await text.fill(example);
        await page.getByLabel('Title').fill(`Lamp ${RUN}`);
        await byTest('circuit-new-make').click();
        const lamp = await made();
        const items = await until(async () => {
            const kept = await boardKept(page, lamp);

            return Object.keys(kept).length > 3 ? kept : null;
        });
        check(
            'built on a breadboard: a 9 V battery, the resistor and the LED, wired with jumpers',
            ['bb_half', 'bb_battery_9v', 'bb_resistor', 'bb_led'].every(
                (symbol) => kinds(items).includes(symbol),
            ) && kinds(items).filter((kind) => kind === 'arrow').length >= 2,
            JSON.stringify(kinds(items)),
        );
        await byTest('breadboard-panel').waitFor();
        check(
            'and it runs with nothing wrong',
            (await byTest('breadboard-warnings').count()) === 0 &&
                (await byTest('breadboard-error').count()) === 0,
        );

        // ------------------------ Built by hand, step by step, and checked
        await byTest('breadboard-build').click();
        await soon('its wiring guide starts with the breadboard', async () =>
            (await byTest('guide-step').innerText()).startsWith(
                'Start with a half breadboard',
            ),
        );
        await byTest('guide-next').click();
        await soon(
            'and goes on part by part, naming the holes',
            async () =>
                /^Push .+ into the breadboard: .*[a-j]\d+/.test(
                    await byTest('guide-step').innerText(),
                ),
            () => byTest('guide-step').innerText(),
        );
        await byTest('guide-check').click();
        await soon(
            'checked against the diagram it was built from, it agrees',
            async () =>
                /wired as the diagram says/.test(
                    await byTest('guide-checked').innerText(),
                ),
        );

        // ------------------------------- Laid out again from its diagram
        await byTest('guide-relay').click();
        await page.getByText('Laid out again from its diagram.').waitFor();
        await saved(page);
        const again = await boardKept(page, lamp);
        check(
            'laid out again: the same parts, where its bench was',
            kinds(again).sort(byName).join() ===
                kinds(items).sort(byName).join() &&
                again.bench.x === items.bench.x &&
                again.bench.y === items.bench.y,
            JSON.stringify([kinds(again), again.bench, items.bench]),
        );
        await byTest('breadboard-run').click();

        // -------------------------------- A wire's net lit on hover, turned off
        const lighting = byTest('breadboard-net-hover');
        const pressed = async () =>
            (await lighting.getAttribute('aria-pressed')) === 'true';
        check('a net is lit on hover to begin with', await pressed());
        await lighting.click();
        await soon(
            'turned off, and remembered in this browser',
            async () =>
                !(await pressed()) &&
                (await page.evaluate(() =>
                    localStorage.getItem('circuits.net-hover'),
                )) === 'false',
        );
        await lighting.click();

        // -------------------------------------- Drawn on a board, built from it
        const title = `Blink ${RUN}`;
        const board = tinker(
            `$as = App\\Mcp\\Servers\\UserServer::actingAs(App\\Models\\User::where('email', '${WHO}')->first());
            $as->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => '${title}', 'circuit' => "U1: arduino uno\\nR1: 220\\nD1: led red\\nU1.D9 -- R1 -- D1 -- U1.GND"])->assertOk();
            echo App\\Models\\User::where('email', '${WHO}')->first()->boards()->where('title', '${title}')->value('ref_id');`.replace(
                /\n\s*/g,
                ' ',
            ),
        );
        afterwards(() => removeAt(page, `/boards/${board}`));

        await open(page, `${base}/boards/${board}`);
        await byTest('board-circuit').click();
        await byTest('circuit-reading').waitFor();
        await byTest('circuit-to-breadboard').click();
        const blink = await made();

        await page.waitForSelector('canvas');
        const pin = byTest('breadboard-pin-D9');
        await soon('its Uno pin is wired through, to set on the bench', () =>
            pin.isVisible(),
        );
        await pin.getByRole('tab', { name: 'HIGH' }).click();
        await soon(
            'set HIGH, the LED is driven through the resistor as drawn: about 13 mA',
            async () =>
                /^1[0-5] mA$/.test(
                    (await pin.innerText()).split('\n').pop().trim(),
                ),
            () => pin.innerText(),
        );
        check(
            'called after the board it was drawn on',
            (await page.getByText(`${title} on a breadboard`).count()) > 0,
            blink,
        );

        // ------------------------------------ And back again, as a diagram
        await byTest('board-circuit').click();
        await byTest('circuit-reading').waitFor();
        await byTest('circuit-to-diagram').click();
        await page.waitForURL(/\/boards\/[A-Za-z0-9]+$/);
        const drawn = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/boards/${drawn}`));
        const symbols = await until(async () => {
            const items = Object.values(await boardKept(page, drawn));

            return items.some((item) => item.kind === 'arrow') ? items : null;
        });
        check(
            'drawn back as a diagram: each part as its symbol, wired',
            ['arduino_uno', 'resistor', 'led'].every((symbol) =>
                symbols?.some((item) => item.symbol === symbol),
            ) && !symbols.some((item) => item.symbol?.startsWith('bb_')),
            JSON.stringify(symbols?.map((item) => item.symbol || item.kind)),
        );
    },
    // It opens on the list, which has no canvas
    { canvas: false },
);
