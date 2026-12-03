// A page never deletes what it can't show. A note holding a kind of block
// this build of the editor has no node for -- as a note written over MCP
// before the app was rebuilt does -- opens read-only and asks for a reload,
// and the block is still there, in what the app keeps and in the live copy.
// A page from an older build than the app's is refused by the collaboration
// server and asked to reload, read-only too.
import { makeNote, open, reopen, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

/** The note as the live copy has it now, handed to the app first. */
const keptKinds = (ref) =>
    JSON.parse(
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); App\\Support\\Live\\Collab::flush($n); echo json_encode(array_column($n->fresh()->content['content'], 'type'));`,
        ),
    );

const failedUnknown = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = await makeNote(ctx, `Unknown ${RUN}`, 'Before.\n');

        // A kind of block from a build to come, put in behind the scenes
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $n->content = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Before.']]], ['type' => 'hologram', 'attrs' => ['id' => 'holo0001', 'colour' => 'teal']], ['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'After.']]]]]; $n->save(); echo 'ok';`,
        );

        await open(page, `${base}/notes/${ref}`);
        const toast = page.locator('[data-sonner-toast]', {
            hasText: 'can’t show',
        });
        await soon(
            'a note with a kind of block this page does not know asks for a reload',
            async () => (await toast.count()) === 1,
        );
        await soon('what it does know is there to read', async () =>
            /Before\.[\s\S]*After\./.test(
                await page.locator('.ProseMirror').innerText(),
            ),
        );
        check(
            'and cannot be typed in meanwhile',
            (await page
                .locator('.ProseMirror')
                .getAttribute('contenteditable')) === 'false',
        );
        let kinds = [];
        await soon(
            'the block is still there, live and kept',
            async () =>
                (kinds = keptKinds(ref)).includes('hologram') &&
                kinds.length === 3,
            () => kinds.join(),
        );
        // Again, from the copy kept in this browser: there before the server
        // has said anything
        await until(() =>
            page.evaluate(
                (name) =>
                    new Promise((resolve) => {
                        const asked = indexedDB.open('zyrenn-documents', 1);
                        asked.onsuccess = () => {
                            const all = asked.result
                                .transaction('about')
                                .objectStore('about')
                                .getAllKeys();
                            all.onsuccess = () => {
                                asked.result.close();
                                resolve(
                                    all.result.some((key) =>
                                        key.endsWith(name),
                                    ),
                                );
                            };
                        };
                    }),
                `notes.${ref}`,
            ),
        );
        await reopen(page);
        await soon(
            'opened again from the copy kept here, it asks again',
            async () => (await toast.count()) === 1,
        );
        await soon(
            'and the block is still there',
            async () =>
                (kinds = keptKinds(ref)).includes('hologram') &&
                kinds.length === 3,
            () => kinds.join(),
        );
        check(
            'nothing is said to be lost: the status is not an error',
            !/Can’t open/.test(await byTest('note-status').innerText()),
            await byTest('note-status').innerText(),
        );
    },
    { canvas: false },
);

// ------------------------------------------------- A page from an old build
const failedStale = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = await makeNote(
            ctx,
            `Old build ${RUN}`,
            'Lesson.\n\nhttps://youtu.be/aaaaaaaaa01\n',
        );

        // The page as an older build served it: its version is not the app's
        await page.route(`**/notes/${ref}`, async (route) => {
            const response = await route.fetch();
            const body = (await response.text())
                .replace(
                    /(&quot;version&quot;:&quot;)[^&]*(&quot;)/,
                    '$1an-older-build$2',
                )
                .replace(/("version":")[^"]*(")/, '$1an-older-build$2');
            await route.fulfill({ response, body });
        });
        await page.route(
            /^https:\/\/([a-z0-9-]+\.)*(youtube-nocookie\.com|ytimg\.com)\//,
            (route) => route.fulfill({ contentType: 'text/html', body: '' }),
        );
        await open(page, `${base}/notes/${ref}`);

        await soon(
            'a page from an older build is told the app was updated',
            async () =>
                /reload to edit/.test(
                    await byTest('note-status').innerText(),
                ) &&
                (await page
                    .locator('[data-sonner-toast]', {
                        hasText: 'Zyrenn was updated',
                    })
                    .count()) === 1,
            () => byTest('note-status').innerText(),
        );
        check(
            'and cannot be typed in, so nothing typed is lost',
            (await page
                .locator('.ProseMirror')
                .getAttribute('contenteditable')) === 'false',
        );
        check(
            'what the note holds is untouched',
            keptKinds(ref).join() === 'paragraph,youtube',
        );
    },
    { canvas: false },
);

process.exitCode = failedUnknown || failedStale ? 1 : 0;
