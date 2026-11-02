// Two people writing one note at once, as in Google Docs: each sees the
// other's words and caret as they type, the note keeps both, and a change
// made from elsewhere (MCP) reaches it while it is open.
//
// Needs the collaboration server (the `collab` service) and the second account
// E2E_MEMBER (e2e-member@example.com, password "password"). The outside change
// is made with `docker exec` into E2E_APP_CONTAINER (zyrenn-app-1).
import { execFileSync } from 'node:child_process';
import {
    SHOTS,
    deleteProject,
    open,
    reopen,
    runBoard,
    shareProject,
    signIn,
    until,
} from './harness.mjs';

const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const APP_CONTAINER = process.env.E2E_APP_CONTAINER ?? 'zyrenn-app-1';
const RUN = Date.now().toString().slice(-6);

/** Runs PHP in the app, as MCP would change a note. */
const tinker = (php) =>
    execFileSync(
        'docker',
        ['exec', APP_CONTAINER, 'php', 'artisan', 'tinker', '--execute', php],
        {
            encoding: 'utf8',
        },
    );

await runBoard(
    '/notes',
    async ({ browser, page, check, soon, afterwards }) => {
        const { project, base } = await shareProject(
            page,
            `Coedit ${RUN}`,
            MEMBER,
        );
        afterwards(() => deleteProject(page, base, project));

        await page.goto(`${base}/p/${project}/notes`);
        await page
            .getByRole('button', { name: /new note/i })
            .first()
            .click();
        await page.waitForURL(/\/notes\/\w+$/);
        const noteUrl = page.url();
        const ref = noteUrl.match(/\/notes\/(\w+)$/)[1];

        const { context, page: other } = await signIn(browser, base, MEMBER);
        await open(other, noteUrl);

        const editor = (who) => who.locator('.ProseMirror');
        // What the note says: the others' cursors, and the names over them,
        // are drawn among its words, wherever they happen to be
        const words = (who) =>
            editor(who).evaluate((element) => {
                const copy = element.cloneNode(true);
                copy.querySelectorAll('.collaboration-carets__caret').forEach(
                    (caret) => caret.remove(),
                );

                return copy.innerText;
            });
        const status = (who) =>
            who.locator('[aria-live="polite"]').first().innerText();

        await page.waitForFunction(
            () => /Saved/.test(document.body.innerText),
            null,
            { timeout: 10000 },
        );
        check(
            'the note opens shared, and says it is saved',
            /Saved/.test(await status(page)),
            await status(page),
        );

        // ---------------------------------------------------- Both of them write
        await editor(page).click();
        await page.keyboard.type(`Owner wrote this ${RUN}.`);
        await other
            .waitForFunction(
                (text) =>
                    document
                        .querySelector('.ProseMirror')
                        ?.innerText.includes(text),
                `Owner wrote this ${RUN}.`,
                { timeout: 5000 },
            )
            .catch(() => {});
        check(
            'what the owner types appears for the member',
            (await words(other)).includes(`Owner wrote this ${RUN}.`),
        );

        await editor(other).click();
        await other.keyboard.press('Control+End');
        await other.keyboard.press('Enter');
        await other.keyboard.type(`Member added this ${RUN}.`);

        let ownerSees;
        await soon(
            'and what the member types appears for the owner, both kept',
            async () => {
                ownerSees = await words(page);

                return (
                    ownerSees.includes(`Owner wrote this ${RUN}.`) &&
                    ownerSees.includes(`Member added this ${RUN}.`)
                );
            },
            () => ownerSees.replace(/\s+/g, ' ').slice(0, 90),
        );
        await soon(
            'the owner sees where the member is typing, by name',
            async () =>
                (await page
                    .locator('.collaboration-carets__label', {
                        hasText: 'E2E Member',
                    })
                    .count()) === 1,
        );

        await other.getByPlaceholder('Untitled').fill(`Shared plan ${RUN}`);
        await soon(
            'a title one gives it reaches the other',
            async () =>
                (await page.getByPlaceholder('Untitled').inputValue()) ===
                `Shared plan ${RUN}`,
        );
        await page.screenshot({ path: `${SHOTS}/coedit-1-owner.png` });

        // ------------------------------------------- Kept, for search and MCP too
        // (the collaboration server hands it to the app a moment after)
        let title;
        let text;
        let hasState;
        let hasEditor;
        await soon(
            'the app keeps the title and both people’s words',
            () => {
                const saved = tinker(
                    `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); echo json_encode([$n->title, $n->plain_text, $n->ydoc !== null, $n->updated_by !== null]);`,
                );
                [title, text, hasState, hasEditor] = JSON.parse(
                    saved.trim().split('\n').pop(),
                );

                return (
                    title === `Shared plan ${RUN}` &&
                    text.includes(`Owner wrote this ${RUN}.`) &&
                    text.includes(`Member added this ${RUN}.`)
                );
            },
            () => `${title} | ${text.replace(/\s+/g, ' ').slice(0, 70)}`,
            { timeout: 15000, every: 300 },
        );
        check(
            'with the shared state and who changed it last',
            hasState && hasEditor,
        );

        await reopen(other);
        await other.waitForFunction(
            () => /Saved/.test(document.body.innerText),
            null,
            { timeout: 10000 },
        );
        const reopened = await words(other);
        check(
            'reopened, it is all still there',
            reopened.includes(`Member added this ${RUN}.`),
            JSON.stringify(reopened.slice(0, 120)),
        );

        // ------------------- Printed to PDF with the others' latest words in it
        await editor(other).click();
        await other.keyboard.press('Control+End');
        await other.keyboard.type(` Last words ${RUN}.`);
        await until(async () =>
            (await words(page)).includes(`Last words ${RUN}.`),
        );

        // Export prints into the preview; the file shown is what downloads
        await page.locator('[data-test="note-export"]').click();
        await page.locator('[data-test="note-export-pdf"]').click();
        await page
            .locator('[data-test="pdf-preview-frame"]')
            .waitFor({ timeout: 60000 });
        const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: 30000 }),
            page.locator('[data-test="pdf-preview-download"]').click(),
        ]);
        await page.keyboard.press('Escape');
        const pdfPath = `${SHOTS}/coedit-${RUN}.pdf`;
        await download.saveAs(pdfPath);
        const printed = execFileSync('pdftotext', [pdfPath, '-'], {
            encoding: 'utf8',
        }).replace(/\s+/g, ' ');
        check(
            'a PDF of the shared note has everyone’s words, the latest too',
            printed.includes(`Owner wrote this ${RUN}.`) &&
                printed.includes(`Member added this ${RUN}.`) &&
                printed.includes(`Last words ${RUN}.`),
            printed.slice(0, 90),
        );
        check(
            'and not the prompt an empty line shows while typing',
            !printed.includes("Type '/' for commands"),
        );

        // ------------------------------------ Pinned, to come back to later
        await page.locator('[data-test="note-history"]').click();
        await page.getByPlaceholder('Label (optional)').fill('Shared draft');
        await page.locator('[data-test="note-pin-current"]').click();
        await page.waitForSelector('[data-test="note-version"]');
        await page.keyboard.press('Escape');

        // --------------------------------- A change from elsewhere, while open
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $n->update(['title' => 'Renamed by MCP ${RUN}', 'content' => ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Rewritten by MCP ${RUN}']]]]]]);`,
        );
        await soon(
            'a change made over MCP reaches the open note',
            async () =>
                (await words(page)).includes(`Rewritten by MCP ${RUN}`) &&
                (await page.getByPlaceholder('Untitled').inputValue()) ===
                    `Renamed by MCP ${RUN}`,
            async () => (await words(page)).slice(0, 60),
        );
        await soon('for everyone who has it open', async () =>
            (await words(other)).includes(`Rewritten by MCP ${RUN}`),
        );
        await other.screenshot({ path: `${SHOTS}/coedit-2-member.png` });

        // ------------------------ Restored by one, back for everyone, live
        await page.locator('[data-test="note-history"]').click();
        await page
            .locator('[data-test="note-version"]', { hasText: 'Shared draft' })
            .locator('[data-test="note-version-restore"]')
            .click();
        let restored;
        await soon(
            'a version restored by the owner comes back in the member’s open note',
            async () => {
                restored = await words(other);

                return (
                    restored.includes(`Member added this ${RUN}.`) &&
                    !restored.includes(`Rewritten by MCP ${RUN}`)
                );
            },
            () => restored.replace(/\s+/g, ' ').slice(0, 80),
        );

        await context.close();
    },
    { canvas: false },
);
