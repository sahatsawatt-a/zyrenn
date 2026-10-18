// A board's history and its safety net (#66): a deck that loses a slide and
// every animation in one save -- here over MCP, as a client that sent only
// part of it would -- is kept as it was first, says what went in History,
// and comes back with one click, builds and all. Pinning keeps one too.
import { SHOTS, boardKept, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

const failedDesk = await runBoard(
    '/boards',
    async ({ page, soon, afterwards, ready }) => {
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);

        // Two slides, the first with a build, and stickies on them
        const stickies = Array.from(
            { length: 8 },
            (_, at) =>
                `['id' => 's${at + 1}', 'kind' => 'sticky', 'text' => 'Point ${at + 1}', 'x' => ${(at % 4) * 220 + 40}, 'y' => ${at < 4 ? 120 : 340}, 'width' => 180, 'height' => 120]`,
        ).join(', ');
        const ref = tinker(
            `$u = ${user}; App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Deck ${RUN}', 'items' => [
                ['id' => 'f1', 'kind' => 'frame', 'text' => 'Intro', 'x' => 0, 'y' => 0, 'width' => 960, 'height' => 540, 'build' => [['item' => 's1', 'kind' => 'in', 'effect' => 'fade']]],
                ['id' => 'f2', 'kind' => 'frame', 'text' => 'Pricing', 'x' => 1100, 'y' => 0, 'width' => 960, 'height' => 540],
                ${stickies}]]);
             echo $u->boards()->where('title', 'Deck ${RUN}')->sole()->ref_id;`.replace(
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
        await ready();
        const items = async () =>
            Object.values(await boardKept(page, ref)).length;
        const before = await until(async () => (await items()) || null);

        // ------------------------------------------- A lot gone in one save
        tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${user})->tool(App\\Mcp\\Tools\\Boards\\UpdateBoard::class, ['ref_id' => '${ref}', 'delete_frames' => ['f2'], 'update_items' => [['id' => 'f1', 'build' => []]]]); echo 'ok';`,
        );
        let now;
        await soon(
            'the slide and the builds go, in one save',
            async () => {
                now = await boardKept(page, ref);

                return !now.f2 && !(now.f1?.build ?? []).length;
            },
            () => JSON.stringify(Object.keys(now ?? {})),
        );

        await test('board-history').click();
        const reason = test('board-version-reason').first();
        await soon(
            'History says the board was kept before it, and what went',
            async () =>
                /Kept before: .*the frame "Pricing".*every animation/i.test(
                    (await reason.innerText().catch(() => '')) ?? '',
                ),
            () => reason.innerText().catch(() => 'no reason shown'),
        );
        await page.screenshot({ path: `${SHOTS}/board-history.png` });

        // ------------------------------------------------ Back in one click
        await test('board-version-restore').first().click();
        await soon(
            'one click puts it back: the slide, what was on it and the builds',
            async () => {
                now = await boardKept(page, ref);

                return (
                    Object.keys(now).length === before &&
                    !!now.f2 &&
                    (now.f1?.build ?? []).length === 1
                );
            },
            () => JSON.stringify(Object.keys(now ?? {})),
        );
        let kept;
        await soon(
            'and what it was just before is kept too, so the restore can be undone',
            async () => {
                kept = JSON.parse(
                    tinker(
                        `echo json_encode(App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()->versions()->first()->content['items'] ?? []);`,
                    ),
                );

                return !kept.some((item) => item.id === 'f2');
            },
        );

        // ----------------------------------------------------------- Pinned
        await test('board-history').click();
        await page
            .getByPlaceholder('Label (optional)')
            .fill('Before the review');
        await test('board-pin-current').click();
        await soon('a version pinned now is listed with its label', async () =>
            /Before the review/.test(
                await test('board-version').first().innerText(),
            ),
        );
    },
    { canvas: false },
);

// ----------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/boards',
    async ({ page, check, afterwards }) => {
        const base = new URL(page.url()).origin;
        const ref = tinker(
            `$u = ${user}; App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Phone deck ${RUN}', 'items' => [['id' => 'a', 'kind' => 'sticky', 'text' => 'One']]]); echo $u->boards()->where('title', 'Phone deck ${RUN}')->sole()->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/boards/${ref}`);
        const history = page.locator('[data-test="board-history"]');
        await history.waitFor();

        check(
            'on a phone History is its icon',
            (await history.innerText()).trim() === '',
            await history.innerText(),
        );
        await history.click();
        await page.locator('[data-test="board-pin-current"]').waitFor();
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('and its sheet fits the screen', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/board-history-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
