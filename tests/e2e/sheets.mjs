// The Spreadsheets app (#189): a spreadsheet previewed in the Drive -- sheets
// as tabs, cells as Excel shows them, a formula seen in the bar, links shown
// under a cell chosen,
// nothing to change there -- and opened from there in the app, where it is
// typed into, its formulas worked out again, words spilled over a cell not
// keeping its clicks, columns and rows sized by their edges, a picture moved
// and taken away, an edit made elsewhere (as Claude
// makes them over MCP) shown without reopening, a sheet added, all fitting a
// phone. A new one made from the app's list. Its books are made behind the
// scenes and taken away after.
import { open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now();
const NAME = `E2E Sheet ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const made = (name) =>
    `App\\Models\\Drive\\DriveFile::where('user_id', ${user}->id)->where('name', 'like', '${name}%')`;

await runBoard(
    '/drive',
    async ({ page, check, soon, afterwards }) => {
        // The same small book the PHP tests read (Tests\TestCase::workbook)
        const ref = tinker(
            `$path = (new ReflectionMethod(Tests\\TestCase::class, 'workbook'))->invoke(null, 'xlsx'); echo App\\Models\\Drive\\DriveFile::keep($path, '${NAME}.xlsx', ${user}, null, ${user})->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `${made(NAME)}->withTrashed()->get()->each->forceDelete(); ${made(`E2E New ${RUN}`)}->withTrashed()->get()->each->forceDelete(); echo 'ok';`,
            ),
        );
        const origin = new URL(page.url()).origin;

        // ------------------------------------------- Previewed in the Drive
        await open(page, `${origin}/drive`);
        const card = page
            .locator('[data-layout]', { hasText: `${NAME}.xlsx` })
            .first();
        await card.waitFor();
        await card.click({ button: 'right', position: { x: 40, y: 40 } });
        await page.getByRole('menuitem', { name: 'Open' }).click();

        const preview = page.locator('[data-test="sheet-preview"]');
        const cellIn = (where, at) => {
            const [, col, row] = /^([A-Z]+)(\d+)$/.exec(at);
            return where.locator(
                `[data-at="${row}:${col.charCodeAt(0) - 64}"]`,
            );
        };
        const textIn = (where, at) =>
            cellIn(where, at)
                .innerText()
                .catch(() => '');

        await soon(
            'previewed in the Drive: its sheets as tabs, its cells as Excel shows them',
            async () =>
                (await preview
                    .locator('[data-test="sheet-tab-0"]')
                    .innerText()) === 'Value' &&
                (await preview
                    .locator('[data-test="sheet-tab-1"]')
                    .innerText()) === 'Terms' &&
                (await textIn(preview, 'A1')) === 'ที่ดิน' &&
                (await textIn(preview, 'B2')) === '8,900,000' &&
                (await textIn(preview, 'D2')) === '1,547,826',
            async () => [
                await textIn(preview, 'A1'),
                await textIn(preview, 'D2'),
            ],
        );
        await cellIn(preview, 'D2').click();
        const previewBar = preview.locator('[data-test="sheet-formula"]');
        await soon(
            'a formula is seen in the bar when its cell is chosen',
            async () => (await previewBar.inputValue()) === '=B2/C2',
        );
        // A link cell chosen shows its link in a box under it, as Google Sheets does
        const chip = preview.locator('[data-test="sheet-link-chip"]');
        await cellIn(preview, 'E2').click();
        await soon(
            'a real link is shown under its cell when chosen, to open from there',
            async () =>
                (await chip.getAttribute('href').catch(() => null)) ===
                'https://example.com/a',
        );
        // (The box lies over the cell below, as in Google Sheets: the arrow key goes there)
        await page.keyboard.press('ArrowDown');
        await soon(
            'a plain URL too',
            async () =>
                (await chip.getAttribute('href').catch(() => null)) ===
                'https://example.com/b',
        );
        await cellIn(preview, 'D3').click();
        await soon(
            'and no box on a cell without one',
            async () => (await chip.count()) === 0,
        );
        check(
            'a merge spans its cells',
            (await cellIn(preview, 'A6').getAttribute('colspan')) === '3',
        );
        await page.keyboard.type('123');
        check(
            'the preview changes nothing: no tools, the bar and cell only read',
            (await preview.locator('[data-test="sheet-bold"]').count()) === 0 &&
                (await previewBar.getAttribute('readonly')) !== null &&
                (await textIn(preview, 'D2')) === '1,547,826',
        );

        // ------------------------------------------ Edited in the app
        await preview.locator('[data-test="sheet-open-in-app"]').click();
        await page.waitForURL(`**/sheets/${ref}`);
        const editor = page.locator('[data-test="sheet-editor"]');
        const cell = (at) => cellIn(editor, at);
        const text = (at) => textIn(editor, at);
        await soon(
            'opened in Spreadsheets, on its own page',
            async () => (await text('A1')) === 'ที่ดิน',
        );

        await editor.locator('[data-test="sheet-formulas"]').click();
        await soon(
            'Show formulas puts each formula on its cell',
            async () => (await text('D2')) === '=B2/C2',
        );
        await editor.locator('[data-test="sheet-formulas"]').click();

        await cell('B2').click();
        await page.keyboard.type('9200000');
        await page.keyboard.press('Enter');
        await soon(
            'typed into, saved, and its formulas worked out again',
            async () =>
                (await text('B2')) === '9,200,000' &&
                (await text('D2')) === '1,600,000',
            async () => [await text('B2'), await text('D2')],
            { timeout: 15000 },
        );
        check(
            'kept in the file, with the file as it was kept beside it',
            tinker(`echo ${made(NAME)}->count();`) === '2',
        );

        // An edit made elsewhere, as MCP's edit-spreadsheet makes it
        tinker(
            `App\\Support\\Spreadsheet\\SheetEdits::apply(App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->first(), [['op' => 'set', 'cell' => 'A9', 'value' => 'from Claude']]); echo 'ok';`,
        );
        await soon(
            'an edit made elsewhere is shown without reopening',
            async () => (await text('A9')) === 'from Claude',
            () => text('A9'),
            { timeout: 15000 },
        );

        // Long words run over the empty cells beside them; a click there
        // chooses the cell clicked, not the one the words are in
        await cell('A11').click();
        await page.keyboard.type(
            'A long line of words that runs over the empty cells beside it',
        );
        await page.keyboard.press('Enter');
        await soon(
            'long words spill over the empty cells beside them',
            async () =>
                (await cell('A11')
                    .locator('span.pointer-events-none')
                    .count()) === 1,
        );
        const spill = await cell('B11').boundingBox();
        await page.mouse.click(
            spill.x + spill.width / 2,
            spill.y + spill.height / 2,
        );
        await soon(
            'a click on the words spilled over B11 chooses B11, as in Excel and Google Sheets',
            async () =>
                (await editor
                    .locator('[data-test="sheet-place"]')
                    .getAttribute('placeholder')) === 'B11',
            () =>
                editor
                    .locator('[data-test="sheet-place"]')
                    .getAttribute('placeholder'),
        );

        // Columns and rows sized by dragging their edges, as in Excel and Google Sheets
        const kept = (php) =>
            tinker(
                `$s = App\\Support\\Spreadsheet\\DriveSheets::sheet(App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->first(), 0); echo ${php};`,
            );
        const drag = async (locator, dx, dy) => {
            await locator.scrollIntoViewIfNeeded();
            const box = await locator.boundingBox();
            const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y + dy, { steps: 6 });
            await page.mouse.up();
        };
        const wideB = (await cell('B1').boundingBox()).width;
        await drag(
            editor.locator('[data-test="sheet-col-edge"]').nth(1),
            60,
            0,
        );
        await soon(
            'a column dragged wider, and kept in the file',
            () => Number(kept(`$s['widths'][2] ?? 0`)) >= wideB + 50,
            () => kept(`json_encode($s['widths'])`),
            { timeout: 15000 },
        );
        await drag(
            editor.locator('[data-test="sheet-row-edge"]').nth(2),
            0,
            20,
        );
        await soon(
            'a row dragged taller, and kept in the file',
            () => Number(kept(`$s['heights'][3] ?? 0`)) >= 36,
            () => kept(`json_encode($s['heights'])`),
            { timeout: 15000 },
        );
        await editor.locator('[data-test="sheet-col-edge"]').first().dblclick();
        await soon(
            'a column edge double-clicked: as wide as its widest words',
            () => {
                const wide = Number(kept(`$s['widths'][1] ?? 0`));
                // "A long line of words ..." in A11 is about 400 px
                return wide > 300 && wide < 600;
            },
            () => kept(`json_encode($s['widths'])`),
            { timeout: 15000 },
        );

        // A picture on the sheet, moved by dragging it, then taken away
        tinker(
            `$i = imagecreatetruecolor(160, 90); $p = tempnam(sys_get_temp_dir(), 'png'); imagepng($i, $p); $f = App\\Models\\Drive\\DriveFile::keep($p, '${NAME} map.png', ${user}, null, ${user}); App\\Support\\Spreadsheet\\SheetEdits::apply(App\\Models\\Drive\\DriveFile::where('ref_id', '${ref}')->first(), [['op' => 'add_picture', 'file' => $f->ref_id, 'at' => 'E8']]); echo 'ok';`,
        );
        const picture = editor.locator('[data-test="sheet-picture"]').first();
        await picture.waitFor();
        await drag(picture, 160, 70);
        await soon(
            'a picture dragged to another cell, and kept there',
            () => kept(`$s['pictures'][0]['at'] ?? ''`) !== 'E8',
            () => kept(`json_encode($s['pictures'])`),
            { timeout: 15000 },
        );
        await picture.click();
        await page.keyboard.press('Delete');
        await soon(
            'a picture chosen and Delete pressed: taken away',
            () => kept(`count($s['pictures'])`) === '0',
            undefined,
            { timeout: 15000 },
        );

        await editor.locator('[data-test="sheet-add"]').click();
        const naming = page.getByRole('dialog', { name: 'Add a sheet' });
        await naming.getByRole('textbox').fill('สรุป');
        await naming.getByRole('button', { name: 'Add' }).click();
        await soon(
            'a sheet added, and shown',
            async () =>
                (await editor
                    .locator('[data-test="sheet-tab-2"]')
                    .innerText()
                    .catch(() => '')) === 'สรุป' &&
                (await editor
                    .locator('[data-test="sheet-tab-2"]')
                    .getAttribute('aria-current')) === 'page',
        );

        // On a phone: the page fits the screen, the grid scrolls inside it
        await page.setViewportSize({ width: 390, height: 844 });
        await editor.locator('[data-test="sheet-tab-0"]').click();
        await soon(
            'on a phone it fits the screen, its grid scrolling within',
            async () => {
                const grid = await editor
                    .locator('[data-test="sheet-grid"]')
                    .evaluate((el) => [
                        el.scrollWidth,
                        el.clientWidth,
                        el.getBoundingClientRect().right,
                    ]);
                return (
                    grid[0] > grid[1] &&
                    grid[2] <= 390 &&
                    (await text('A1')) === 'ที่ดิน'
                );
            },
        );
        await page.setViewportSize({ width: 1500, height: 950 });

        // ------------------------------------- A new one, from the app's list
        await open(page, `${origin}/sheets`);
        await soon('the app lists the spreadsheets in the Drive', () =>
            page.locator(`[data-test="sheet-${ref}"]`).isVisible(),
        );
        await page.locator('[data-test="new-spreadsheet"]').click();
        const asking = page.getByRole('dialog', { name: 'New spreadsheet' });
        await asking.getByRole('textbox').fill(`E2E New ${RUN}`);
        await asking.getByRole('button', { name: 'Create' }).click();
        await soon(
            'a new spreadsheet opens on its page with one empty sheet',
            async () =>
                (await editor
                    .locator('[data-test="sheet-tab-0"]')
                    .innerText()
                    .catch(() => '')) === 'Sheet1',
        );
        await cell('A1').click();
        await page.keyboard.type('สวัสดี');
        await page.keyboard.press('Enter');
        await soon(
            'and is typed into like any other',
            () =>
                tinker(
                    `echo App\\Support\\Spreadsheet\\DriveSheets::sheet(${made(`E2E New ${RUN}`)}->where('name', 'not like', '%(original)%')->first(), 0)['grid'][0][0]['v'] ?? '';`,
                ) === 'สวัสดี',
            undefined,
            { timeout: 15000 },
        );
    },
    { canvas: false },
);
