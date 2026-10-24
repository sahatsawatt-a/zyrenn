// Circuits (#105), an app of their own: a new circuit starts with a
// breadboard and an Uno, is drawn at /circuits/{ref} with no slides, its parts
// first in the library; a resistor and an LED put in and wired to a pin run
// on the bench, the pin set HIGH by hand driving the LED; a part picked shows
// in 3D. The board's other tools are put away until "Board tools" is on (#108).
// A plain board has no breadboard parts to offer.
import {
    boardKept,
    boardOn,
    open,
    removeAt,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Blink ${RUN}`;
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

await runBoard(
    '/circuits',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;

        // ------------------------------------------------------ A new circuit
        await byTest('circuit-new').first().click();
        await byTest('circuit-new-dialog').waitFor();
        check(
            'it starts with a breadboard and an Uno unless told otherwise',
            (await page
                .locator('[data-start="uno"]')
                .getAttribute('aria-checked')) === 'true',
        );
        await page.getByLabel('Title').fill(TITLE);
        await byTest('circuit-new-make').click();
        await page.waitForURL(/\/circuits\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/boards/${ref}`));

        const board = boardOn(page);
        await board.ready();
        const started = await boardKept(page, ref);
        check(
            'a half breadboard and an Uno are on it',
            started.bb?.symbol === 'bb_half' &&
                started.uno?.symbol === 'bb_uno',
            JSON.stringify(Object.values(started).map((item) => item.symbol)),
        );
        check(
            'it is for wiring, not presenting: no slides',
            (await page.getByRole('button', { name: /Present/ }).count()) === 0,
        );

        await byTest('tool-shapes').click();
        await byTest('shape-flyout').waitFor();
        check(
            'its parts come first in the library, open',
            (await byTest('shape-flyout')
                .locator('[data-test$="-toggle"]')
                .first()
                .getAttribute('data-test')) === 'breadboard-toggle' &&
                (await byTest('tool-symbol:bb_resistor').isVisible()),
        );
        check(
            "and only they: none of a board's shapes, and the way to have them",
            (await byTest('tool-rect').count()) === 0 &&
                (await byTest('electrical-toggle').count()) === 0 &&
                (await byTest('board-tools-library').isVisible()),
        );
        await page.keyboard.press('Escape');
        await byTest('shape-flyout').waitFor({ state: 'hidden' });

        // ---------------- What a circuit is built with, and nothing more
        const bar = byTest('shape-library');
        check(
            'the tools are Select, Wire and the parts: no notes, pens, pictures or templates',
            (await bar.locator('[data-test="tool-select"]').count()) === 1 &&
                (await bar.locator('[data-test="tool-arrow"]').count()) === 1 &&
                (await bar.locator('[data-test="tool-sticky"]').count()) ===
                    0 &&
                (await bar.locator('[data-test="tool-draw"]').count()) === 0 &&
                (await byTest('open-image-picker').count()) === 0 &&
                (await byTest('board-templates').count()) === 0,
        );
        await page.keyboard.press('s');
        await page.keyboard.press('d');
        check(
            'and the keys for those put away pick nothing',
            (await page
                .locator('[data-tool]')
                .first()
                .getAttribute('data-tool')) === 'select',
        );
        check(
            'nothing picked: nothing to restyle or sketch the board with',
            (await byTest('restyle-board').count()) === 0 &&
                (await byTest('sketch-board').count()) === 0 &&
                (await byTest('inspector-lean').isVisible()),
        );

        // ------------------------- A resistor and an LED, wired to pin D9
        // Behind the scenes: placing parts by hand is the boards' own suites'.
        // The breadboard is at 700, 0: the resistor lies a5 to a9, the LED's
        // anode is on b9 and its cathode on b10
        const as = `App\\Mcp\\Servers\\UserServer::actingAs(App\\Models\\User::where('email', '${WHO}')->first())`;
        const jumper = (id, from, fromPin, to, toPin) =>
            `['id' => '${id}', 'kind' => 'arrow', 'from' => ['item' => '${from}', 'pin' => '${fromPin}'], 'to' => ['item' => '${to}', 'pin' => '${toPin}'], 'routing' => 'elbow', 'lineWidth' => 5]`;
        tinker(
            `${as}->tool(App\\Mcp\\Tools\\Boards\\UpdateBoard::class, ['ref_id' => '${ref}', 'add_items' => [
            ['id' => 'r1', 'kind' => 'symbol', 'symbol' => 'bb_resistor', 'x' => 820, 'y' => 80, 'text' => "R1\\n220"],
            ['id' => 'd1', 'kind' => 'symbol', 'symbol' => 'bb_led', 'x' => 880, 'y' => 60, 'text' => "D1\\nred"],
            ${jumper('j1', 'uno', 'D9', 'bb', 'e5')},
            ${jumper('j2', 'bb', 'e10', 'uno', 'GND1')},
        ]])->assertOk(); echo 'ok';`.replace(/\n\s*/g, ' '),
        );

        const pin = byTest('breadboard-pin-D9');
        await soon('the wired pin shows on the bench, to set by hand', () =>
            pin.isVisible(),
        );
        await pin.getByRole('tab', { name: 'HIGH' }).click();
        await soon(
            'set HIGH, it drives the LED through the resistor: about 13 mA',
            async () =>
                /^1[0-5] mA$/.test(
                    (await pin.innerText()).split('\n').pop().trim(),
                ),
            () => pin.innerText(),
        );
        check(
            'and nothing on the bench is warned about',
            (await byTest('breadboard-warnings').count()) === 0 &&
                (await byTest('breadboard-error').count()) === 0,
        );

        // ------------------ Trouble shown on the board, not only in the panel
        // R1 made 10 Ω: far too little for the LED, and for the pin
        const update = (changes) =>
            tinker(
                `${as}->tool(App\\Mcp\\Tools\\Boards\\UpdateBoard::class, ['ref_id' => '${ref}', ${changes}])->assertOk(); echo 'ok';`,
            );
        const tags = () =>
            page.evaluate(() =>
                window.Konva.stages[0]
                    .find('Text')
                    .map((text) => text.text())
                    .filter((text) => /mA!$|^Resetting$/.test(text)),
            );
        update(`'update_items' => [['id' => 'r1', 'text' => "R1\\n10"]]`);
        await soon(
            'a resistor far too small: the pin is marked with what it is asked for, and the board resetting',
            async () => {
                const shown = await tags();

                return (
                    shown.some((text) => text.endsWith('mA!')) &&
                    shown.includes('Resetting')
                );
            },
            tags,
        );
        update(`'update_items' => [['id' => 'r1', 'text' => "R1\\n220"]]`);
        await soon(
            'put back, the marks go',
            async () => !(await tags()).length,
            tags,
        );

        // -------------------- A part put off the bench: it grows round it
        const before = (await boardKept(page, ref)).bench;
        update(
            `'add_items' => [['id' => 'm9', 'kind' => 'symbol', 'symbol' => 'bb_motor', 'x' => 2400, 'y' => 0, 'text' => "M9\\n15"]]`,
        );
        const after = await until(async () => {
            const bench = (await boardKept(page, ref)).bench;

            return bench && bench.x + bench.width >= 2400 + 120 ? bench : null;
        });
        check(
            'a part put off the bench: the bench grows to hold it',
            !!after && after.x === before.x && after.width > before.width,
            JSON.stringify([before?.width, after?.width]),
        );

        // ----------------------- The bench, picked: nothing about slides
        await byTest('layer-group-bench').click();
        await byTest('inspector-title').waitFor();
        check(
            'the bench, picked, offers nothing about slides, notes or animations',
            (await byTest('slide-settings').count()) === 0 &&
                (await byTest('slide-animations').count()) === 0 &&
                (await byTest('prop-pdf-hidden').count()) === 0 &&
                (await byTest('style-chip').count()) === 0 &&
                (await byTest('sketch-config').count()) === 0,
        );

        // ------------------------------- A part picked: what it looks like
        // From its row in Layers, which the breadboard's panel lies over the
        // foot of: picked as a click there picks it
        await byTest('layer-r1').dispatchEvent('click');
        await byTest('part-model').locator('canvas').waitFor();
        check(
            'a part picked shows in 3D, as its value says',
            (await byTest('part-model').innerText()).includes(
                'A 220 Ω resistor',
            ),
            await byTest('part-model').innerText(),
        );
        check(
            'kept at its true size: no handles to stretch it, only to turn it',
            await page.evaluate(() => {
                const handles = window.Konva.stages[0].findOne('Transformer');

                return !handles.resizeEnabled() && handles.rotateEnabled();
            }),
        );
        check(
            'and only where it is, not how big, to the pixel',
            (await byTest('prop-x').count()) === 1 &&
                (await byTest('prop-width').count()) === 0,
        );
        const looks = async () =>
            (await byTest('style-chip').count()) +
            (await byTest('stroke-chip').count()) +
            (await byTest('sketch-config').count()) +
            (await byTest('item-animation').count());
        check(
            'with no style, line, sketch look or animation to give it',
            (await looks()) === 0,
            String(await looks()),
        );

        // The board's tools wanted after all: all of them, and back again
        await byTest('breadboard-board-tools').click();
        await soon(
            'board tools on: the notes, pens and pictures are back, and its look',
            async () =>
                (await bar.locator('[data-test="tool-sticky"]').isVisible()) &&
                (await bar.locator('[data-test="tool-draw"]').isVisible()) &&
                (await byTest('open-image-picker').isVisible()) &&
                (await byTest('style-chip').isVisible()) &&
                (await byTest('sketch-config').isVisible()) &&
                (await byTest('breadboard-board-tools').getAttribute(
                    'aria-pressed',
                )) === 'true',
        );
        await byTest('breadboard-board-tools').click();
        await soon(
            'put away again, they go',
            async () =>
                (await bar.locator('[data-test="tool-sticky"]').count()) ===
                    0 && (await looks()) === 0,
        );

        // Its value chosen from those it comes in, in a list under it
        // apart from its name above: typing only finds one
        const part = await page.evaluate(() => {
            const stage = window.Konva.stages[0];
            const box = stage
                .findOne((node) => node.id && node.id() === 'r1')
                .getClientRect();
            const canvas = stage.container().getBoundingClientRect();

            return {
                x: canvas.x + box.x + box.width / 2,
                y: canvas.y + box.y + box.height / 2,
                bottom: canvas.y + box.y + box.height,
            };
        });
        await page.mouse.dblclick(part.x, part.y);
        const chooser = byTest('value-chooser');
        await chooser.waitFor();
        const finding = page.locator('[data-pick-search]');
        await finding.waitFor();
        check(
            "a part's value is chosen in a list of its own, under the part",
            (await chooser.boundingBox()).y >= part.bottom &&
                (await page.locator('[data-pick="220 Ω"]').count()) === 1,
            JSON.stringify([await chooser.boundingBox(), part]),
        );
        await finding.fill('123');
        await soon(
            'typing finds one, and adds none of its own',
            async () =>
                (await page.locator('[data-pick-new]').count()) === 0 &&
                /None of them is that/.test(
                    await page.locator('[data-pick-or-add]').innerText(),
                ),
        );
        await finding.fill('4.7');
        await page.locator('[data-pick="4.7 kΩ"]').click();
        await chooser.waitFor({ state: 'detached' });
        await soon('and the one chosen is its value', async () =>
            (await byTest('symbol-value').innerText()).includes('4.7 kΩ'),
        );
        await byTest('part-model-larger').click();
        await byTest('part-model-dialog').locator('canvas').waitFor();
        check(
            'and larger, in a dialog of its own',
            (await byTest('part-model-dialog').innerText()).includes('R1'),
        );
        await page.keyboard.press('Escape');
        await byTest('part-model-dialog').waitFor({ state: 'detached' });

        // ------------------------ A note's board picker offers circuits
        const offered = await page.evaluate(
            async () =>
                (
                    await (
                        await fetch('/boards/pick', {
                            headers: { Accept: 'application/json' },
                        })
                    ).json()
                ).boards,
        );
        check(
            "a note's board picker offers the circuit, called one",
            offered.some(
                (board) => board.ref_id === ref && board.kind === 'circuit',
            ),
            JSON.stringify(offered.slice(0, 3)),
        );

        // ------------------------------------------- A plain board has none
        await open(page, `${base}/demo/konva`);
        await byTest('tool-shapes').click();
        await byTest('shape-flyout').waitFor();
        check(
            'a plain board offers circuit symbols but no breadboard parts',
            (await byTest('breadboard-toggle').count()) === 0 &&
                (await byTest('electrical-toggle').count()) === 1 &&
                (await byTest('breadboard-panel').count()) === 0,
        );
    },
    // It opens on the list, which has no canvas
    { canvas: false },
);
