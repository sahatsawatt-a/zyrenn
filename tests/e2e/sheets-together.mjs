// Two people on one spreadsheet at once, as in Google Sheets (Spreadsheets
// app): each sees who else has it open, the cells the other has chosen in
// their colour with their name, where they are typing; a cell one of them
// fills shows on the other's screen at once and its formulas' results after
// the save, the formulas that follow it too; an edit by Claude over MCP shows
// as Claude's. The project, its spreadsheet and the second person are made
// behind the scenes and taken away after.
//
// Needs the second account E2E_MEMBER (e2e-member@example.com).
import {
    deleteProject,
    open,
    runBoard,
    shareProject,
    signIn,
    tinker,
} from './harness.mjs';

const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const RUN = Date.now().toString().slice(-6);

await runBoard(
    '/sheets',
    async ({ browser, page, check, soon, afterwards }) => {
        const { project, base } = await shareProject(
            page,
            `Sheets together ${RUN}`,
            MEMBER,
        );
        afterwards(() => deleteProject(page, base, project));

        // The same small book the PHP tests read, in the project's Drive
        const ref = tinker(
            `$path = (new ReflectionMethod(Tests\\TestCase::class, 'workbook'))->invoke(null, 'xlsx'); $p = App\\Models\\Project::where((new App\\Models\\Project)->getRouteKeyName(), '${project}')->first(); echo App\\Models\\Drive\\DriveFile::keep($path, 'Together ${RUN}.xlsx', $p, null, App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first())->ref_id;`,
        );
        const url = `${base}/sheets/${ref}`;
        const memberName = tinker(
            `echo App\\Models\\User::where('email', '${MEMBER}')->value('name');`,
        );

        const { context, page: other } = await signIn(browser, base, MEMBER);
        afterwards(() => context.close());
        await open(page, url);
        await open(other, url);

        const joined = (who) =>
            who.waitForFunction(
                (channel) => window.__joined?.has(channel),
                `sheets.${ref}`,
            );
        await joined(page);
        await joined(other);

        const cellOf = (who, at) => {
            const [, col, row] = /^([A-Z]+)(\d+)$/.exec(at);

            return who.locator(
                `[data-test="sheet-editor"] [data-at="${row}:${col.charCodeAt(0) - 64}"]`,
            );
        };
        const text = (who, at) =>
            cellOf(who, at)
                .innerText()
                .catch(() => '');

        await soon(
            'each sees the other has it open',
            async () =>
                (await page
                    .locator('[data-test="presence-member"]')
                    .count()) === 1 &&
                (await other
                    .locator('[data-test="presence-member"]')
                    .count()) === 1,
        );

        // The member chooses C3: Ada sees it, in their colour, with their name
        await cellOf(other, 'C3').click();
        const theirs = page.locator(
            `[data-test="sheet-remote"][data-name="${memberName}"]`,
        );
        await soon(
            "the other's chosen cell is drawn, with their name",
            async () => {
                const box = await theirs.boundingBox().catch(() => null);
                const c3 = await cellOf(page, 'C3').boundingBox();

                return (
                    !!box &&
                    !!c3 &&
                    Math.abs(box.x - c3.x) < 3 &&
                    Math.abs(box.y - c3.y) < 3
                );
            },
        );

        // They start typing in A9: Ada sees where
        await cellOf(other, 'A9').click();
        await other.keyboard.type('from the member');
        await soon('where the other is typing is shown', async () =>
            (await theirs.innerText().catch(() => '')).includes('typing'),
        );
        await other.keyboard.press('Enter');
        await soon(
            'what they typed shows on the other screen',
            async () => (await text(page, 'A9')) === 'from the member',
            () => text(page, 'A9'),
        );

        // A formula: its result comes once the server has worked it out
        await cellOf(other, 'G2').click();
        await other.keyboard.type('=B2*2');
        await other.keyboard.press('Enter');
        await soon(
            "a formula typed elsewhere shows its result once it's saved",
            async () => (await text(page, 'G2')) === '17800000',
            () => text(page, 'G2'),
            { timeout: 15000 },
        );

        // Ada changes B2: on the member's screen, B2 and the formulas that follow it
        await cellOf(page, 'B2').click();
        await page.keyboard.type('9200000');
        await page.keyboard.press('Enter');
        await soon(
            'a change reaches the other, and the formulas that follow it',
            async () =>
                (await text(other, 'B2')) === '9,200,000' &&
                (await text(other, 'D2')) === '1,600,000' &&
                (await text(other, 'G2')) === '18400000',
            async () => [
                await text(other, 'B2'),
                await text(other, 'D2'),
                await text(other, 'G2'),
            ],
            { timeout: 15000 },
        );

        // Claude over MCP: both see its edit, shown as Claude's
        tinker(
            `App\\Support\\Spreadsheet\\SheetEdits::apply(App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->first(), [['op' => 'set', 'sheet' => 'Value', 'cell' => 'A10', 'value' => 'from Claude']], App\\Models\\User::where('email', '${MEMBER}')->first(), via: 'claude'); echo 'ok';`,
        );
        await soon(
            "an edit by Claude shows on both screens, as Claude's",
            async () =>
                (await text(page, 'A10')) === 'from Claude' &&
                (await text(other, 'A10')) === 'from Claude' &&
                (await page.locator('[data-test="sheet-claude"]').count()) +
                    (await other
                        .locator('[data-test="sheet-claude"]')
                        .count()) >=
                    1,
            undefined,
            { timeout: 15000 },
        );

        // All of it kept in the file
        check(
            'all of it is in the file',
            tinker(
                `$s = App\\Support\\Spreadsheet\\DriveSheets::sheet(App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->first(), 0); echo $s['grid'][8][0]['v'].'|'.$s['grid'][9][0]['v'].'|'.$s['grid'][1][6]['v'];`,
            ) === 'from the member|from Claude|18400000',
        );

        // The member leaves: Ada no longer sees them
        await other.close();
        await soon(
            'one who leaves is no longer shown',
            async () =>
                (await page
                    .locator('[data-test="presence-member"]')
                    .count()) === 0 && (await theirs.count()) === 0,
        );
    },
    { canvas: false },
);
