// A part's 3D doing what it does: on the Parts page, shown working at a
// click -- a bulb lit and dimmed, a pot's knob turned end to end -- and, on a
// circuit, the part picked as it is there: a bulb on a battery lit, a pot's
// knob where the panel turns it. How far along its moving pieces are is on
// the 3D (`data-motion`), as a person sees it move. With its room's lights
// put out, what shines is seen in the dark: how bright the 3D is, as a
// person sees it.
import { open, quiet, removeAt, runBoard, tinker } from './harness.mjs';

const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const as = `App\\Mcp\\Servers\\UserServer::actingAs(App\\Models\\User::where('email', '${WHO}')->first())`;
const TITLE = `Part motion ${Date.now().toString().slice(-6)}`;

tinker(
    `${as}->tool(App\\Mcp\\Tools\\Boards\\CreateCircuit::class, ['title' => '${TITLE}'])->assertOk(); echo 'ok';`,
);
const ref = tinker(
    `echo App\\Models\\Board\\Board::where('title', '${TITLE}')->value('ref_id');`,
).trim();

await runBoard(
    '/parts/bb_bulb',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        afterwards(() => removeAt(page, `/boards/${ref}`));

        const view = byTest('part-model-view');
        const along = (within) =>
            within
                .locator('[data-motion]')
                .getAttribute('data-motion')
                .then(Number)
                .catch(() => NaN);

        // ------------------------------------------- Shown working, at a click
        await view.locator('canvas').waitFor();
        check('a bulb shown still is dark', (await along(view)) === 0);
        await view.locator('[data-test="part-model-play"]').click();
        await soon(
            'shown working, it lights up',
            async () => (await along(view)) > 0.8,
        );
        await soon('and dims again', async () => (await along(view)) < 0.2);
        await view.locator('[data-test="part-model-play"]').click();
        check('and stops at a click', (await along(view)) === 0);

        // How bright the 3D is, 0 to 255, over all of it
        const brightness = (within) =>
            within.locator('canvas').evaluate((canvas) => {
                const small = document.createElement('canvas');
                small.width = 64;
                small.height = 48;
                const drawn = small.getContext('2d');
                drawn.drawImage(canvas, 0, 0, 64, 48);
                const dots = drawn.getImageData(0, 0, 64, 48).data;
                let sum = 0;

                for (let at = 0; at < dots.length; at += 4) {
                    sum +=
                        0.2126 * dots[at] +
                        0.7152 * dots[at + 1] +
                        0.0722 * dots[at + 2];
                }

                return sum / (dots.length / 4);
            });
        // How much redder than blue it is, over all of it: a warm light's
        const warmth = (within) =>
            within.locator('canvas').evaluate((canvas) => {
                const small = document.createElement('canvas');
                small.width = 64;
                small.height = 48;
                const drawn = small.getContext('2d');
                drawn.drawImage(canvas, 0, 0, 64, 48);
                const dots = drawn.getImageData(0, 0, 64, 48).data;
                let sum = 0;

                for (let at = 0; at < dots.length; at += 4) {
                    sum += dots[at] - dots[at + 2];
                }

                return sum / (dots.length / 4);
            });
        const lights = view.locator('[data-test="part-model-lights"]');
        check('the room is lit', (await brightness(view)) > 150);
        await lights.click();
        await soon(
            'with its lights out the room is dark',
            async () => (await brightness(view)) < 60,
            () => brightness(view),
        );
        await soon(
            'and the bulb is lit in it, to be seen',
            async () => (await along(view)) > 0.8,
        );
        await soon(
            'its light warm, as a filament shines',
            async () => (await along(view)) > 0.95,
        );
        const warm = await warmth(view);
        await view.locator('[data-test="part-model-tint"]').click();
        await soon('and dims again', async () => (await along(view)) < 0.5);
        await soon(
            'made white, its light is whiter',
            async () =>
                (await along(view)) > 0.95 && (await warmth(view)) < warm * 0.6,
            async () => `${await warmth(view)} against ${warm}`,
        );
        await view.locator('[data-test="part-model-tint"]').click();
        await lights.click();
        await view.locator('[data-test="part-model-play"]').click();
        await soon(
            'with them on again the room is as it was',
            async () => (await brightness(view)) > 150,
            () => brightness(view),
        );

        // A display counts, its segments lit a digit at a time
        await open(page, `${base}/parts/system:display_5161as`);
        await view.locator('canvas').waitFor();
        const lit = () =>
            view.locator('[data-motion]').getAttribute('data-motion');
        check('a display shown still is dark', !(await lit()).includes('1.00'));
        await view.locator('[data-test="part-model-play"]').click();
        const first = await soon(
            'shown working, it lights some of its segments',
            async () => ((await lit()).includes('1.00') ? await lit() : null),
        );
        await soon('and others in turn: it counts', async () => {
            const now = await lit();

            return now.includes('1.00') && now !== first;
        });
        await view.locator('[data-test="part-model-play"]').click();

        await open(page, `${base}/parts/bb_pot`);
        await view.locator('canvas').waitFor();
        check(
            'a pot shown still is as it is drawn, half way',
            (await along(view)) === 0.5,
        );
        await view.locator('[data-test="part-model-play"]').click();
        await soon(
            'its knob turned one way',
            async () => (await along(view)) > 0.9,
        );
        await soon('and the other', async () => (await along(view)) < 0.1);

        // ---------------------------------------- On a circuit, as it is there
        const update = (changes) =>
            tinker(
                `${as}->tool(App\\Mcp\\Tools\\Boards\\UpdateBoard::class, ['ref_id' => '${ref}', ${changes}])->assertOk(); echo 'ok';`,
            );
        const wire = (id, from, fromPin, to, toPin) =>
            `['id' => '${id}', 'kind' => 'arrow', 'from' => ['item' => '${from}', 'pin' => '${fromPin}'], 'to' => ['item' => '${to}', 'pin' => '${toPin}'], 'routing' => 'elbow', 'lineWidth' => 5]`;
        const symbol = (id, kind, x, y, text) =>
            `['id' => '${id}', 'kind' => 'symbol', 'symbol' => '${kind}', 'x' => ${x}, 'y' => ${y}, 'text' => "${text}"]`;
        update(
            `'add_items' => [
        ${symbol('bt', 'bb_battery_2aa', 0, 0, 'BT1\\n3V')},
        ${symbol('lp', 'bb_bulb', 400, 0, 'LP1\\n2.5V 0.3A')},
        ${wire('w1', 'bt', '+', 'lp', '1')},
        ${wire('w2', 'lp', '2', 'bt', '-')},
        ${symbol('rv', 'bb_pot', 0, 400, 'RV1\\n10k')},
    ]`.replace(/\n\s*/g, ' '),
        );
        await open(page, `${base}/circuits/${ref}`);
        const picked = byTest('part-model');
        await byTest('layer-lp').dispatchEvent('click');
        await picked.locator('canvas').waitFor();
        await soon(
            'a bulb picked on a battery is lit in 3D, as the bench says',
            async () => (await along(picked)) > 0.6,
            () => along(picked),
        );

        await picked.locator('[data-test="part-model-lights"]').click();
        await soon(
            'with its lights out, a picked bulb is seen lit in the dark, the room far darker than lit (over its volts it shines brighter)',
            async () =>
                (await brightness(picked)) < 120 && (await along(picked)) > 0.6,
            () => brightness(picked),
        );
        await picked.locator('[data-test="part-model-lights"]').click();

        await byTest('layer-rv').dispatchEvent('click');
        await soon(
            'a pot picked sits at its knob, half way',
            async () => (await along(picked)) === 0.5,
        );
        const knob = byTest('breadboard-knob-RV1');
        check(
            'a pot shines nowhere, so has no lights to put out',
            (await picked
                .locator('[data-test="part-model-lights"]')
                .count()) === 0,
        );
        await knob.focus();
        await page.keyboard.press('Home');
        await soon(
            'turned right down in the panel, its knob turns in 3D',
            async () => (await along(picked)) === 0,
            () => along(picked),
        );

        // 3D pages opened one after another: a socket cut off as one opens
        quiet(ctx);
    },
    { canvas: false },
);
