// Words shown in several notes at once (#217): a block made a synced block,
// copied into a second note and found from a third with /synced; changed in
// one, changed in the others as it is typed; unsynced in one, left as it was
// there; unsynced everywhere, each note's own. The caret goes in and out of
// one as through any other words.
import {
    SHOTS,
    makeNote,
    open,
    reopen,
    runBoard,
    saved,
    slash,
    steady,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

// What the app keeps of a note, its synced blocks' words with it
const kept = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode((string) App\\Models\\Note\\Note::where('ref_id', '${ref}')->value('plain_text'));`,
        ),
    );

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const words = `Open until five ${RUN}`;

        const one = await makeNote(
            ctx,
            `Synced one ${RUN}`,
            `Before.\n\n${words}\n\nAfter.`,
        );
        const two = await makeNote(ctx, `Synced two ${RUN}`, 'Second note.');
        const three = await makeNote(ctx, `Synced three ${RUN}`, 'Third note.');
        // Those made here are in no note once the suite is done
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('synced', true)->where('plain_text', 'like', '%${RUN}%')->get()->each->delete();`,
            ),
        );

        const show = async (who, ref) => {
            await open(who, `${base}/notes/${ref}`);
            await who.locator('.ProseMirror').first().waitFor();
            await saved(who);
            await who
                .locator('[aria-label="Note title"]:not([readonly])')
                .waitFor();
        };
        const block = (who) => who.locator('[data-test="synced-block"]');
        const inner = (who) => block(who).locator('.ProseMirror');
        // Its words, without the others' carets and the names over them
        const said = (who) =>
            inner(who)
                .first()
                .evaluate((element) => {
                    const copy = element.cloneNode(true);
                    copy.querySelectorAll(
                        '.collaboration-carets__caret',
                    ).forEach((caret) => caret.remove());

                    return copy.innerText.trim();
                });
        // Clicked, the caret is where the note has it too: keys as fast as a
        // machine's otherwise come before it has
        const caretIn = (who, at) =>
            until(() =>
                who
                    .locator('.ProseMirror')
                    .first()
                    .evaluate(
                        (element, at) =>
                            element.editor.state.selection.from === at,
                        at,
                    ),
            );
        const menu = async (who, item) => {
            await block(who).first().hover();
            await who.locator('[data-test="synced-menu"]').first().click();
            const at = who.locator(`[data-test="${item}"]`);
            await at.waitFor();

            return at;
        };

        // ------------------------------------------------ Made of a block
        await show(page, one);
        await page.getByText(words).hover();
        await page.locator('[data-test="block-grip"]:visible').click();
        await page.locator('[data-test="block-sync"]').click();
        await soon(
            'a block becomes a synced block, its words where they were',
            async () =>
                (await block(page).count()) === 1 &&
                (await said(page)) === words,
            () => page.locator('.ProseMirror').first().innerText(),
        );

        // ------------------------------------------------ Copied into another
        await (await menu(page, 'synced-copy')).click();

        const other = await page.context().newPage();
        await show(other, two);
        await other.getByText('Second note.').click();
        await other.keyboard.press('End');
        await other.keyboard.press('Enter');
        await other.keyboard.press('Control+V');
        await soon(
            'copied into a second note, it says the same there',
            async () =>
                (await block(other).count()) === 1 &&
                (await said(other)) === words,
            () => other.locator('.ProseMirror').first().innerText(),
        );

        // ------------------------------------------------ Changed in one
        await inner(page).first().click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type(', and nine on Friday');
        await soon(
            'typed in one note, it shows in the other as it is typed',
            async () => (await said(other)) === `${words}, and nine on Friday`,
            () => said(other),
        );
        await inner(other).first().click();
        // The caret where the click put it, then at the start
        const caret = () =>
            other.evaluate(() => {
                const { anchorNode, anchorOffset } = getSelection();

                return anchorNode?.parentElement.closest(
                    '[data-test="synced-block"]',
                )
                    ? anchorOffset
                    : null;
            });
        await steady(caret);
        await other.keyboard.press('Control+Home');
        await soon(
            'Ctrl+Home goes to its start, not the note’s',
            async () => (await caret()) === 0,
            caret,
        );
        await other.keyboard.type('Hours: ');
        await soon(
            'and the other way',
            async () =>
                (await said(page)) === `Hours: ${words}, and nine on Friday`,
            () => said(page),
        );
        await page.screenshot({ path: `${SHOTS}/synced-one.png` });

        // ------------------------------------------------ One that begins with a table
        const table = tinker(
            `$u = App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first(); echo App\\Support\\Note\\SyncedBlocks::make($u, $u->id, App\\Support\\Markdown\\TiptapMarkdown::toDoc("| Day | When |\\n| --- | --- |\\n| Mon | Nine |")['content'])->ref_id;`,
        );
        // (not called by the run, which the search below looks for)
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('ref_id', '${table}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const tabled = await makeNote(
            ctx,
            `Synced table ${RUN}`,
            `:::synced ${table}\n:::\n\nAfter the table.`,
        );
        const fourth = await page.context().newPage();
        await show(fourth, tabled);
        const cell = fourth.locator('[data-test="synced-block"] td', {
            hasText: 'Nine',
        });
        const tools = fourth.locator('.table-menu');
        await cell.waitFor();
        // Long enough for it to have come (a menu waits 250 ms to show): it must not
        await fourth.waitForTimeout(800);
        check(
            'one beginning with a table opens without the table’s tools over it',
            (await tools.filter({ visible: true }).count()) === 0,
        );
        await cell.click();
        await tools.filter({ visible: true }).first().waitFor();
        check('which come once the table is clicked in', true);
        await fourth.close();

        // ------------------------------------------------ Found from a third
        const third = await page.context().newPage();
        await show(third, three);
        await third.getByText('Third note.').click();
        await third.keyboard.press('End');
        await caretIn(third, 'Third note.'.length + 1);

        // Before a line's own words, the search is typed in all the same
        await third.keyboard.press('Home');
        await caretIn(third, 1);
        await slash(third, 'synced', 'Synced block');
        await third.keyboard.type('abc');
        check(
            '/synced before a line’s words: what is typed is in its search too',
            (await third
                .locator('[data-test="synced-search"]')
                .inputValue()) === 'abc',
            await third.locator('.ProseMirror').first().innerText(),
        );
        await third.keyboard.press('Escape');
        await block(third).waitFor({ state: 'detached' });
        await third.getByText('Third note.').click();
        await third.keyboard.press('End');
        await until(() =>
            third
                .locator('.ProseMirror')
                .first()
                .evaluate(({ editor }) => {
                    const { $from } = editor.state.selection;

                    return (
                        $from.parent.textContent === 'Third note.' &&
                        $from.parentOffset === $from.parent.content.size
                    );
                }),
        );
        await third.keyboard.press('Enter');
        await slash(third, 'synced', 'Synced block');
        // Straight on typing, as a hand does
        await third.keyboard.type(RUN);
        check(
            'what is typed straight after /synced is in its search, not the note',
            (await third
                .locator('[data-test="synced-search"]')
                .inputValue()) === RUN,
            await third.locator('.ProseMirror').first().innerText(),
        );
        await third.locator('[data-test^="synced-choice-"]').first().waitFor();
        await third.screenshot({ path: `${SHOTS}/synced-pick.png` });
        await third.keyboard.press('Enter');
        await soon(
            '/synced finds it by its words and shows it in a third note',
            async () => (await said(third)).startsWith('Hours: '),
            () => third.locator('.ProseMirror').first().innerText(),
        );
        await until(() => kept(three).includes('Hours: '));
        await block(page).first().hover();
        await page.locator('[data-test="synced-menu"]').first().click();
        await soon(
            'its menu names the other notes it is in',
            async () =>
                (
                    await page
                        .locator('[data-test="synced-note"]')
                        .allInnerTexts()
                ).join(),
            () => page.locator('[data-test="synced-menu"]').innerText(),
        );
        check(
            'both of them',
            /Synced three/.test(
                (
                    await page
                        .locator('[data-test="synced-note"]')
                        .allInnerTexts()
                ).join(),
            ) &&
                /Synced in 3 notes/.test(
                    await page.locator('[data-test="synced-menu"]').innerText(),
                ),
            await page.locator('[data-test="synced-menu"]').innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/synced-menu.png` });
        await page.keyboard.press('Escape');
        await page
            .locator('[data-test="synced-copy"]')
            .waitFor({ state: 'detached' });

        // ------------------------------------------------ Unsynced in one
        await (await menu(third, 'synced-unsync')).click();
        await soon(
            'unsynced in a note, its words stay there as the note’s own',
            async () =>
                (await block(third).count()) === 0 &&
                /Hours: /.test(await third.locator('.ProseMirror').innerText()),
            () => third.locator('.ProseMirror').first().innerText(),
        );
        await inner(page).first().click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type('. Closed Monday');
        await soon(
            'a later change reaches the note still synced',
            async () => /Closed Monday/.test(await said(other)),
            () => said(other),
        );
        await soon(
            'and not the one unsynced, on the page or in what is kept',
            () =>
                kept(two).includes('Closed Monday') &&
                kept(one).includes('Closed Monday') &&
                kept(three).includes('Hours: ') &&
                !kept(three).includes('Closed Monday'),
            () => kept(two),
        );
        check(
            'nor on its page',
            !/Closed Monday/.test(
                await third.locator('.ProseMirror').innerText(),
            ),
        );

        // ------------------------------------------------ In and out by keys
        await page.getByText('Before.').click();
        await page.keyboard.press('End');
        await page.keyboard.press('ArrowDown');
        await soon('an arrow down goes into it', () =>
            inner(page)
                .first()
                .evaluate((element) => element === document.activeElement),
        );
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('End');
        await page.keyboard.type(' Out again.');
        await soon(
            'and another out of it, to the line below',
            async () =>
                /After\. Out again\./.test(
                    await page.locator('.ProseMirror').first().innerText(),
                ) && !/Out again/.test(await said(page)),
            () => page.locator('.ProseMirror').first().innerText(),
        );

        // ------------------------------------------------ Several at once
        await third.getByText('Third note.').click();
        await third.keyboard.press('Home');
        await third.keyboard.press('Shift+ArrowDown');
        await third.keyboard.press('Shift+End');
        await third.getByText('Third note.').hover();
        await third.locator('[data-test="block-grip"]:visible').click();
        await third
            .locator('[data-test="block-sync"]', {
                hasText: 'Sync these 2 blocks',
            })
            .click();
        await soon(
            'several blocks chosen become one synced block',
            async () =>
                (await block(third).count()) === 1 &&
                (await inner(third).locator('p').count()) === 2,
            () => third.locator('.ProseMirror').first().innerText(),
        );

        // ------------------------------------------------ Kept, and undone
        await until(() => kept(one).includes('Out again'));
        await reopen(page);
        await soon(
            'opened again, it is still the synced block',
            async () =>
                (await block(page).count()) === 1 &&
                /Closed Monday/.test(await said(page)),
            () => page.locator('.ProseMirror').first().innerText(),
        );
        const ref = await block(page).getAttribute('data-synced-ref');
        await (await menu(page, 'synced-unsync-all')).click();
        await page.locator('[data-test="synced-unsync-all-yes"]').click();
        await soon(
            'unsynced everywhere, each note open has the words as its own',
            async () =>
                (await block(page).count()) === 0 &&
                (await block(other).count()) === 0 &&
                /Closed Monday/.test(
                    await page.locator('.ProseMirror').innerText(),
                ) &&
                /Closed Monday/.test(
                    await other.locator('.ProseMirror').innerText(),
                ),
            () => other.locator('.ProseMirror').first().innerText(),
        );
        await soon(
            'and the synced block itself is gone',
            () =>
                tinker(
                    `echo App\\Models\\Note\\Note::where('ref_id', '${ref}')->count();`,
                ).trim() === '0',
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
