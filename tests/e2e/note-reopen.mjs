// A note opened again in the same browser fetches only what has changed
// since (#218): a copy of its shared document is kept here, the server is told
// what it holds, and what it has besides is merged in. What was changed
// elsewhere meanwhile is there, and what was taken away stays gone, in the
// page and in what the app keeps; a copy from before the note was started
// afresh is let go of, once; and signing out deletes them all.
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

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const line = (text) =>
            `['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => '${text}']]]`;
        // Long enough that all of it is told from a little of it
        const ref = tinker(
            `$n = ${USER}->notes()->create(['title' => 'Reopen ${RUN}', 'content' => ['type' => 'doc', 'content' => [${line('First line.')}, ${line('Line to take away.')}, ...array_map(fn ($i) => ${line("'.$i.' Words to fill the note, a sentence of them at a time, so that it weighs something.")}, range(1, 300))]]]); echo $n->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );

        // What the collaboration server sends this page
        let received = 0;
        page.on('websocket', (socket) => {
            if (new URL(socket.url()).pathname.startsWith('/collab')) {
                socket.on(
                    'framereceived',
                    ({ payload }) => (received += payload.length),
                );
            }
        });

        const editor = page.locator('.ProseMirror');
        const title = page.locator('[aria-label="Note title"]');
        const status = page.locator('[data-test="note-status"]');
        const say = async () => {
            received = 0;
            await open(page, `${base}/notes/${ref}`);
            await until(
                async () => /Saved/.test(await status.innerText()),
                SAVED,
            );
            // Ready to be changed: the document as it is now has come
            await page
                .locator('[aria-label="Note title"]:not([readonly])')
                .waitFor();
        };
        const copies = () =>
            page.evaluate(
                () =>
                    new Promise((resolve) => {
                        const asked = indexedDB.open('zyrenn-documents', 1);
                        asked.onerror = () => resolve([]);
                        asked.onsuccess = () => {
                            const all = asked.result
                                .transaction('about')
                                .objectStore('about')
                                .getAll();
                            all.onsuccess = () => {
                                asked.result.close();
                                resolve(all.result);
                            };
                        };
                    }),
            );
        const copy = async () =>
            (await copies()).find((one) => one.key.endsWith(`notes.${ref}`));
        const leave = () => page.goto(`${base}/settings/appearance`);
        const kept = () =>
            JSON.parse(
                tinker(
                    `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); App\\Support\\Live\\Collab::flush($n); echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown($n->fresh()->content));`,
                ),
            );

        // -------------------------------------------- The first time: all of it
        await say();
        const whole = received;
        check(
            'opened the first time, the whole note is sent',
            whole > 30000,
            `${whole} bytes`,
        );
        await soon('and a copy of it is kept in this browser', copy, copies);

        // -------------------------------------------- Again: next to nothing
        await say();
        check(
            'opened again with nothing changed, next to nothing is',
            received < 1500 &&
                (await editor.innerText()).includes('First line.') &&
                (await editor.innerText()).includes('300 Words'),
            `${received} bytes, of ${whole}`,
        );

        // -------------------------------------------- Changed here, then again
        const before = (await copy()).at;
        await editor.locator('p').first().click();
        await page.keyboard.press('End');
        await page.keyboard.type(' Typed here.');
        await soon(
            'what is typed is kept in the copy once the server has it',
            async () => ((await copy())?.at ?? 0) > before,
            copies,
        );
        await say();
        check(
            'and is there when it is opened again, still next to nothing sent',
            received < 1500 &&
                (await editor.innerText()).includes('First line. Typed here.'),
            `${received} bytes`,
        );

        // -------------------------------------------- Changed elsewhere meanwhile
        await leave();
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $c = $n->content; $c['content'][0] = ${line('First line, changed elsewhere.')}; unset($c['content'][1]); $c['content'] = array_values($c['content']); $n->content = $c; $n->title = 'Renamed ${RUN}'; $n->save(); echo 'ok';`,
        );
        await say();
        const words = await editor.innerText();
        check(
            'what was changed elsewhere meanwhile is there, and what was taken away is not',
            words.includes('First line, changed elsewhere.') &&
                !words.includes('Line to take away.') &&
                !words.includes('Typed here.') &&
                (await title.inputValue()) === `Renamed ${RUN}`,
            words.slice(0, 120),
        );
        const now = kept();
        check(
            'nor does it come back in what the app keeps',
            now.startsWith('First line, changed elsewhere.') &&
                !now.includes('Line to take away.') &&
                now.split('300 Words').length === 2,
            now.slice(0, 120),
        );
        await until(async () => ((await copy())?.at ?? 0) > before);

        // -------------------------------------------- Started afresh meanwhile
        await leave();
        // Put away by the server, which would write its own over the change
        await until(async () => !isLive(`notes.${ref}`), SAVED);
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); App\\Support\\Live\\Collab::flush($n); $n->content = ['type' => 'doc', 'content' => [${line('Started afresh.')}]]; $n->ydoc = null; $n->saveQuietly(); echo 'ok';`,
        );
        let opened = 0;
        const count = () => opened++;
        page.on('domcontentloaded', count);
        await open(page, `${base}/notes/${ref}`);
        await soon(
            'a copy from before the note was started afresh is let go of',
            async () =>
                (await editor.innerText().catch(() => '')).trim() ===
                    'Started afresh.' &&
                /Saved/.test(await status.innerText().catch(() => '')),
            () => editor.innerText().catch(() => ''),
            SAVED,
        );
        page.off('domcontentloaded', count);
        check('opening again only once', opened <= 2, `${opened} times`);
        check(
            'and nothing of it is merged in',
            kept() === 'Started afresh.\n',
            kept().slice(0, 120),
        );

        // -------------------------------------------- Signing out
        await until(copy);
        // Never sent, so the suites' shared session stays signed in
        await page.route('**/logout', () => {});
        await page.locator('[data-test="sidebar-menu-button"]').click();
        await page.locator('[data-test="logout-button"]').click();
        await soon(
            'signing out deletes every copy kept here',
            async () => (await copies()).length === 0,
            copies,
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
