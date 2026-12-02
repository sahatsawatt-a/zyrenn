// Shapes put together and words made paths (#210): two shapes merged, cut,
// overlapped and their overlap left out -- each one path, undone in one
// step -- and words, and a box with words in it, turned into paths read
// from the font itself.
import { boardKept, open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const SAVED = { timeout: 15000 };
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

await runBoard(
    '/boards',
    async (b) => {
        const { page, soon, afterwards, screenOf } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

        const ref = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${user})->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Shape ops ${RUN}', 'items' => [
                ['id' => 'r', 'kind' => 'rect', 'text' => 'GPM', 'x' => 100, 'y' => 100, 'width' => 200, 'height' => 120, 'fill' => '#e31b23', 'fontSize' => 32],
                ['id' => 'e', 'kind' => 'ellipse', 'x' => 220, 'y' => 150, 'width' => 160, 'height' => 160, 'fill' => '#1f6fe0'],
                ['id' => 't', 'kind' => 'text', 'text' => 'SELF STORAGE', 'x' => 100, 'y' => 380, 'width' => 400, 'fontFamily' => 'display', 'fontSize' => 40, 'color' => '#0b2a5b']]]);
             echo ${user}->boards()->where('title', 'Shape ops ${RUN}')->value('ref_id');`.replace(
                /\n\s*/g,
                ' ',
            ),
        );

        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${base}/boards/${ref}`);
        await b.ready();

        const items = async () => Object.values(await boardKept(page, ref));
        const click = async (x, y, shift = false) => {
            const spot = await screenOf(x, y);

            if (shift) {
                await page.keyboard.down('Shift');
            }

            await page.mouse.click(spot.x, spot.y);

            if (shift) {
                await page.keyboard.up('Shift');
            }
        };
        /** Both shapes chosen: the box, then the circle. */
        const chooseBoth = async () => {
            await page.keyboard.press('Escape');
            await click(140, 120);
            await click(330, 280, true);
            await page.locator('[data-test="shape-unite"]').waitFor();
        };

        for (const [op, says] of [
            ['unite', 'merged'],
            ['subtract', 'cut out of the box'],
            ['intersect', 'kept where they overlap'],
            ['exclude', 'kept where they don’t overlap'],
        ]) {
            await chooseBoth();
            await page.locator(`[data-test="shape-${op}"]`).click();
            await soon(
                `the box and the circle ${says}: one path in the box's red`,
                async () => {
                    const kept = await items();
                    const paths = kept.filter((item) => item.kind === 'path');

                    return (
                        paths.length === 1 &&
                        !kept.some(
                            (item) => item.id === 'r' || item.id === 'e',
                        ) &&
                        paths[0].fill === '#e31b23' &&
                        paths[0].d.length > 20
                    );
                },
                JSON.stringify((await items()).map((item) => item.kind)),
                SAVED,
            );

            if (op === 'intersect') {
                const [overlap] = (await items()).filter(
                    (item) => item.kind === 'path',
                );

                await soon(
                    'what they share is only the corner where they overlap',
                    async () =>
                        overlap.x >= 219 &&
                        overlap.y >= 149 &&
                        overlap.width < 85,
                    JSON.stringify(overlap),
                );
            }

            await page.screenshot({
                path: `${SHOTS}/board-shape-ops-${op}.png`,
            });
            await page.keyboard.press('Control+z');
            await soon(
                `one undo puts the box and the circle back (${op})`,
                async () => {
                    const kept = await items();

                    return (
                        kept.some((item) => item.id === 'r') &&
                        kept.some((item) => item.id === 'e') &&
                        !kept.some((item) => item.kind === 'path')
                    );
                },
                '',
                SAVED,
            );
        }

        // ------------------------------------------------- words as paths
        await page.keyboard.press('Escape');
        await click(160, 405);
        await page.locator('[data-test="shape-outline"]').click();
        await soon(
            'the words become one path of their letters, in their colour',
            async () => {
                const kept = await items();
                const words = kept.find(
                    (item) => item.kind === 'path' && item.y > 350,
                );

                return (
                    !kept.some((item) => item.id === 't') &&
                    !!words &&
                    words.fill === '#0b2a5b' &&
                    words.width > 200 &&
                    // Twelve letters' curves: a long path
                    words.d.length > 1500
                );
            },
            JSON.stringify(
                (await items()).find((item) => item.kind === 'path'),
            ),
            SAVED,
        );

        // ------------------------------------------- broken apart again
        // The word's path is still chosen: a shape for each letter, the
        // middle of an O or an A kept in its letter
        await page.locator('[data-test="shape-split"]').click();
        await soon(
            'broken apart, the word is a shape for each of its 11 letters, holes kept',
            async () => {
                const letters = (await items()).filter(
                    (item) => item.kind === 'path' && item.y > 350,
                );

                return (
                    letters.length === 11 &&
                    letters.every((item) => item.fill === '#0b2a5b') &&
                    letters.filter(
                        (item) => (item.d.match(/M/g) ?? []).length >= 2,
                    ).length >= 2
                );
            },
            JSON.stringify(
                (await items())
                    .filter((item) => item.kind === 'path')
                    .map((item) => (item.d.match(/M/g) ?? []).length),
            ),
            SAVED,
        );
        await page.screenshot({ path: `${SHOTS}/board-shape-ops-split.png` });

        // Each letter is picked up by itself
        await page.keyboard.press('Escape');
        const [first] = (await items())
            .filter((item) => item.kind === 'path' && item.y > 350)
            .sort((a, b) => a.x - b.x);

        await click(first.x + first.width / 2, first.y + first.height / 2);
        await soon('a tap on a letter picks up that letter alone', () =>
            page.evaluate(
                () =>
                    window.Konva.stages[0]
                        .find('Transformer')
                        .reduce((all, one) => all + one.nodes().length, 0) ===
                    1,
            ),
        );

        await page.keyboard.press('Control+z');
        await soon(
            'one undo puts the word back as one path',
            async () =>
                (await items()).filter(
                    (item) => item.kind === 'path' && item.y > 350,
                ).length === 1,
            '',
            SAVED,
        );

        // A box with words in it: the box a path, and its words another
        await page.keyboard.press('Escape');
        await click(120, 110);
        await page.locator('[data-test="shape-outline"]').click();
        await soon(
            'a box with words becomes two paths: the box and its words',
            async () => {
                const paths = (await items()).filter(
                    (item) => item.kind === 'path' && item.y < 350,
                );

                return (
                    paths.length === 2 &&
                    paths.some((item) => item.fill === '#e31b23') &&
                    !(await items()).some((item) => item.id === 'r')
                );
            },
            JSON.stringify(
                (await items()).map((item) => [item.kind, item.fill]),
            ),
            SAVED,
        );
        await page.keyboard.press('Escape');
        await page.screenshot({ path: `${SHOTS}/board-shape-ops.png` });
    },
    { canvas: false },
);
