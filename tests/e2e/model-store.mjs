// The admins' parts store: the system's own designs, each turned in 3D. A
// battery pack is made of two of them -- a holder and its AA cells -- so it
// says it uses them, and the cell says the packs use it. And each part and
// symbol drawn in 2D.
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
            (problem) => !/failed: WebSocket is closed/.test(problem),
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
            (await byTest('drawing-bb_led').locator('svg').count()) === 1 &&
                (await byTest('drawing-resistor').locator('svg path').count()) >
                    0,
        );
        quiet(ctx);
    },
    // It opens on a page with no board
    { canvas: false },
);
