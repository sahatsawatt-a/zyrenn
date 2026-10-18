// Spelling in a note: the browser checks the prose, never code -- inline code,
// a code block, a diagram's source -- nor a link; and a person who turns
// "Check spelling" off in Settings → Appearance has none checked at all.
import { makeNote, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const USER = `App\\Models\\User::where('email', '${WHO}')->first()`;

await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        afterwards(() =>
            tinker(
                `${USER}->forceFill(['spellcheck' => true])->save(); echo 'ok';`,
            ),
        );
        const ref = await makeNote(
            ctx,
            `Spelling ${RUN}`,
            'Call `AiClient` from [/mcp/user](https://example.com/mcp/user) wiht care.\n\n```php\n$client = new AiClient(laravel_mcp);\n```\n\n```mermaid\ngraph TD; Requst-->Reponse\n```\n',
        );
        const editor = page.locator('.ProseMirror');
        const said = (locator) =>
            locator
                .first()
                .getAttribute('spellcheck')
                .catch(() => null);

        await open(page, `${base}/notes/${ref}`);
        await editor.waitFor();
        await page.locator('pre.diagram-source').waitFor({ state: 'attached' });

        check('the prose is checked', (await said(editor)) === 'true');
        check(
            'inline code is not',
            (await said(editor.locator('p code'))) === 'false',
        );
        check(
            'nor a link',
            (await said(
                editor.locator('a[href="https://example.com/mcp/user"]'),
            )) === 'false',
        );
        check(
            'nor a code block',
            (await said(editor.locator('pre code.hljs'))) === 'false',
        );
        check(
            "nor a diagram's source",
            (await said(page.locator('pre.diagram-source'))) === 'false',
        );

        // ------------------------------------- Turned off, for the person
        await open(page, `${base}/settings/appearance`);
        const toggle = page.locator('[data-test="spellcheck-switch"]');
        await toggle.click();
        await soon(
            'Check spelling turned off in Appearance is kept with the person',
            async () =>
                tinker(`echo json_encode(${USER}->fresh()->spellcheck);`) ===
                    'false' &&
                (await toggle.getAttribute('data-state')) === 'unchecked',
        );

        await open(page, `${base}/notes/${ref}`);
        await editor.waitFor();
        await soon(
            'and a note then has none of its words checked',
            async () => (await said(editor)) === 'false',
            () => said(editor),
        );
    },
    { canvas: false },
);
