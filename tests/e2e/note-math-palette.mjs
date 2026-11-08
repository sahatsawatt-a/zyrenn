// A formula's maths put in with a click (#177): the LaTeX editor's Symbols
// palette, folded until opened, puts a fraction in round what is selected
// with the cursor waiting in its next box, then a Greek letter where the
// cursor is; applied, the note keeps it. Opened again, the palette is still
// open (remembered on this device).
import { SHOTS, makeNote, open, runBoard, tinker } from './harness.mjs';

const TITLE = `Maths ${Date.now().toString().slice(-6)}`;

await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const ref = await makeNote(ctx, TITLE, 'A circle: $x$ round.');
        const kept = () =>
            tinker(
                `echo App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()->content);`,
            );
        await open(page, `${new URL(page.url()).origin}/notes/${ref}`);

        const formula = page.locator('.tiptap span.tiptap-mathematics-render');
        const source = page.getByRole('textbox', { name: 'LaTeX source' });
        const palette = page.locator('[data-test="math-palette"]');
        const piece = (name) =>
            palette.getByRole('button', { name, exact: true });

        await formula.first().click();
        await source.waitFor();
        check('the palette is folded at first', (await palette.count()) === 0);
        await page.locator('[data-test="math-palette-open"]').click();
        await palette.waitFor();
        check(
            'opened, it has shapes, Greek and signs, each drawn as maths',
            (await palette.locator('.katex').count()) ===
                (await palette.locator('[data-test="math-piece"]').count()) &&
                (await palette.locator('[data-test="math-piece"]').count()) >
                    30,
            String(await palette.locator('[data-test="math-piece"]').count()),
        );

        check(
            'every piece in sight, none scrolled away',
            await palette.evaluate(
                (box) => box.scrollHeight <= box.clientHeight,
            ),
        );

        // What is selected goes in the fraction's first box
        await source.selectText();
        await piece('Fraction').click();
        await soon(
            'a fraction is put in round what was selected',
            async () => (await source.inputValue()) === '\\frac{x}{}',
            () => source.inputValue(),
        );
        // ... and the cursor waits in its next box
        await page.keyboard.type('2');
        await piece('pi').click();
        await soon(
            'the cursor waits in its next box, and a letter goes in where it is',
            async () => (await source.inputValue()) === '\\frac{x}{2\\pi}',
            () => source.inputValue(),
        );
        check(
            'drawn as it is written',
            (await page.locator('.math-popover-preview .katex').count()) === 1,
        );
        await page.screenshot({ path: `${SHOTS}/note-math-palette.png` });

        await source.press('Enter');
        await soon(
            'applied, the note keeps it',
            async () => kept().includes('$\\frac{x}{2\\pi}$'),
            kept,
            { timeout: 15000 },
        );

        await formula.first().click();
        await source.waitFor();
        check(
            'opened again, the palette is still open',
            await palette.isVisible(),
        );
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);
