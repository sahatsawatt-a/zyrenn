// A board on a phone opens for looking (#213): a finger on a shape slides
// the board, a tap picks nothing up, and the design stays as it is; Edit in
// the bar lets things be picked up again, and View puts it back.
import { boardKept, open, runBoard, tinker, until } from './harness.mjs';

const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const RUN = Date.now().toString().slice(-6);

await runBoard(
    '/boards',
    async (b) => {
        const { page, check, soon, afterwards, screenOf, camera } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

        const ref = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${user})->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Phone view ${RUN}', 'items' => [
                ['id' => 'r', 'kind' => 'rect', 'text' => 'GPM', 'x' => 0, 'y' => 0, 'width' => 400, 'height' => 300]]]);
             echo ${user}->boards()->where('title', 'Phone view ${RUN}')->value('ref_id');`.replace(
                /\n\s*/g,
                ' ',
            ),
        );

        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );

        // A touch screen from the start, as a phone is
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Emulation.setTouchEmulationEnabled', {
            enabled: true,
            maxTouchPoints: 5,
        });
        // ...with a finger for a pointer, as a phone says of itself
        await cdp.send('Emulation.setEmulatedMedia', {
            features: [
                { name: 'pointer', value: 'coarse' },
                { name: 'hover', value: 'none' },
            ],
        });
        const touch = (type, points = []) =>
            cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: points.map((point, id) => ({ ...point, id })),
            });
        const slide = async (from, by) => {
            await touch('touchStart', [from]);

            for (let step = 1; step <= 10; step++) {
                await touch('touchMove', [
                    {
                        x: from.x + (by.x * step) / 10,
                        y: from.y + (by.y * step) / 10,
                    },
                ]);
            }

            await touch('touchEnd');
        };
        const tap = async (at) => {
            await touch('touchStart', [at]);
            await touch('touchEnd');
        };
        const chosen = () =>
            page.evaluate(() =>
                window.Konva.stages[0]
                    .find('Transformer')
                    .reduce((all, one) => all + one.nodes().length, 0),
            );
        const where = async () => {
            const rect = (await boardKept(page, ref)).r;

            return `${Math.round(rect.x)},${Math.round(rect.y)}`;
        };

        await open(page, `${base}/boards/${ref}`);
        await b.ready();

        const toggle = page.locator('[data-test="board-looking"]');

        check(
            'a phone opens the board for looking: the bar offers Edit',
            (await toggle.getAttribute('data-looking')) === 'yes' &&
                (await toggle.innerText()).includes('Edit'),
        );

        // A finger on the shape slides the board, and leaves the shape be
        const on = await screenOf(200, 150);
        const before = await camera();

        await slide(on, { x: 60, y: 80 });
        await soon(
            'a finger on a shape slides the board',
            async () => (await camera()).x > before.x + 40,
        );
        await tap(await screenOf(200, 150));
        check('a tap on a shape picks nothing up', (await chosen()) === 0);
        check('the shape stays where it was', (await where()) === '0,0');

        // Edit: the shape can be picked up again
        await toggle.click();
        await until(
            async () => (await toggle.getAttribute('data-looking')) === 'no',
        );
        await tap(await screenOf(200, 150));
        await soon(
            'after Edit, a tap picks the shape up',
            async () => (await chosen()) === 1,
        );

        // View again: put down, and looking
        await toggle.click();
        await soon(
            'View puts it down and goes back to looking',
            async () =>
                (await chosen()) === 0 &&
                (await toggle.getAttribute('data-looking')) === 'yes',
        );
    },
    { width: 390, height: 844, scale: 3, canvas: false },
);
