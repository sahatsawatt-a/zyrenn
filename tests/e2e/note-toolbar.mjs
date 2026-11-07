// A note's toolbar: it stays at the top as the note scrolls, and its ⋯ menu
// widens the page, copies the note's reference, says how long the note is
// (Thai, written without spaces, counted by word too), moves it to a folder
// and deletes it. Makes a note over MCP and a folder with `docker exec` into
// E2E_APP_CONTAINER (zyrenn-app-1), and takes both away again.
import { SHOTS, makeNote, runBoard, tinker, open } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const USER = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const filler = Array.from(
            { length: 40 },
            (_, i) => `Filler line ${i} of the note.`,
        ).join('\n\n');
        const ref = await makeNote(
            ctx,
            `Toolbar ${RUN}`,
            `Alpha beta gamma.\n\nสวัสดีครับ\n\n${filler}\n`,
        );
        const folder = tinker(
            `echo ${USER}->noteFolders()->create(['name' => 'Toolbar folder ${RUN}'])->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\NoteFolder::where('ref_id', '${folder}')->first()?->delete();`,
            ),
        );

        const base = new URL(page.url()).origin;
        await open(page, `${base}/notes/${ref}`);
        await page.waitForSelector('[data-test="note-toolbar"]');
        const bar = page.locator('[data-test="note-toolbar"]');

        await soon('status says it is saved', async () =>
            /Saved/.test(
                await page.locator('[data-test="note-status"]').innerText(),
            ),
        );

        // ------------------------------------------------ Stays in reach
        await page.mouse.wheel(0, 2500);
        let top;
        await soon(
            'the bar stays at the top as the note scrolls',
            async () => Math.abs((top = (await bar.boundingBox()).y)) < 2,
            () => `top ${top}`,
        );
        await page.screenshot({ path: `${SHOTS}/note-toolbar-scrolled.png` });
        await page.mouse.wheel(0, -5000);
        await page.waitForTimeout(300);

        // ------------------------------------------------ How long it is
        await page.locator('[data-test="note-more"]').click();
        const info = await page.locator('[data-test="note-info"]').innerText();
        // 3 + 2 Thai words (สวัสดี ครับ) + 40 lines × 6 words
        check(
            'words counted, Thai too',
            info.includes(`${3 + 2 + 40 * 6} words`),
            info.replace(/\n/g, ' | '),
        );
        await page.screenshot({ path: `${SHOTS}/note-toolbar-menu.png` });

        // ------------------------------------------------ Full width
        const width = () =>
            page
                .locator('.ProseMirror')
                .evaluate((el) => el.getBoundingClientRect().width);
        const narrow = await width();
        await page.locator('[data-test="note-wide"]').click();
        await page.keyboard.press('Escape');
        await soon(
            'full width widens the page',
            async () => (await width()) > narrow + 100,
            async () => `${narrow} → ${await width()}`,
        );
        await page.locator('[data-test="note-more"]').click();
        await page.locator('[data-test="note-wide"]').click();
        await page.keyboard.press('Escape');
        await soon(
            'and back',
            async () => Math.abs((await width()) - narrow) < 2,
        );

        // ------------------------------------------------ Copy reference
        await page.locator('[data-test="note-more"]').click();
        await page.locator('[data-test="note-ref-id"]').click();
        await page.getByText('Reference copied').waitFor({ timeout: 3000 });
        check('reference copied', true);

        // ------------------------------------------------ Move
        await page.locator('[data-test="note-more"]').click();
        await page.locator('[data-test="note-move"]').click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('combobox').click();
        await page
            .getByRole('option', { name: `Toolbar folder ${RUN}` })
            .click();
        await dialog.getByRole('button', { name: 'Move' }).click();
        await page
            .getByText(`Moved to Toolbar folder ${RUN}`)
            .waitFor({ timeout: 5000 });
        const stored = tinker(
            `echo App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()->folder?->ref_id;`,
        );
        check('moved to the folder', stored === folder, stored);
        check(
            'the breadcrumbs follow',
            (await page.locator('header').innerText()).includes(
                `Toolbar folder ${RUN}`,
            ),
        );

        // ------------------------------------------------ Make a copy
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('title', 'Toolbar ${RUN} (copy)')->get()->each->delete(); echo 'ok';`,
            ),
        );
        // Typed just before: the copy has it, so what is typed is saved first
        await page.locator('.ProseMirror p').last().click();
        await page.keyboard.press('End');
        await page.keyboard.type(` Typed ${RUN}.`);
        await page.locator('[data-test="note-more"]').click();
        await page.locator('[data-test="note-make-copy"]').click();
        await page.waitForURL(
            (url) =>
                /^\/notes\/[A-Za-z0-9]+$/.test(url.pathname) &&
                !url.pathname.endsWith(ref),
            { timeout: 15000 },
        );
        const copyRef = new URL(page.url()).pathname.split('/').pop();
        await page.waitForSelector('.ProseMirror p');
        await soon(
            'a copy opens, called so, with what was typed a moment before',
            async () => {
                const text = await page.locator('.ProseMirror').innerText();

                return (
                    (await page
                        .locator('textarea[aria-label="Note title"]')
                        .inputValue()) === `Toolbar ${RUN} (copy)` &&
                    text.includes('สวัสดีครับ') &&
                    text.includes(`Typed ${RUN}.`)
                );
            },
            async () =>
                `${await page.locator('textarea[aria-label="Note title"]').inputValue()} | thai ${(await page.locator('.ProseMirror').innerText()).includes('สวัสดีครับ')} | typed ${(await page.locator('.ProseMirror').innerText()).includes(`Typed ${RUN}.`)}`,
            // Its live copy is made afresh from what it says, which takes a moment
            { timeout: 20000 },
        );
        check(
            'beside the note in its folder',
            tinker(
                `echo App\\Models\\Note\\Note::where('ref_id', '${copyRef}')->first()?->folder?->ref_id;`,
            ) === folder,
        );
        await page.screenshot({ path: `${SHOTS}/note-copy.png` });
        await open(page, `${base}/notes/${ref}`);
        await page.waitForSelector('[data-test="note-toolbar"]');

        // ------------------------------------------------ Delete
        await page.locator('[data-test="note-more"]').click();
        await page.locator('[data-test="note-delete"]').click();
        await page.locator('[data-test="note-delete-confirm"]').click();
        await page
            .waitForURL(
                (url) =>
                    url.pathname === '/notes' &&
                    url.searchParams.get('folder') === folder,
                // Its live copy is let go first: a moment longer just after a deploy
                { timeout: 15000 },
            )
            .catch(() => {});
        // Its own delete reaches this page live too, and isn't taken for someone else's
        check(
            'no "someone deleted" for one\'s own delete',
            !(await page.getByText('Someone deleted this note').count()),
        );
        check(
            'deleted, and back to its folder',
            new URL(page.url()).searchParams.get('folder') === folder &&
                tinker(
                    `echo App\\Models\\Note\\Note::where('ref_id', '${ref}')->count();`,
                ) === '0',
            page.url(),
        );

        // Away from the folder before it is taken away: its list, following
        // its space live, would ask for it again once it is gone
        await open(page, `${base}/notes`);
    },
    { canvas: false },
);
