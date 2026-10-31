// The Parts page: every part in one place, from its one record. Anyone reads
// it -- what a part is and is rated for, its kinds, what it is made of and
// used in, its drawing and its 3D design -- and nothing can be changed. An
// admin changes each of those in place, for everyone: what it is (a limit,
// a rating), its drawing (an SVG, its colour filled from its value; one
// that would run something refused), its 3D design (its text, refused while
// it can't be built) -- and puts the built-in back.
import { open, runBoard, tinker } from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';

await runBoard(
    '/dashboard',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const admin = (on) =>
            tinker(
                `App\\Models\\User::where('email', '${EMAIL}')->update(['is_admin' => ${on}]); echo 'ok';`,
            );
        const was = tinker(
            `echo App\\Models\\User::where('email', '${EMAIL}')->value('is_admin') ? 'true' : 'false';`,
        );
        // Left as they were: what this changes, and the store's project if this made it
        const had = JSON.parse(
            tinker(
                `echo json_encode(['design' => App\\Models\\Design\\Design::where('system_name', 'model:bb_led')->exists(), 'data' => App\\Models\\Design\\PartData::where('part', 'bb_led')->exists(), 'project' => App\\Models\\AppSetting::read('parts-store.project')]);`,
            ),
        );
        afterwards(() => {
            admin(was);
            tinker(
                `App\\Models\\Design\\PartArt::where('svg', 'like', '%e2e-mark%')->get()->each->delete();
                ${had.design ? '' : "App\\Models\\Design\\Design::where('system_name', 'model:bb_led')->get()->each->delete();"}
                ${had.data ? '' : "App\\Models\\Design\\PartData::where('part', 'bb_led')->get()->each->delete();"}
                ${had.project ? '' : "App\\Models\\Project::find(App\\Models\\AppSetting::read('parts-store.project'))?->delete(); App\\Models\\AppSetting::whereKey('parts-store.project')->delete(); Illuminate\\Support\\Facades\\Cache::forget('app-setting:parts-store.project');"}
                echo 'ok';`.replace(/\n\s*/g, ' '),
            );
        });

        // ---------------------------------------------- Read by anyone
        admin('false');
        await open(page, `${base}/parts/bb_led`);
        await byTest('part').waitFor();
        check(
            'a part opens from its address: what it is and its ratings',
            (await byTest('part-title').innerText()) === 'LED' &&
                /Forward current/.test(
                    await byTest('part-ratings-all').innerText(),
                ) &&
                /blue/i.test(await byTest('part-variants').innerText()) &&
                /20 mA/.test(await byTest('part-limits').innerText()),
            await byTest('part').innerText(),
        );
        check(
            'and nothing of it can be changed by one who is not an admin',
            (await byTest('part-edit-about').count()) === 0,
        );

        await soon(
            'how it looks: drawn on a breadboard, its symbol on a schematic, in 3D, side by side',
            async () =>
                (await byTest('part-drawing').locator('svg').count()) === 1 &&
                /triangle|LED/i.test(
                    await byTest('part-schematic').innerText(),
                ),
        );
        await byTest('part-model-view').locator('canvas').waitFor();
        check(
            'and in 3D beside them, as a picked part shows',
            (await byTest('part-model-view').locator('canvas').count()) === 1,
        );

        // A symbol, and the parts that can be used as it
        await byTest('symbol-battery').click();
        await soon(
            'a symbol lists the parts that can be used as it',
            async () =>
                (await byTest('symbol-title').innerText()) === 'Battery' &&
                (await byTest('symbol-part-bb_battery_9v').count()) === 1 &&
                (await byTest('symbol-part-bb_battery_cr2032').count()) === 1 &&
                (await byTest('symbol-part-system:aa_cell').count()) === 1 &&
                (await byTest('symbol-drawing').locator('svg').count()) === 1,
        );
        check(
            "and the symbol's own address is its",
            page.url().endsWith('/parts/symbol:battery'),
            page.url(),
        );

        // A family, one entry with its kinds; what it is made of, and back
        await byTest('symbol-part-bb_battery_2aa').click();
        await soon(
            'a battery is one entry, its kinds to choose, what it is made of said',
            async () =>
                (await byTest('part-title').innerText()) === 'Battery' &&
                (await byTest('option-bb_battery_cr2032').count()) === 1 &&
                /AA cell/.test(await byTest('part-uses').innerText()),
        );
        await byTest('part-uses').getByText('AA cell', { exact: true }).click();
        await soon(
            'a piece says what it is used in',
            async () =>
                /2 × AA/.test(await byTest('part-used-by').innerText()) &&
                /1\.5 V/.test(await byTest('part-ratings-all').innerText()),
        );
        check(
            'and its address follows it',
            page.url().endsWith('/parts/system:aa_cell'),
            page.url(),
        );

        // Many kinds, long-named -- the jumper wires: chosen from a list, the
        // one picked always seen
        await open(page, `${base}/parts/system:jumper_dupont_mm`);
        await byTest('part').waitFor();
        check(
            'many kinds are a list to choose from, the one picked in sight',
            (await byTest('part-kinds').innerText()).trim() ===
                'Dupont male to male' &&
                (await page
                    .getByRole('tablist', { name: 'Its kinds' })
                    .count()) === 0,
            await byTest('part-kinds').innerText(),
        );
        await byTest('part-kinds').click();
        await byTest('option-system:jumper_alligator').click();
        await soon('and another chosen from it', async () =>
            page.url().endsWith('/parts/system:jumper_alligator'),
        );

        // Its 3D, as large as the window lets it be
        await byTest('part-model-larger').click();
        await byTest('part-model-dialog-view').locator('canvas').waitFor();
        check(
            'its 3D opens larger, near the whole window',
            ((await byTest('part-model-dialog-view').boundingBox())?.width ??
                0) > 900,
        );
        await page.keyboard.press('Escape');

        await byTest('part-find').fill('5050');
        await soon('found by what it is', async () =>
            /SMD LED/.test(
                await page
                    .getByRole('navigation', { name: 'Parts' })
                    .innerText(),
            ),
        );
        await byTest('part-find').fill('');

        // ------------------------------------------ Its values, as marked
        await open(page, `${base}/parts/bb_resistor`);
        await byTest('part').waitFor();
        check(
            'its values are a line, not a list: how many, and between what',
            /61 values, 10 Ω to 1 MΩ \(the E12 series\)/.test(
                await byTest('part-values').innerText(),
            ),
            await byTest('part-values').innerText(),
        );
        await byTest('part-values-chart').waitFor();
        check(
            'each further down, with its bands',
            (await byTest('part-values-chart').locator('li').count()) === 61 &&
                (await byTest('part-values-chart')
                    .locator('[data-test="marking"]')
                    .count()) === 61,
        );
        await byTest('part-values-chart').getByText('4.7 kΩ').click();
        await soon(
            'a value chosen: its bands said in words, and read back the other way',
            async () =>
                /yellow 4, violet 7, red ×100, gold ±5%/.test(
                    await byTest('part-value-reads').innerText(),
                ) &&
                /4\.7 kΩ ±5%/.test(await byTest('reader-value').innerText()),
        );
        await open(page, `${base}/parts/bb_capacitor_ceramic`);
        await byTest('reader-code').fill('104');
        await soon('a capacitor read from its code: 104 is 100 nF', async () =>
            /100 nF/.test(await byTest('reader-value').innerText()),
        );

        // ---------------------------------------------- Changed by an admin
        admin('true');
        await open(page, `${base}/parts/bb_led`);
        await byTest('part-edit-about').click();
        await byTest('data-editor').waitFor();
        await byTest('data-limit-current').fill('lots');
        await byTest('data-save').click();
        await soon('a limit that is no amount is not kept', async () =>
            /format is invalid|valid/i.test(
                await byTest('data-problem').innerText(),
            ),
        );
        await byTest('data-limit-current').fill('25mA');
        await byTest('data-save').click();
        await byTest('data-editor').waitFor({ state: 'detached' });
        await soon(
            'what it is, changed in place: kept for everyone, and said to be changed',
            async () =>
                /25 mA/.test(await byTest('part-limits').innerText()) &&
                (await byTest('part-changed-about').count()) === 1 &&
                tinker(
                    "echo App\\Models\\Design\\PartData::where('part', 'bb_led')->value('data')['limits']['current'] ?? '';",
                ) === '25mA',
        );
        await byTest('part-edit-about').click();
        await byTest('data-reset').click();
        await soon(
            'and put back as it is built',
            async () =>
                /20 mA/.test(await byTest('part-limits').innerText()) &&
                (await byTest('part-changed-about').count()) === 0,
        );

        // Its drawing, in place
        const svg = (inside) => ({
            name: 'led.svg',
            mimeType: 'image/svg+xml',
            buffer: Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="0 0 60 60"><!-- e2e-mark -->${inside}</svg>`,
            ),
        });
        await byTest('part-edit-drawing').click();
        await byTest('art-editor').waitFor();
        check(
            'its drawing starts from the built one, its colour a word its value fills',
            (await byTest('art-source').innerText()).includes('{{colour}}'),
        );
        await byTest('art-file').setInputFiles(
            svg('<rect onclick="alert(1)" width="9" height="9"/>'),
        );
        await byTest('art-save').click();
        await soon('a drawing that would run something is not kept', async () =>
            /nothing in it that runs/.test(
                await byTest('art-problem').innerText(),
            ),
        );
        await byTest('art-file').setInputFiles(
            svg('<circle cx="30" cy="24" r="20" fill="{{colour}}"/>'),
        );
        await byTest('art-save').click();
        await byTest('art-editor').waitFor({ state: 'detached' });
        await soon(
            'kept, it is drawn so, its colour filled from its value',
            async () =>
                (await byTest('part-drawing')
                    .locator('circle[fill="#ef4444"]')
                    .count()) === 1,
        );
        await byTest('part-edit-drawing').click();
        await byTest('art-reset').click();
        await soon(
            'and back to the built one',
            async () =>
                (await byTest('art-editor').count()) === 0 &&
                (await byTest('part-drawing')
                    .locator('circle[fill="#ef4444"]')
                    .count()) === 0,
        );

        // Its 3D design, in place, from the same tab
        await byTest('part-edit-model').click();
        await byTest('model-editor').waitFor();
        const source = byTest('model-editor-source').locator('.cm-content');
        await source.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('// LED, e2e\nbody: sphere 5\nwrong: box 1');
        await soon(
            'a design that cannot be built is said, and cannot be kept',
            async () =>
                /Line 3/.test(
                    await byTest('model-editor-problem').innerText(),
                ) && (await byTest('model-editor-save').isDisabled()),
        );
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('// LED, e2e\nbody: sphere 5');
        await byTest('model-editor-save').click();
        await byTest('model-editor').waitFor({ state: 'detached' });
        await soon(
            'kept: the design that stands in for it, said to be changed',
            async () =>
                (await byTest('part-changed-model').count()) === 1 &&
                tinker(
                    "echo App\\Models\\Design\\Design::where('system_name', 'model:bb_led')->value('source');",
                ).includes('sphere 5'),
        );
        await byTest('part-edit-model').click();
        await byTest('model-editor-reset').click();
        await soon(
            'and back to the built one',
            async () =>
                (await byTest('part-changed-model').count()) === 0 &&
                tinker(
                    "echo App\\Models\\Design\\Design::where('system_name', 'model:bb_led')->count();",
                ) === '0',
        );

        // Every symbol has a part that is one, a mark on a schematic too:
        // ground's is an earth stud
        await byTest('symbol-ground').click();
        await soon(
            'even a mark on a schematic has a part that is one',
            async () => {
                const said = await byTest('symbol-parts').innerText();

                return (
                    /earth stud/i.test(said) &&
                    !/None in the app yet/.test(said)
                );
            },
            () => byTest('symbol-parts').innerText(),
        );
        await byTest('symbol-resistor').click();
        await soon(
            'and one has the breadboard part and the board parts used as it',
            async () =>
                (await byTest('symbol-part-bb_resistor').count()) === 1 &&
                (await byTest('symbol-part-system:resistor_0603').count()) ===
                    1,
        );

        // Off it before it is cleared away
        await open(page, `${base}/dashboard`);

        // What was refused, as it was meant to be, is not a problem here
        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) =>
                    // A page left while it builds its 3D models can cut off
                    // the live socket's first handshake: not what this is about
                    !/failed: WebSocket is closed/.test(problem) &&
                    !/status of 422 .*\/(parts\/bb_led\/data|admin\/models\/art\/bb_led)/.test(
                        problem,
                    ),
            ),
        );
    },
    { canvas: false },
);
