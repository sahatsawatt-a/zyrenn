// Each part is one record (resources/parts): what it is rated for shows under
// it when picked, and on the bench past its limits. A family shows once in
// the library -- one Battery -- and a placed one's type is chosen in its
// panel: a 9 V battery made a CR2032 coin cell, which says it is asked for
// more than it gives steadily.
import {
    boardKept,
    boardOn,
    open,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const USER = `App\\Models\\User::where('email', '${WHO}')->first()`;

await runBoard(
    '/circuits',
    async ({ page, check, soon, afterwards }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const title = `Rated ${RUN}`;
        // Built behind the scenes: a 9 V battery lighting an LED through 330 Ω
        const ref = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${USER})->tool(App\\Mcp\\Tools\\Boards\\CreateCircuit::class, ['title' => '${title}', 'circuit' => "V1: battery 9V\\nR1: 330\\nD1: led red\\nV1.+ -- R1 -- D1 -- V1.-"]); echo App\\Models\\Board\\Board::where('title', '${title}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${base}/circuits/${ref}`);
        await boardOn(page).ready();

        // ------------------------------------------------ One of a family
        await byTest('tool-shapes').click();
        await byTest('shape-flyout').waitFor();
        check(
            'the library shows one Battery, its types chosen once it is down',
            (await byTest('tool-symbol:bb_battery_2aa').count()) === 1 &&
                (await byTest('tool-symbol:bb_battery_9v').count()) === 0 &&
                (await byTest('tool-symbol:bb_battery_cr2032').count()) === 0 &&
                (
                    await byTest('tool-symbol:bb_battery_2aa').innerText()
                ).trim() === 'Battery',
        );
        await byTest('tool-shapes').click();
        await byTest('shape-flyout').waitFor({ state: 'detached' });

        // ------------------------------------------- What it is rated for
        await byTest('layer-v1').dispatchEvent('click');
        await byTest('part-ratings').first().waitFor();
        check(
            'a part picked says what it is rated for, from its record',
            /PP3/.test(await byTest('part-ratings').first().innerText()),
            await byTest('part-ratings').first().innerText(),
        );

        await byTest('symbol-type').click();
        await page.locator('[data-pick="CR2032 coin cell, 3 V"]').click();
        const changed = await until(async () => {
            const v1 = (await boardKept(page, ref)).v1;

            return v1?.symbol === 'bb_battery_cr2032' ? v1 : null;
        });
        check(
            'its type chosen: the 9 V battery is now a CR2032 coin cell, its value 3 V',
            changed?.text === 'V1\n3 V',
            JSON.stringify(changed),
        );
        await soon('and its ratings are the coin cell’s', async () =>
            /CR2032/.test(await byTest('part-ratings').first().innerText()),
        );
        await soon(
            'on the bench, it is asked for more than it gives steadily',
            async () =>
                /V1 is asked for .* mA: more than the 3 mA it is rated to give steadily/.test(
                    await page.locator('body').innerText(),
                ),
        );

        await byTest('layer-r1').dispatchEvent('click');
        await soon('a resistor says it is a quarter-watt one', async () =>
            /0\.25 W/.test(await byTest('part-ratings').first().innerText()),
        );
    },
    { canvas: false },
);
