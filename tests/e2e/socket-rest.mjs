// A tab hidden a while lets its sockets go -- Reverb's, and the collaboration
// server's for a note -- and opens them again the moment it is shown
// (lib/restWhenHidden). What changed meanwhile, said while nobody was
// listening, is on the page once it is back: a note's text, a table's row.
import { makeNote, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const USER = `App\\Models\\User::where('email', '${WHO}')->first()`;
const LONG = { timeout: 15000 };

/** Whether the collaboration server has the document open. */
const isLive = (document) =>
    tinker(
        `echo json_encode(Illuminate\\Support\\Facades\\Http::withHeaders(['X-Collab-Secret' => config('services.collab.secret')])->post(rtrim(config('services.collab.url'), '/').'/flush', ['document' => '${document}'])->json('live'));`,
    ) === 'true';

/** The tab hidden behind others, or shown again. */
const shown = (page, seen) =>
    page.evaluate((seen) => {
        Object.defineProperty(document, 'hidden', {
            configurable: true,
            get: () => !seen,
        });
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => (seen ? 'visible' : 'hidden'),
        });
        document.dispatchEvent(new Event('visibilitychange'));
    }, seen);

await runBoard(
    '/notes',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        // Let go after a moment rather than five minutes
        await page.addInitScript(() =>
            localStorage.setItem('rest-after', '300'),
        );
        afterwards(() =>
            page.evaluate(() => localStorage.removeItem('rest-after')),
        );

        // The page's sockets that are open now
        const sockets = new Set();
        page.on('websocket', (socket) => {
            sockets.add(socket);
            socket.on('close', () => sockets.delete(socket));
        });
        // A page loaded afresh takes its sockets with it, without saying so
        page.on('framenavigated', (frame) => {
            if (frame === page.mainFrame()) {
                sockets.clear();
            }
        });
        const openTo = (path) =>
            [...sockets].filter((socket) => socket.url().includes(path)).length;

        // ---- A note
        const note = await makeNote(
            { page, afterwards },
            `Rest ${RUN}`,
            'Before it was hidden.',
        );
        await open(page, `${base}/notes/${note}`);
        const editor = page.locator('.ProseMirror');
        await editor.getByText('Before it was hidden.').waitFor();
        await until(() => openTo('/app/') > 0 && openTo('/collab') > 0);

        await shown(page, false);
        await soon(
            'hidden a while, the note lets both its sockets go',
            () => openTo('/app/') === 0 && openTo('/collab') === 0,
        );
        await soon(
            'and the collaboration server puts the note away',
            () => !isLive(`notes.${note}`),
            '',
            LONG,
        );

        tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${USER})->tool(App\\Mcp\\Tools\\Notes\\UpdateNote::class, ['ref_id' => '${note}', 'markdown' => 'Changed while it was hidden.']); echo 'ok';`,
        );

        await shown(page, true);
        await soon(
            'shown again, it connects again',
            () => openTo('/app/') > 0 && openTo('/collab') > 0,
        );
        await soon(
            'and shows what changed while it was hidden',
            async () =>
                (await page
                    .locator('.ProseMirror')
                    .getByText('Changed while it was hidden.')
                    .count()) > 0,
            '',
            LONG,
        );

        // ---- A table: its rows heard on Reverb only
        const table = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${USER})->tool(App\\Mcp\\Tools\\Tables\\CreateTable::class, ['title' => 'Rest ${RUN}', 'columns' => [['label' => 'Word']], 'rows' => [['Word' => 'first-${RUN}']]]); echo ${USER}->tables()->where('title', 'Rest ${RUN}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Table\\Table::where('ref_id', '${table}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/tables/${table}`);
        // A row's words are in its cells' inputs
        const hasRow = (word) =>
            page
                .locator('[data-test="table-row"] input')
                .evaluateAll(
                    (cells, word) => cells.some((cell) => cell.value === word),
                    word,
                );
        await until(() => hasRow(`first-${RUN}`));
        await until(() => openTo('/app/') > 0);

        await shown(page, false);
        await soon(
            'hidden a while, the table lets its socket go',
            () => openTo('/app/') === 0,
        );

        tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${USER})->tool(App\\Mcp\\Tools\\Tables\\UpdateTable::class, ['ref_id' => '${table}', 'add_rows' => [['Word' => 'missed-${RUN}']]]); echo 'ok';`,
        );
        check(
            'the row added meanwhile was not heard',
            !(await hasRow(`missed-${RUN}`)),
        );

        await shown(page, true);
        await soon(
            'shown again, the table asks for what it missed',
            () => hasRow(`missed-${RUN}`),
            '',
            LONG,
        );
    },
    { canvas: false },
);
