// A page that held a board or note while it was changed elsewhere undoes
// nothing on coming back (#64). The page loses its connection to the
// collaboration server; while nobody has the document open, the app changes
// it -- as MCP, a workflow or an import does: something taken away, something
// changed, something added; the page comes back. What was taken away stays
// gone, what was changed stays changed, in the page and in what the app keeps.
// And a page holding a copy from before the document was started afresh (its
// shared state dropped) opens again as it is now, rather than merging it in.
import { open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const USER = `App\\Models\\User::where('email', '${WHO}')->first()`;
const SAVED = { timeout: 15000 };

/** Whether the collaboration server has the document open. */
const isLive = (document) =>
    tinker(
        `echo json_encode(Illuminate\\Support\\Facades\\Http::withHeaders(['X-Collab-Secret' => config('services.collab.secret')])->post(rtrim(config('services.collab.url'), '/').'/flush', ['document' => '${document}'])->json('live'));`,
    ) === 'true';

/**
 * The page's connection to the collaboration server, which the suite can cut
 * and give back: cut, the page's attempts to come back are turned away.
 */
async function cuttable(page) {
    let cut = false;
    const connected = [];

    await page.routeWebSocket(/\/collab/, (socket) => {
        if (cut) {
            socket.close();

            return;
        }

        connected.push({ socket, server: socket.connectToServer() });
    });

    return {
        cut: () => {
            cut = true;
            connected.splice(0).forEach(({ socket, server }) => {
                server.close();
                socket.close();
            });
        },
        mend: () => (cut = false),
    };
}

// ------------------------------------------------------------------ A board
const failedBoard = await runBoard(
    '/boards',
    async (ctx) => {
        const { page, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const item = (id, text, more = {}) =>
            `['id' => '${id}', 'kind' => 'rect', 'text' => '${text}', 'x' => 0, 'y' => 0, 'width' => 160, 'height' => 80${more.extra ?? ''}]`;
        const ref = tinker(
            `$b = ${USER}->boards()->create(['title' => 'Offline ${RUN}', 'content' => ['items' => [${item('keep', 'Before')}, ${item('drop', 'Taken away')}, ['id' => 'f1', 'kind' => 'frame', 'text' => 'Slide', 'x' => 0, 'y' => 200, 'width' => 400, 'height' => 300, 'build' => [['id' => 'keep', 'effect' => 'fade']]]]]]); echo $b->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const document = `boards.${ref}`;
        const line = await cuttable(page);

        await open(page, `${base}/boards/${ref}`);
        await ctx.ready();
        const status = page.locator('[data-test="board-status"]');
        await until(async () => /Saved/.test(await status.innerText()), SAVED);

        // The page loses the server; once nobody has the board open there...
        line.cut();
        await until(async () => !isLive(document), SAVED);

        // ...the app changes it, as update-board does
        tinker(
            `$b = App\\Models\\Board\\Board::where('ref_id', '${ref}')->first(); $b->content = ['items' => [${item('keep', 'Changed elsewhere')}, ['id' => 'f1', 'kind' => 'frame', 'text' => 'Slide', 'x' => 0, 'y' => 200, 'width' => 400, 'height' => 300, 'build' => [['id' => 'keep', 'effect' => 'fly']]], ${item('new', 'Added')}]]; $b->save(); echo 'ok';`,
        );

        // The page comes back
        line.mend();
        await soon(
            'a board page that was away comes back and says Saved',
            async () => /Saved/.test(await status.innerText()),
            () => status.innerText(),
            SAVED,
        );

        let items = [];
        await soon(
            'and undoes nothing done while it was away: the item taken away stays gone, the changed one stays changed, the frame keeps its new build, the new one is there',
            async () => {
                items = JSON.parse(
                    tinker(
                        `$b = App\\Models\\Board\\Board::where('ref_id', '${ref}')->first(); App\\Support\\Live\\Collab::flush($b); echo json_encode($b->fresh()->content['items']);`,
                    ),
                );
                const by = Object.fromEntries(
                    items.map((one) => [one.id, one]),
                );

                return (
                    !by.drop &&
                    by.keep?.text === 'Changed elsewhere' &&
                    by.f1?.build?.[0]?.effect === 'fly' &&
                    by.new?.text === 'Added' &&
                    items.length === 3
                );
            },
            () =>
                JSON.stringify(
                    items.map((one) => [
                        one.id,
                        one.text,
                        one.build?.[0]?.effect,
                    ]),
                ),
            SAVED,
        );
    },
    { canvas: false },
);

// ------------------------------------------------------------------- A note
const failedNote = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const words = (text) =>
            `['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => '${text}']]]`;
        const ref = tinker(
            `$n = ${USER}->notes()->create(['title' => 'Offline ${RUN}', 'content' => ['type' => 'doc', 'content' => [${words('Kept line.')}, ${words('Line taken away.')}]]]); echo $n->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const document = `notes.${ref}`;
        const editor = page.locator('.ProseMirror');
        const status = page.locator('[data-test="note-status"]');
        const line = await cuttable(page);
        const kept = () =>
            JSON.parse(
                tinker(
                    `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); App\\Support\\Live\\Collab::flush($n); echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown($n->fresh()->content));`,
                ),
            );

        await open(page, `${base}/notes/${ref}`);
        await until(async () => /Saved/.test(await status.innerText()), SAVED);

        line.cut();
        await until(async () => !isLive(document), SAVED);

        // As update-note does
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $n->content = ['type' => 'doc', 'content' => [${words('Kept line, changed elsewhere.')}, ${words('Added elsewhere.')}]]; $n->save(); echo 'ok';`,
        );

        line.mend();
        let markdown = '';
        await soon(
            'a note page that was away comes back showing what changed meanwhile',
            async () => {
                const text = await editor.innerText();

                return (
                    text.includes('Kept line, changed elsewhere.') &&
                    text.includes('Added elsewhere.') &&
                    !text.includes('Line taken away.')
                );
            },
            () => editor.innerText(),
            SAVED,
        );
        await soon(
            'and what the app keeps has nothing taken away come back',
            async () =>
                (markdown = kept()) ===
                'Kept line, changed elsewhere.\n\nAdded elsewhere.\n',
            () => JSON.stringify(markdown),
            SAVED,
        );

        // ------------------------------ A copy from before a fresh start
        // Once the page has nothing of its own waiting (else it is asked, not
        // reloaded), it loses the server again, and the note's shared state
        // is dropped -- as when the server couldn't take a change -- with a change
        await until(async () => /Saved/.test(await status.innerText()), SAVED);
        line.cut();
        await until(async () => !isLive(document), SAVED);
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $n->content = ['type' => 'doc', 'content' => [${words('Started afresh.')}]]; $n->ydoc = null; $n->saveQuietly(); echo 'ok';`,
        );
        await page.evaluate(() => (window.__beforeFreshStart = true));

        line.mend();
        await soon(
            'a page holding a copy from before the note started afresh opens again, as it is now',
            async () =>
                (await page.evaluate(() => !window.__beforeFreshStart)) &&
                (await editor.innerText().catch(() => '')).includes(
                    'Started afresh.',
                ),
            async () =>
                `${await editor.innerText().catch(() => '')} | ${await status.innerText().catch(() => '')} | ${await page
                    .locator('[data-sonner-toast]')
                    .allInnerTexts()
                    .catch(() => [])}`,
            SAVED,
        );
        await until(async () => /Saved/.test(await status.innerText()), SAVED);
        check(
            'and nothing from its old copy is merged in',
            (markdown = kept()) === 'Started afresh.\n',
            JSON.stringify(markdown),
        );
    },
    { canvas: false },
);

process.exitCode = failedBoard || failedNote ? 1 : 0;
