// The admins' parts store: the system's own designs, each turned in 3D. A
// battery pack is made of two of them -- a holder and its AA cells -- so it
// says it uses them, and the cell says the packs use it. And each part and
// symbol drawn in 2D. A part's drawing changed here is drawn so for everyone
// -- its colour filled from its value -- and taken back; a part's 3D model
// opens in the designs builder, said to be the system's own.
import { open, runBoard, tinker } from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';

/**
 * Building a design holds the page long enough that the live socket's first
 * handshake can be cut off and made again: not what these checks are about.
 */
const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) =>
                !/failed: WebSocket is closed/.test(problem) &&
                // A drawing refused, as it is meant to be
                !/status of 422 .*\/admin\/models\/art\//.test(problem),
        ),
    );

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

        // The page is the admins': this account is one while the suite runs
        const was = tinker(
            `echo App\\Models\\User::where('email', '${EMAIL}')->value('is_admin') ? 'true' : 'false';`,
        );
        admin('true');
        afterwards(() => admin(was));

        await open(page, `${base}/admin/models`);
        await byTest('model').locator('canvas').waitFor();
        check(
            'it opens on a system design, turned in 3D',
            (await byTest('model').innerText()).includes('AA cell'),
            await byTest('model').innerText(),
        );

        await page
            .getByRole('navigation', { name: 'System designs' })
            .getByRole('button', { name: /^SMD LED/ })
            .click();
        await soon(
            'a part in other colours is one entry, each colour an option, RGB too',
            async () => {
                const options = await byTest('model').innerText();

                return ['0805 red', '0805 green', '5050 RGB'].every((option) =>
                    options.includes(option),
                );
            },
            () => byTest('model').innerText(),
        );
        check(
            'it says what the part is for',
            (await byTest('model-use').innerText()).includes('resistor'),
            await byTest('model-use').innerText(),
        );

        await byTest('option-system:smd_led_rgb').click();
        await soon(
            'and what the option picked does',
            async () =>
                (await byTest('model-option').innerText()).includes(
                    'mix any colour',
                ),
            () => byTest('model-option').innerText(),
        );

        await byTest('model-bb_battery_2aa').click();
        await soon(
            'a battery pack is its holder and its AA cells put together',
            async () => {
                const uses = await byTest('model-uses').innerText();

                return (
                    uses.includes('AA cell holder, 2 cells') &&
                    uses.includes('AA cell')
                );
            },
            () => byTest('model-uses').innerText(),
        );

        await byTest('model-uses')
            .getByText('AA cell', { exact: true })
            .click();
        await soon(
            'and the cell says which packs use it',
            async () => {
                const usedBy = await byTest('model-used-by').innerText();

                return (
                    usedBy.includes('2 × AA battery pack') &&
                    usedBy.includes('4 × AA battery pack')
                );
            },
            () => byTest('model-used-by').innerText(),
        );
        await byTest('model').locator('canvas').waitFor();

        // ------------------------------------------- And each one in 2D
        await byTest('store-2d').click();
        await byTest('store-drawings').waitFor();
        check(
            'in 2D, a breadboard part is drawn as it looks, a symbol as the board draws it',
            (await byTest('drawing-bb_led')
                .locator('[data-test="drawing-picture"] svg')
                .count()) === 1 &&
                (await byTest('drawing-resistor')
                    .locator('[data-test="drawing-picture"] svg path')
                    .count()) > 0,
        );

        // ---------------------------------------- A drawing changed, and back
        // Left as they were: the drawing made here, and a 3D design and the
        // store's project if this made them
        const had = tinker(
            `echo json_encode(['design' => App\\Models\\Design\\Design::where('system_name', 'model:bb_led')->exists(), 'project' => App\\Models\\AppSetting::read('parts-store.project')]);`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\PartArt::where('svg', 'like', '%e2e-mark%')->get()->each->delete();
                ${JSON.parse(had).design ? '' : "App\\Models\\Design\\Design::where('system_name', 'model:bb_led')->get()->each->delete();"}
                ${JSON.parse(had).project ? '' : "App\\Models\\Project::find(App\\Models\\AppSetting::read('parts-store.project'))?->delete(); App\\Models\\AppSetting::whereKey('parts-store.project')->delete(); Illuminate\\Support\\Facades\\Cache::forget('app-setting:parts-store.project');"}
                echo 'ok';`.replace(/\n\s*/g, ' '),
            ),
        );
        const svg = (inside) => ({
            name: 'led.svg',
            mimeType: 'image/svg+xml',
            buffer: Buffer.from(
                `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="0 0 60 60"><!-- e2e-mark -->${inside}</svg>`,
            ),
        });

        await byTest('drawing-change-bb_led').click();
        await byTest('art-editor').waitFor();
        check(
            'it starts from the built drawing, its colour a word its value fills',
            (await byTest('art-source').innerText()).includes('{{colour}}'),
        );
        await byTest('art-file').setInputFiles(
            svg('<rect onclick="alert(1)" width="9" height="9"/>'),
        );
        await byTest('art-save').click();
        await soon('one that would run something is not kept', async () =>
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
                (await byTest('drawing-changed-bb_led').count()) === 1 &&
                (await byTest('drawing-bb_led')
                    .locator(
                        '[data-test="drawing-picture"] circle[fill="#ef4444"]',
                    )
                    .count()) === 1,
            () => byTest('drawing-bb_led').innerHTML(),
        );

        await byTest('drawing-change-bb_led').click();
        await byTest('art-reset').click();
        await byTest('art-editor').waitFor({ state: 'detached' });
        await soon(
            'taken back, the built drawing again',
            async () =>
                (await byTest('drawing-changed-bb_led').count()) === 0 &&
                (await byTest('drawing-bb_led')
                    .locator('[data-test="drawing-picture"] circle')
                    .count()) === 0,
        );

        // --------------------------- A 3D model opened in the designs builder
        await byTest('store-3d').click();
        await byTest('model-bb_led').click();
        await byTest('model-change').click();
        await page.waitForURL(/\/designs\/[a-z0-9]+$/);
        await soon(
            "it opens in the builder, said to be the system's own, its colours by name",
            async () => {
                const said = await byTest('design-system').innerText();

                return (
                    said.includes('3D model of the LED') &&
                    said.includes('chip')
                );
            },
            () => byTest('design-system').innerText(),
        );
        // Off it before it is cleared away
        await open(page, `${base}/dashboard`);
        quiet(ctx);
    },
    // It opens on a page with no board
    { canvas: false },
);
