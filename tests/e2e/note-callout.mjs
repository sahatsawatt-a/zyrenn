// A callout's emoji and background: its emoji is pressed, a colour and another
// emoji chosen, and both are kept in the note's Markdown. A note only read shows
// them, and can't change them.
import { SHOTS, makeNote, open, runBoard, tinker, until } from './harness.mjs';

const TITLE = `Callout ${Date.now().toString().slice(-6)}`;

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check } = ctx;
        const ref = await makeNote(
            ctx,
            TITLE,
            ':::callout 💡\nMind the step.\n:::\n\nAfter it.',
        );
        const base = new URL(page.url()).origin;
        const kept = () =>
            tinker(
                `echo App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()->content);`,
            );
        await open(page, `${base}/notes/${ref}`);
        const icon = page.locator('.tiptap .callout-icon').first();
        const box = page.locator('.tiptap div[data-type="callout"]').first();
        await icon.waitFor();
        await icon.click();
        const picker = page.locator('[data-callout-picker]');
        await picker.waitFor();
        check('pressing the emoji opens the choices', await picker.isVisible());

        await picker.locator('[data-callout-color="blue"]').click();
        await until(
            async () => (await box.getAttribute('data-color')) === 'blue',
        );
        check(
            'a colour shows straight away',
            (await box.getAttribute('data-color')) === 'blue',
        );
        check(
            'and the choices stay open to try another',
            await picker.isVisible(),
        );
        // Blue, not only different: read as a colour the browser has worked out
        const bluish = await box.evaluate((el) => {
            const paint = document.createElement('canvas').getContext('2d');
            paint.fillStyle = getComputedStyle(el).backgroundColor;
            paint.fillRect(0, 0, 1, 1);
            const [r, , b] = paint.getImageData(0, 0, 1, 1).data;
            return b - r;
        });
        check(
            'and the background really turns blue',
            bluish > 12,
            String(bluish),
        );
        await page.screenshot({ path: `${SHOTS}/callout-picker.png` });

        const emoji = picker.locator('[data-emoji]').nth(5);
        const chosen = await emoji.getAttribute('data-emoji');
        await emoji.click();
        await until(async () => (await icon.innerText()).includes(chosen));
        await picker.waitFor({ state: 'hidden' });
        check(
            'an emoji takes its place, and the choices close',
            (await icon.innerText()).includes(chosen),
        );
        check(
            'the words stay editable, not lost',
            (await box.innerText()).includes('Mind the step.'),
        );

        const saved = await until(
            () =>
                tinker(
                    `echo str_contains(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()->content), ':::callout ${chosen} blue') ? 'yes' : 'no';`,
                ) === 'yes',
            { timeout: 20000 },
        );
        check('both are kept in the Markdown', saved === true, kept());

        await page.reload();
        await box.waitFor();
        check(
            'a reload keeps them',
            (await box.getAttribute('data-color')) === 'blue' &&
                (await icon.innerText()).includes(chosen),
        );

        // Dark too
        await page.evaluate(() =>
            document.documentElement.classList.add('dark'),
        );
        await page.screenshot({ path: `${SHOTS}/callout-dark.png` });
        await page.evaluate(() =>
            document.documentElement.classList.remove('dark'),
        );

        // Plain again
        await icon.click();
        await picker.waitFor();
        await picker.locator('[data-callout-color="none"]').click();
        await until(
            async () => (await box.getAttribute('data-color')) === null,
        );
        check(
            'Plain takes the colour off',
            (await box.getAttribute('data-color')) === null,
        );
        await page.keyboard.press('Escape');

        // On a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await icon.click();
        await picker.waitFor();
        const fits = await picker.evaluate((el) => {
            const b = el.getBoundingClientRect();
            return b.left >= 0 && b.right <= window.innerWidth;
        });
        check('the choices fit a phone', fits);
        await page.screenshot({ path: `${SHOTS}/callout-phone.png` });
    },
    { width: 1280, height: 800, canvas: false },
);
process.exit(failed ? 1 : 0);
