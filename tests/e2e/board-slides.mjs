// Slides laid out, and notes that belong to a slide: arranged from the
// layers and from a frame's right-click menu, in the order presented, each
// frame with what is on it, in one step to undo; a dragged frame taking what
// is on it and its notes (not what is locked there; with Alt, nothing); a
// sticky made a note of a slide from the inspector and by dragging its handle
// onto a frame, with a dotted line to it; notes beside a slide left out of
// the show; a slide deleted asking about its notes; and slides kept arranged.
import { open, runBoard, steady, tinker, until } from './harness.mjs';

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
        const title = `Slides ${RUN}`;

        // Presented B, A, C -- out of place. B has words on it, a locked
        // box, and a note beside it; two stickies sit on no slide
        const ref = tinker(
            `$u = ${user}; App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => '${title}', 'items' => [
                ['id' => 'B', 'kind' => 'frame', 'x' => 0, 'y' => 0, 'width' => 960, 'height' => 540, 'text' => 'Second'],
                ['id' => 'onB', 'kind' => 'text', 'x' => 100, 'y' => 100, 'width' => 300, 'height' => 60, 'text' => 'On B'],
                ['id' => 'lockB', 'kind' => 'rect', 'x' => 600, 'y' => 300, 'width' => 200, 'height' => 200, 'locked' => true],
                ['id' => 'noteB', 'kind' => 'sticky', 'x' => 1000, 'y' => 0, 'width' => 200, 'height' => 200, 'text' => 'Say B', 'slide' => 'B'],
                ['id' => 'A', 'kind' => 'frame', 'x' => 0, 'y' => 1200, 'width' => 960, 'height' => 540, 'text' => 'First'],
                ['id' => 'C', 'kind' => 'frame', 'x' => 2600, 'y' => 600, 'width' => 960, 'height' => 540, 'text' => 'Third'],
                ['id' => 'loose', 'kind' => 'sticky', 'x' => 1200, 'y' => 1300, 'width' => 200, 'height' => 200, 'text' => 'Loose'],
                ['id' => 'loose2', 'kind' => 'sticky', 'x' => 1200, 'y' => 1600, 'width' => 200, 'height' => 200, 'text' => 'Loose two'],
            ]]); echo $u->boards()->where('title', '${title}')->sole()->ref_id;`.replace(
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

        /** The board as the app keeps it: its items by id, and its deck. */
        const kept = () =>
            page.evaluate(async (ref) => {
                const board = await (
                    await fetch(`/boards/${ref}/content`, {
                        headers: { Accept: 'application/json' },
                    })
                ).json();

                return {
                    items: Object.fromEntries(
                        board.items.map((item) => [item.id, item]),
                    ),
                    order: board.items.map((item) => item.id),
                    deck: board.deck,
                };
            }, ref);
        const where = async (id) => {
            const item = (await kept()).items[id];

            return item ? [item.x, item.y] : null;
        };
        const settled = () => steady(() => b.camera());
        /** Where the slides and B's things are, to say when a check fails. */
        const places = async () => {
            const { items } = await kept();

            return ['B', 'A', 'C', 'onB', 'noteB']
                .map((id) => `${id} ${items[id]?.x},${items[id]?.y}`)
                .join(' · ');
        };
        /** A point on the board, clicked or pressed on screen. */
        const press = async (x, y, options) => {
            const point = await screenOf(x, y);
            await page.mouse.click(point.x, point.y, options);
        };
        const drag = async (from, by, { alt = false } = {}) => {
            const start = await screenOf(from.x, from.y);
            const end = await screenOf(from.x + by.x, from.y + by.y);

            if (alt) await page.keyboard.down('Alt');
            await page.mouse.move(start.x, start.y);
            await page.mouse.down();
            await page.mouse.move(end.x, end.y, { steps: 12 });
            await page.mouse.up();
            if (alt) await page.keyboard.up('Alt');
        };
        const test = (name) => page.locator(`[data-test="${name}"]`);

        // ------------------------------------------------- Arranged, 2 a row
        await test('layers-arrange').click();
        await test('arrange-2').click();
        await soon(
            'arranged two to a row, in the order presented: B, then A beside it, then C below',
            async () => {
                const { items } = await kept();

                return (
                    items.A.y === items.B.y &&
                    items.A.x === items.B.x + 1200 + 120 &&
                    items.C.x === items.B.x &&
                    items.C.y === items.B.y + 540 + 160
                );
            },
            places,
            SAVED,
        );
        const after = await kept();
        check(
            'only places changed: the order is as it was, the note still beside its slide',
            after.order.join() === 'B,onB,lockB,noteB,A,C,loose,loose2' &&
                after.items.noteB.x - after.items.B.x === 1000,
            after.order.join(),
        );

        await page.keyboard.press('Control+z');
        await soon(
            'one undo puts every slide back',
            async () =>
                JSON.stringify([await where('A'), await where('C')]) ===
                JSON.stringify([
                    [0, 1200],
                    [2600, 600],
                ]),
            '',
            SAVED,
        );

        // ------------------------------------- From a frame's right-click menu
        await settled();
        await press(480, 1500, { button: 'right' });
        await test('frame-arrange').click();
        await test('arrange-row').click();
        await soon(
            'arranged in a row from a frame’s own menu',
            async () => {
                const { items } = await kept();

                return items.A.y === items.B.y && items.C.y === items.B.y;
            },
            '',
            SAVED,
        );
        await settled();

        // ----------------------------- A dragged frame takes what goes with it
        const before = (await kept()).items;
        await drag({ x: 300, y: 420 }, { x: 0, y: 300 });
        await soon(
            'a frame dragged takes what is on it and its note along',
            async () => {
                const { items } = await kept();

                return (
                    items.B.y === before.B.y + 300 &&
                    items.onB.y === before.onB.y + 300 &&
                    items.noteB.y === before.noteB.y + 300
                );
            },
            places,
            SAVED,
        );
        check(
            'but leaves what is locked on it where it is',
            (await where('lockB'))[1] === before.lockB.y,
        );

        await drag({ x: 300, y: 720 }, { x: 0, y: -300 }, { alt: true });
        await soon(
            'with Alt held, the frame goes alone',
            async () => {
                const { items } = await kept();

                return (
                    items.B.y === before.B.y &&
                    items.onB.y === before.onB.y + 300
                );
            },
            '',
            SAVED,
        );
        await page.keyboard.press('Control+z');
        await soon(
            '(undone)',
            async () => (await where('B'))[1] === before.B.y + 300,
            '',
            SAVED,
        );

        // ------------------------------------------ A note, from the inspector
        const loose = (await kept()).items.loose;
        await press(loose.x + 100, loose.y + 100);
        await test('slide-note-pick').click();
        await test('slide-note-A').click();
        await soon(
            'a sticky made a note of a slide from the inspector',
            async () => (await kept()).items.loose.slide === 'A',
            '',
            SAVED,
        );
        check(
            'with a dotted line to its slide while picked',
            await page.evaluate(
                () => window.Konva.stages[0].find('.slide-tie').length === 1,
            ),
        );

        // ---------------------------------------- ...and by dragging its handle
        const loose2 = (await kept()).items.loose2;
        const c = (await kept()).items.C;
        await press(loose2.x + 100, loose2.y + 100);
        const handle = await until(() =>
            page.evaluate(() => {
                const node = window.Konva.stages[0].findOne('.slide-handle');

                if (!node) return null;
                const box = node.getStage().container().getBoundingClientRect();
                const at = node.getAbsolutePosition();

                return { x: box.x + at.x, y: box.y + at.y };
            }),
        );
        const onC = await screenOf(c.x + 480, c.y + 270);
        await page.mouse.move(handle.x, handle.y);
        await page.mouse.down();
        await page.mouse.move(onC.x, onC.y, { steps: 12 });
        await page.mouse.up();
        await soon(
            'and one made a note by dragging its handle onto a frame',
            async () => (await kept()).items.loose2.slide === 'C',
            '',
            SAVED,
        );
        await page.keyboard.press('Escape');

        // ------------------------------------------- Left out of the show
        await test('present').click();
        await soon('presenting, a note beside its slide is not shown', () =>
            page.evaluate(
                () =>
                    !window.Konva.stages[0].findOne('#noteB') &&
                    !!window.Konva.stages[0].findOne('#onB'),
            ),
        );
        await page.keyboard.press('Escape');
        await settled();

        // ------------------------------- A slide deleted asks about its notes
        const slideB = (await kept()).items.B;
        await press(slideB.x + 300, slideB.y + 420);
        await page.keyboard.press('Delete');
        await test('slide-notes-dialog').waitFor();
        await test('slide-notes-keep').click();
        await soon(
            'a slide deleted asks first: kept, its note stays, belonging to none',
            async () => {
                const { items } = await kept();

                return !items.B && items.noteB && !items.noteB.slide;
            },
            '',
            SAVED,
        );
        await page.keyboard.press('Control+z');
        await soon(
            '(undone)',
            async () => (await kept()).items.noteB?.slide === 'B',
            '',
            SAVED,
        );
        await settled();
        await press(slideB.x + 300, slideB.y + 420);
        await page.keyboard.press('Delete');
        await test('slide-notes-delete').click();
        await soon(
            'or it goes too',
            async () => {
                const { items } = await kept();

                return !items.B && !items.noteB;
            },
            '',
            SAVED,
        );
        await page.keyboard.press('Control+z');
        await soon('(undone)', async () => !!(await kept()).items.B, '', SAVED);
        await settled();

        // --------------------------------------------------- Kept arranged
        await test('layers-arrange').click();
        await test('arrange-keep').click();
        await page.keyboard.press('Escape');
        await soon(
            'kept arranged, as the board’s deck keeps it',
            async () => (await kept()).deck?.arranged === 'row',
            '',
            SAVED,
        );
        await settled();
        const inRow = (await kept()).items.C;
        await drag({ x: inRow.x + 480, y: inRow.y + 400 }, { x: 0, y: 900 });
        await soon(
            'a slide dragged out of the row goes back into it',
            async () => (await where('C'))[1] === inRow.y,
            async () => JSON.stringify(await where('C')),
            SAVED,
        );
    },
    { canvas: false },
);
