// A note brings only what it shows: what draws formulas and what colours code
// are fetched when a note first has one, whether it is there as the note opens
// or is typed later. Nothing of either is asked for by a note of plain words,
// nor by a block that only draws what its text says.
import { makeNote, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const asked = [];
        page.on('request', (request) => {
            const path = new URL(request.url()).pathname;

            if (/katex(?!Later)|codeLanguages|highlight/i.test(path)) {
                asked.push(path.split('/').pop());
            }
        });

        const formula = page.locator('.tiptap .tiptap-mathematics-render');
        const keyword = page.locator('.tiptap .hljs-keyword');
        const kept = (ref) =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->value('content')));`,
                ),
            );

        // -------------------------------------------- Plain words, and plain text
        const plain = await makeNote(
            ctx,
            `Light ${RUN}`,
            'Only words.\n\n```\nconst plain = 1;\n```\n\n```toc\nlevels: 1-3\n```\n\nAt the end.',
        );
        asked.length = 0;
        await open(page, `${base}/notes/${plain}`);
        await page
            .locator('.ProseMirror pre', { hasText: 'const plain' })
            .waitFor();
        await page
            .locator('[aria-label="Note title"]:not([readonly])')
            .waitFor();
        check(
            'a note with no formula and no code to colour asks for neither',
            asked.length === 0,
            asked.join(),
        );

        // -------------------------------------------- Typed into it
        await page
            .locator('.ProseMirror p', { hasText: 'At the end.' })
            .click();
        await page.keyboard.press('End');
        await page.keyboard.type(' So $$x^2$$');
        await soon(
            'a formula typed is drawn',
            async () =>
                (await formula.count()) === 1 &&
                (await formula.locator('.katex').count()) === 1 &&
                (await formula.first().isVisible()),
        );
        await page.keyboard.press('Enter');
        await page.keyboard.type('```php ');
        await page.keyboard.type('return 1;');
        await soon(
            'code typed is coloured',
            async () => (await keyword.allInnerTexts()).join() === 'return',
            () => keyword.allInnerTexts(),
        );
        await soon(
            'and the note keeps both as they were written',
            () => {
                const said = kept(plain);

                return (
                    said.includes('$x^2$') &&
                    said.includes('```php\nreturn 1;\n```')
                );
            },
            () => kept(plain),
            { timeout: 15000 },
        );

        // -------------------------------------------- There as it opens
        const both = await makeNote(
            ctx,
            `Both ${RUN}`,
            'A circle: $2\\pi r$ round.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nWrong: $\\frac{1$ here.\n\n```javascript\nconst a = 1;\n```',
        );
        asked.length = 0;
        await open(page, `${base}/notes/${both}`);
        await soon(
            'formulas there as a note opens are drawn, one wrong as it is written',
            async () =>
                (await formula.locator('.katex').count()) === 2 &&
                (await formula.locator('.katex-display').count()) === 1 &&
                (await page
                    .locator('.tiptap .inline-math-error')
                    .innerText()) === '\\frac{1',
            () => page.locator('.tiptap').first().innerText(),
        );
        await soon(
            'and its code coloured',
            async () => (await keyword.allInnerTexts()).join() === 'const',
        );
        check('each fetched for it', asked.length > 1, asked.join());

        // -------------------------------------------- Changed, and drawn again
        await formula.first().click();
        const source = page.getByRole('textbox', { name: 'LaTeX source' });
        await source.waitFor();
        await source.fill('\\pi r^2');
        await until(
            async () =>
                (await page.locator('.math-popover-preview .katex').count()) ===
                1,
        );
        await source.press('Enter');
        await soon(
            'a formula changed is drawn as it is now',
            async () =>
                (await formula.first().getAttribute('data-latex')) ===
                    '\\pi r^2' &&
                (await formula.first().locator('.katex').count()) === 1,
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
