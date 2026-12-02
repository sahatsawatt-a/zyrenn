// Words that bend, lean and fade through colours, and items that slant
// (#208): set from the panel, kept, and drawn so on the canvas -- curved
// words a letter at a time, a slanted item in a sheared group.
import { boardKept, open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
// How long what the app keeps may take to catch up with the page
const SAVED = { timeout: 15000 };
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

await runBoard(
    '/boards',
    async (b) => {
        const { page, check, soon, afterwards, screenOf } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

        const ref = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${user})->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Words ${RUN}', 'items' => [
                ['id' => 'f', 'kind' => 'frame', 'text' => 'Badge', 'x' => 0, 'y' => 0, 'width' => 800, 'height' => 450],
                ['id' => 'w', 'kind' => 'text', 'text' => 'STORAGE SPACE', 'x' => 100, 'y' => 60, 'width' => 500, 'height' => 200, 'fontSize' => 40],
                ['id' => 'r', 'kind' => 'rect', 'text' => 'GPM', 'x' => 100, 'y' => 300, 'width' => 300, 'height' => 100]]]);
             echo ${user}->boards()->where('title', 'Words ${RUN}')->value('ref_id');`.replace(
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

        const kept = async (id) => (await boardKept(page, ref))[id];
        /**
         * How many of the canvas's nodes are curved words, or groups sheared
         * by `skew`: read from Konva itself.
         */
        const drawn = (skew = null) =>
            page.evaluate(
                (skew) =>
                    window.Konva.stages
                        .flatMap((stage) => stage.find(() => true))
                        .filter((node) =>
                            skew === null
                                ? node.name() === 'curved-label'
                                : node.getClassName() === 'Group' &&
                                  Math.abs(node.skewX() - skew) < 0.001,
                        ).length,
                skew,
            );
        const click = async (x, y) => {
            const spot = await screenOf(x, y);

            await page.mouse.click(spot.x, spot.y);
        };

        // ------------------------------------------------------------ words
        await click(160, 80);
        await page.locator('[data-test="look-italic"]').click();
        await soon(
            'Italic from the panel is kept on the words',
            async () => (await kept('w'))?.italic === true,
            '',
            SAVED,
        );

        await page.locator('[data-test="look-curve"]').fill('-40');
        await soon(
            'a curve from the panel is kept',
            async () => (await kept('w'))?.curve === -40,
            JSON.stringify(await kept('w')),
            SAVED,
        );
        await soon(
            'the words are drawn bent, a letter at a time',
            async () => (await drawn()) === 1,
        );

        await page.locator('[data-test="look-words-fade"]').click();
        await page.locator('[data-test="look-add-stop"]').click();
        await soon(
            'the words fade through three colours',
            async () => (await kept('w'))?.colorStops?.length === 3,
            JSON.stringify((await kept('w'))?.colorStops),
            SAVED,
        );

        // ------------------------------------------------------------ slant
        await page.keyboard.press('Escape');
        await click(250, 350);
        await page.locator('[data-test="look-slant"]').fill('12');
        await soon(
            'a slant from the panel is kept on the box',
            async () => (await kept('r'))?.slant === 12,
            JSON.stringify(await kept('r')),
            SAVED,
        );
        await soon(
            'the box is drawn leaning, in a sheared group',
            async () => (await drawn(-Math.tan((12 * Math.PI) / 180))) === 1,
        );
        check(
            'its own box is where it was: dragging and picking go by it',
            (await kept('r')).x === 100 && (await kept('r')).y === 300,
        );

        await page.keyboard.press('Escape');
        await page.screenshot({ path: `${SHOTS}/board-words.png` });
    },
    { canvas: false },
);
