// A thing's program (#169): on its Program tab, the sketch made from its
// parts; an expert's own code typed between its "your own" marks, kept, and
// still there when it is made again; compiled on the server for an ESP32,
// its mistakes listed by line; changed outside its places, refused unless
// kept as a sketch of their own; then back to the made one. At a phone's
// width too.
import { open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `e2e sketch ${RUN}`;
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
        const mine = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Support\\Things\\ThingSketch::mineOf(App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->first()));`,
                ),
            );
        const code = () =>
            page.locator('[data-test="thing-sketch"] .cm-content');
        // The editor's whole text: CodeMirror draws only the lines in view
        const text = async () =>
            (await code().count())
                ? await code().evaluate(
                      (box) =>
                          box.cmTile?.root?.view?.state.doc.toString() ?? '',
                  )
                : '';
        // The cursor put at the end of a line of it, scrolled to, then typed at
        const atEndOf = async (line) => {
            const found = await code().evaluate((box, wanted) => {
                const view = box.cmTile?.root?.view;
                const at = view?.state.doc.toString().indexOf(wanted) ?? -1;

                if (!view || at < 0) {
                    return false;
                }

                const end = view.state.doc.lineAt(at).to;
                view.dispatch({
                    selection: { anchor: end },
                    scrollIntoView: true,
                });
                view.focus();

                return true;
            }, line);

            if (!found) {
                throw new Error(`no line "${line}" in the sketch`);
            }
        };

        await open(page, `${base}/things/${ref}?tab=program`);
        await soon(
            'its Program tab shows the sketch made from its parts',
            async () =>
                (await code().count()) === 1 &&
                (await text()).includes('void put_relay(float value)') &&
                (await text()).includes('THING_SECRET = "<its secret>"'),
            '',
            { timeout: 20000 },
        );
        check(
            'said to be made from its parts',
            ((await byTest('thing-sketch-kind').textContent()) ?? '').includes(
                'Made from its parts',
            ),
        );

        // ---- Its own code, typed between its marks, kept ----
        await atEndOf('// ---- your own: loop ----');
        await page.keyboard.press('Enter');
        await page.keyboard.type('if (r_knob > 3000) put_relay(1);');
        await byTest('thing-sketch-keep').click();
        await until(() => (mine().own.loop ?? '').includes('put_relay(1);'), {
            timeout: 10000,
        });
        check('its own code is kept, from between its marks', true);
        await soon(
            'kept, nothing left to keep',
            async () => await byTest('thing-sketch-keep').isDisabled(),
        );

        // Made again when a part is added: its own code still there
        tinker(
            `$t = App\\Models\\Thing\\Thing::where('ref_id', '${ref}')->first(); App\\Support\\Things\\ThingSetup::save($t, [...$t->partsOf(), ['name' => 'lamp', 'kind' => 'led', 'pins' => ['signal' => 'GPIO2']]]); echo 'ok';`,
        );
        await page.reload();
        await soon(
            'a part added, it is made again with its own code where it was',
            async () =>
                (await code().count()) === 1 &&
                (await text()).includes('void put_lamp(float value)') &&
                (await text()).includes('if (r_knob > 3000) put_relay(1);'),
            '',
            { timeout: 20000 },
        );

        // ---- Compiled on the server, for an ESP32 ----
        await byTest('thing-sketch-compile').click();
        await soon(
            'it compiles for an ESP32, its size said',
            async () => (await byTest('thing-sketch-compiled').count()) === 1,
            async () =>
                (await byTest('thing-sketch-said').count())
                    ? `said: ${await byTest('thing-sketch-said').innerText()}`
                    : 'still compiling',
            { timeout: 240000 },
        );

        // A mistake: listed by its line, the line marked
        await atEndOf('if (r_knob > 3000) put_relay(1);');
        await page.keyboard.press('Enter');
        await page.keyboard.type('put_lamb(1);');
        await byTest('thing-sketch-compile').click();
        await soon(
            'a mistake is listed by its line',
            async () =>
                /Line \d+: .*put_lamb/.test(
                    (await byTest('thing-sketch-problems').count())
                        ? await byTest('thing-sketch-problems').innerText()
                        : '',
                ),
            async () =>
                (await byTest('thing-sketch-said').count())
                    ? `said: ${await byTest('thing-sketch-said').innerText()}`
                    : 'still compiling',
            { timeout: 240000 },
        );
        await page.screenshot({ path: `${SHOTS}/thing-sketch-problem.png` });
        // Compile has the focus now: back into the sketch, at the mistake
        await atEndOf('put_lamb(1);');
        for (let i = 0; i < 'put_lamb(1);'.length; i++) {
            await page.keyboard.press('Backspace');
        }

        // A warning: said by its line, and it still compiles
        await page.keyboard.type('int spare = 1;');
        await byTest('thing-sketch-compile').click();
        // What the page shows under the sketch, when it isn't what was looked for
        const under = async () =>
            `under it: ${(
                await page
                    .locator(
                        '[data-test="thing-sketch-said"], [data-test="thing-sketch-problems"], [data-test="thing-sketch-warnings"], [data-test="thing-sketch-compiled"]',
                    )
                    .allInnerTexts()
            ).join(
                ' | ',
            )} | typed: ${(await text()).match(/.*spare.*/)?.[0] ?? 'none'}`;
        await soon(
            'a warning is listed by its line, and it still compiles',
            async () =>
                (await byTest('thing-sketch-compiled').count()) === 1 &&
                /Line \d+: .*unused variable .spare./.test(
                    (await byTest('thing-sketch-warnings').count())
                        ? await byTest('thing-sketch-warnings').innerText()
                        : '',
                ),
            under,
            { timeout: 240000 },
        );
        await atEndOf('int spare = 1;');
        for (let i = 0; i < 'int spare = 1;'.length; i++) {
            await page.keyboard.press('Backspace');
        }

        // ---- A library from the Arduino library list ----
        await byTest('thing-sketch-library-add').click();
        await byTest('thing-library-words').fill('ssd1306');
        await byTest('thing-library-look').click();
        const ssd = page.locator(
            '[data-test="thing-library-found"][data-name="Adafruit SSD1306"]',
        );
        await soon(
            'a library is found in the Arduino library list by words',
            async () => (await ssd.count()) === 1,
            '',
            { timeout: 120000 },
        );
        await ssd.getByRole('button', { name: 'Add' }).click();
        await until(
            () => (mine().libraries ?? []).includes('Adafruit SSD1306'),
            { timeout: 10000 },
        );
        check(
            'added, it is kept with the sketch',
            (
                (await byTest('thing-sketch-libraries').textContent()) ?? ''
            ).includes('Adafruit SSD1306'),
        );
        await page
            .getByRole('button', { name: 'Take Adafruit SSD1306 off' })
            .click();
        await until(() => (mine().libraries ?? []).length === 0, {
            timeout: 10000,
        });
        check('and taken off again', true);

        // ---- Changed outside its places: refused, unless it is theirs ----
        await atEndOf('const unsigned long MOST_relay = 3000;');
        await page.keyboard.type(' // longer');
        await byTest('thing-sketch-keep').click();
        await soon(
            'changed outside its places, it says which line',
            async () =>
                (await byTest('thing-sketch-said').count()) === 1 &&
                /Line \d+ was changed outside your own places/.test(
                    await byTest('thing-sketch-said').innerText(),
                ),
        );
        await byTest('thing-sketch-keep-own').click();
        await soon('kept as a sketch of their own', async () =>
            ((await byTest('thing-sketch-kind').textContent()) ?? '').includes(
                'Your own',
            ),
        );
        check(
            'its own, its secret asked for where it was hidden',
            (mine().whole ?? '').includes(
                'THING_SECRET = "{{THING_SECRET}}"',
            ) && (mine().whole ?? '').includes('// longer'),
        );

        await byTest('thing-sketch-more').click();
        await byTest('thing-sketch-made').click();
        await soon(
            'and back to the one made from its parts, its own code kept',
            async () =>
                (
                    (await byTest('thing-sketch-kind').textContent()) ?? ''
                ).includes('Made from its parts') &&
                !(await text()).includes('// longer') &&
                (await text()).includes('if (r_knob > 3000) put_relay(1);'),
        );
        await page.screenshot({ path: `${SHOTS}/thing-sketch.png` });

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
        await page.screenshot({ path: `${SHOTS}/thing-sketch-phone.png` });

        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                // The change outside its places is refused on purpose (422)
                (problem) =>
                    !/WebSocket is closed|status of 422.*\/sketch\)/.test(
                        problem,
                    ),
            ),
        );
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
