// A note's find bar: opened from the ⋯ menu or with Ctrl+F, its matches lit
// and counted, case and whole words when asked, stepping round to a match far
// down (scrolled to), one replaced, then all at once -- saved, and taken back
// by one undo. On a phone it fits the screen. Makes a note over MCP and takes
// it away again.
import { SHOTS, makeNote, runBoard, saved, tinker, open } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const filler = Array.from(
            { length: 40 },
            (_, i) => `Filler line ${i} of the note.`,
        ).join('\n\n');
        const ref = await makeNote(
            ctx,
            `Find ${RUN}`,
            `The cat sat. **Cat** food.\n\nconcatenate the cat\n\n${filler}\n\nLast cat here.\n`,
        );

        const base = new URL(page.url()).origin;
        await open(page, `${base}/notes/${ref}`);
        await page.waitForSelector('.ProseMirror p');
        await saved(page);

        const bar = page.locator('[data-test="note-find"]');
        const words = page.locator('[data-test="note-find-words"]');
        const count = () =>
            page.locator('[data-test="note-find-count"]').innerText();
        const lit = () => page.locator('.ProseMirror .find-match').count();
        const counted = (label, said, matches = null) =>
            soon(
                label,
                async () =>
                    (await count()) === said &&
                    (matches === null || (await lit()) === matches),
                async () => `"${await count()}", ${await lit()} lit`,
            );

        // ------------------------------------------------ From the menu
        await page.locator('[data-test="note-more"]').click();
        await page.locator('[data-test="note-find-open"]').click();
        await soon(
            'the menu opens the find bar, ready to type in',
            async () =>
                (await bar.isVisible()) &&
                (await words.evaluate((el) => el === document.activeElement)),
        );
        await page.keyboard.press('Escape');
        await soon('Esc closes it', async () => !(await bar.count()));

        // ------------------------------------------------ Ctrl+F, counted
        await page.locator('.ProseMirror p').first().click();
        await page.keyboard.press('Home');
        await page.keyboard.press('Control+f');
        await soon(
            'Ctrl+F in the note opens it',
            async () =>
                (await bar.isVisible()) &&
                (await words.evaluate((el) => el === document.activeElement)),
        );
        await page.keyboard.type('cat');
        await counted('every match lit and counted, any case', '1 of 5', 5);
        await page.screenshot({ path: `${SHOTS}/note-find.png` });

        await page.locator('[data-test="note-find-case"]').click();
        await counted('match case leaves out "Cat"', '1 of 4', 4);
        await page.locator('[data-test="note-find-whole"]').click();
        await counted('whole words leaves out "concatenate"', '1 of 3', 3);
        await page.locator('[data-test="note-find-case"]').click();
        await counted('whole words, any case', '1 of 4', 4);
        await page.locator('[data-test="note-find-whole"]').click();
        await counted('back to all', '1 of 5', 5);

        // ------------------------------------------------ Stepping round
        await words.press('Enter');
        await counted('Enter goes to the next', '2 of 5');
        await words.press('Shift+Enter');
        await words.press('Shift+Enter');
        await counted('Shift+Enter goes back, round to the last', '5 of 5');
        await soon('the last, far down, is scrolled to', async () =>
            page.locator('.ProseMirror .find-current').evaluate((el) => {
                const box = el.getBoundingClientRect();

                return box.top > 0 && box.bottom < window.innerHeight;
            }),
        );
        check(
            'the one shown is the last',
            (await page.locator('.ProseMirror .find-current').count()) === 1 &&
                (await page
                    .locator('.ProseMirror .find-current')
                    .evaluate((el) => el.closest('p').textContent)) ===
                    'Last cat here.',
        );

        // ------------------------------------------------ Replace one
        await page.locator('[data-test="note-find-replacing"]').click();
        await page.locator('[data-test="note-find-with"]').fill('dog');
        await page.locator('[data-test="note-find-replace"]').click();
        await soon(
            'the one shown is replaced',
            async () =>
                (await page.locator('.ProseMirror').innerText()).includes(
                    'Last dog here.',
                ) && (await count()) === '1 of 4',
            async () => `"${await count()}"`,
        );

        // ------------------------------------------------ Replace all
        await page.locator('[data-test="note-find-whole"]').click();
        await counted('whole words, before replacing all', '1 of 3', 3);
        await page.locator('[data-test="note-find-replace-all"]').click();
        await counted('all replaced: none left', 'No match', 0);
        const text = await page.locator('.ProseMirror').innerText();
        check(
            'whole words replaced, the longer word left, bold kept',
            text.includes('The dog sat. dog food.') &&
                text.includes('concatenate the dog') &&
                (await page.locator('.ProseMirror strong').innerText()) ===
                    'dog',
            text.slice(0, 80),
        );
        await saved(page);
        const stored = () =>
            tinker(
                `$c = json_encode(App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()->content); echo substr_count($c, 'dog') . ' ' . substr_count($c, 'concatenate');`,
            );
        await soon(
            'saved: four dogs, the longer word kept',
            async () => stored() === '4 1',
            stored,
            { timeout: 15000 },
        );

        // ------------------------------------------------ One undo
        await page.keyboard.press('Escape');
        await soon(
            'closed, nothing lit, back in the note',
            async () =>
                !(await bar.count()) &&
                !(await lit()) &&
                (await page.evaluate(() =>
                    Boolean(document.activeElement?.closest('.ProseMirror')),
                )),
        );
        await page.keyboard.press('Control+z');
        await soon(
            'one undo takes back the whole replace all, and only it',
            async () => {
                const now = await page.locator('.ProseMirror').innerText();

                return (
                    (now.includes('The cat sat. Cat food.') ||
                        now.includes('The cat sat. cat food.')) &&
                    now.includes('concatenate the cat') &&
                    now.includes('Last dog here.')
                );
            },
            async () => {
                const now = await page.locator('.ProseMirror').innerText();

                return `${now.slice(0, 40)} | last: ${now.includes('Last dog here.') ? 'dog' : 'cat'}`;
            },
        );

        // ------------------------------------------------ On a phone
        await page.setViewportSize({ width: 390, height: 800 });
        await page.locator('.ProseMirror p').first().click();
        const left = () =>
            page
                .locator('.ProseMirror')
                .evaluate((el) => el.getBoundingClientRect().left);
        const before = await left();
        await page.keyboard.press('Control+f');
        let box;
        await soon(
            'the bar fits a phone',
            async () => {
                box = await bar.boundingBox();

                return (
                    box &&
                    box.x >= 0 &&
                    box.x + box.width <= 390 &&
                    (await left()) === before
                );
            },
            async () =>
                `${JSON.stringify(box)}, text from ${before} to ${await left()}`,
        );
        await page.locator('[data-test="note-find-replacing"]').click();
        await page.screenshot({ path: `${SHOTS}/note-find-phone.png` });
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);
