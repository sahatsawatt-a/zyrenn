// Circuits beyond the Uno and DC, started empty -- a board only where one
// is wanted: an ESP32 wired on its own, set by
// hand at its own 3.3 V, its read-only pins offered as inputs only; two
// resistors' tolerance said where it could leave an input reading either
// way, put right with a close (1%) one; and an AC adapter through a diode
// and a capacitor, the smoothed supply on the panel's scope with its ripple.
import { boardKept, removeAt, runBoard, tinker } from './harness.mjs';

const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const OUT = process.env.OUT;
const as = `App\\Mcp\\Servers\\UserServer::actingAs(App\\Models\\User::where('email', '${WHO}')->first())`;
const TITLE = `AC and ESP32 ${Date.now().toString().slice(-6)}`;

tinker(
    `${as}->tool(App\\Mcp\\Tools\\Boards\\CreateCircuit::class, ['title' => '${TITLE}'])->assertOk(); echo 'ok';`,
);
const ref = tinker(
    `echo App\\Models\\Board\\Board::where('title', '${TITLE}')->value('ref_id');`,
).trim();

await runBoard(`/circuits/${ref}`, async (ctx) => {
    const { page, check, soon, afterwards } = ctx;
    const byTest = (id) => page.locator(`[data-test="${id}"]`);
    afterwards(() => removeAt(page, `/boards/${ref}`));

    const update = (changes) =>
        tinker(
            `${as}->tool(App\\Mcp\\Tools\\Boards\\UpdateBoard::class, ['ref_id' => '${ref}', ${changes}])->assertOk(); echo 'ok';`,
        );
    const wire = (id, from, fromPin, to, toPin) =>
        `['id' => '${id}', 'kind' => 'arrow', 'from' => ['item' => '${from}', 'pin' => '${fromPin}'], 'to' => ['item' => '${to}', 'pin' => '${toPin}'], 'routing' => 'elbow', 'lineWidth' => 5]`;
    const symbol = (id, kind, x, y, text) =>
        `['id' => '${id}', 'kind' => 'symbol', 'symbol' => '${kind}', 'x' => ${x}, 'y' => ${y}, 'text' => "${text}"]`;
    const warnings = () =>
        byTest('breadboard-warnings')
            .innerText()
            .catch(() => '');
    const shot = async (name) =>
        OUT && page.screenshot({ path: `${OUT}/${name}.png` });

    // ------------------------------------------------- An ESP32, by hand
    update(
        `'add_items' => [
        ${symbol('esp', 'bb_esp32', 0, 700, 'U2\\nESP32 DevKit')},
        ${symbol('re', 'bb_resistor', 520, 760, 'R9\\n220')},
        ${symbol('le', 'bb_led', 640, 740, 'D9\\nred')},
        ${wire('w1', 'esp', 'GPIO4', 're', '1')},
        ${wire('w2', 're', '2', 'le', 'a')},
        ${wire('w3', 'le', 'k', 'esp', 'GND2')},
        ${symbol('bt', 'bb_button', 520, 980, 'SW9')},
        ${wire('w4', 'esp', 'GPIO34', 'bt', '1')},
        ${wire('w5', 'bt', '2', 'esp', 'GND')},
    ]`.replace(/\n\s*/g, ' '),
    );
    const esp = byTest('breadboard-uno-U2');
    await soon('the ESP32 is on the panel by its own name', async () =>
        /ESP32 DevKit/.test(await esp.innerText().catch(() => '')),
    );
    check(
        'with no sketch to run on it: its pins are set by hand',
        (await esp.locator('[data-test="breadboard-by-sketch"]').count()) === 0,
    );
    const pin = esp.locator('[data-test="breadboard-pin-GPIO4"]');
    await pin.getByRole('tab', { name: 'HIGH' }).click();
    await soon(
        'set HIGH, its 3.3 V lights the LED: about 6 mA',
        async () => /\b6 mA$/.test((await pin.innerText()).trim()),
        () => pin.innerText(),
    );
    check(
        'a pin that only reads is offered as an input, nothing else',
        (await esp
            .locator('[data-test="breadboard-pin-GPIO34"]')
            .getByRole('tab')
            .count()) === 1,
    );
    await shot('esp32-panel');
    update(
        `'delete_items' => ['esp', 're', 'le', 'w1', 'w2', 'w3', 'bt', 'w4', 'w5']`,
    );

    // ------------------------------- Two resistors, and their tolerance
    // 5 V over 10k and 3.9k: 1.4 V, a LOW -- at the edge of ±5%, past 1.5
    update(
        `'add_items' => [
        ${symbol('uno', 'bb_uno', 0, 0, 'U1\\nArduino Uno')},
        ${symbol('ra', 'bb_resistor', 820, 80, 'R1\\n10k')},
        ${symbol('rb', 'bb_resistor', 820, 200, 'R2\\n3.9k')},
        ${wire('d1', 'uno', '5V', 'ra', '1')},
        ${wire('d2', 'ra', '2', 'rb', '1')},
        ${wire('d3', 'rb', '2', 'uno', 'GND1')},
        ${wire('d4', 'ra', '2', 'uno', 'D2')},
    ]`.replace(/\n\s*/g, ' '),
    );
    await soon(
        "what the resistors' tolerance could do is said, with the resistor to blame",
        async () => /^If R\d is 5% (over|under)/m.test(await warnings()),
        warnings,
    );
    const close = byTest('breadboard-fix-it')
        .filter({ hasText: /a 1% one$/ })
        .first();
    await close.waitFor();
    await shot('tolerance-warning');
    await close.click();
    await soon(
        'a close resistor in its place: nothing said, and it is kept',
        async () => {
            const kept = await boardKept(page, ref);

            return (
                !(await byTest('breadboard-warnings').count()) &&
                [kept.ra?.text, kept.rb?.text].some((text) =>
                    /1%/.test(text ?? ''),
                )
            );
        },
        warnings,
    );
    update(`'delete_items' => ['uno', 'ra', 'rb', 'd1', 'd2', 'd3', 'd4']`);

    // --------------------------------------------- AC, smoothed, on a scope
    update(
        `'add_items' => [
        ${symbol('ac', 'bb_ac', 1500, 0, 'V1\\n9V 50Hz')},
        ${symbol('dd', 'bb_diode', 1700, 300, 'D1\\n1N4001')},
        ${symbol('cc', 'bb_capacitor_electrolytic', 1900, 300, 'C1\\n1000u')},
        ${symbol('rr', 'bb_resistor', 2000, 400, 'R1\\n1k')},
        ${wire('a1', 'ac', 'l', 'dd', 'a')},
        ${wire('a2', 'dd', 'k', 'cc', '+')},
        ${wire('a3', 'cc', '-', 'ac', 'n')},
        ${wire('a4', 'dd', 'k', 'rr', '1')},
        ${wire('a5', 'rr', '2', 'ac', 'n')},
    ]`.replace(/\n\s*/g, ' '),
    );
    const said = byTest('breadboard-scope-said');
    await soon(
        'on AC, the scope shows the smoothed supply and its ripple',
        async () =>
            /^1[01]\.\d+ V · ripple [\d.]+ mV · 50 Hz$|^1[01]\.\d+ V · ripple 0\.\d+ V · 50 Hz$/.test(
                (await said.innerText().catch(() => '')).trim(),
            ),
        () => said.innerText().catch(() => ''),
    );
    check(
        'drawn as a wave',
        (await byTest('breadboard-scope-wave').locator('polyline').count()) ===
            1,
    );
    await shot('ac-scope');
});
