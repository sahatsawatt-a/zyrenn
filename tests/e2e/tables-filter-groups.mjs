import { execFileSync } from 'node:child_process';
// A table's filters joined by any, and groups of them (#138): out of the way
// until asked for, and giving the same rows in the grid, the other views, the
// count and the export. The plain list of filters stays as it was.
import { readFileSync } from 'node:fs';
import { SHOTS, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Groups ${RUN}`;
const PHONE = { width: 390, height: 844 };

const makeTable = (afterwards) => {
    const args = Buffer.from(
        JSON.stringify({
            title: TITLE,
            columns: [
                { label: 'Job', type: 'varchar' },
                { label: 'Cost', type: 'numeric' },
                { label: 'Due', type: 'date' },
                {
                    label: 'Status',
                    type: 'select',
                    choices: ['Open', 'Done'],
                },
            ],
            rows: [
                { Job: 'Roof', Cost: 900, Due: '2026-01-10', Status: 'Open' },
                { Job: 'Door', Cost: 40, Due: '2026-03-10', Status: 'Done' },
                { Job: 'Paint', Cost: 250, Status: 'Open' },
                { Job: 'Fence', Cost: 120, Due: '2026-03-20', Status: 'Done' },
            ],
        }),
    ).toString('base64');

    tinker(
        `App\\Mcp\\Servers\\UserServer::actingAs(App\\Models\\User::where('email', '${WHO}')->firstOrFail())->tool(App\\Mcp\\Tools\\Tables\\CreateTable::class, json_decode(base64_decode('${args}'), true)); echo 'ok';`,
    );
    const ref = tinker(
        `echo App\\Models\\User::where('email', '${WHO}')->firstOrFail()->tables()->where('title', '${TITLE}')->value('ref_id');`,
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Table\\Table::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
        ),
    );

    return ref;
};

await runBoard(
    '/tables',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const ref = makeTable(afterwards);
        const box = test('filter-box');
        const shot = (name) =>
            page.screenshot({
                path: `${SHOTS}/${name}`,
                animations: 'disabled',
            });

        /** The jobs in the grid, in order. */
        const jobs = async () => {
            const cells = test('table-row').locator(
                '[data-column="job"] input',
            );
            const out = [];

            for (let at = 0; at < (await cells.count()); at++) {
                out.push(await cells.nth(at).inputValue());
            }

            return out.join();
        };
        const shows = (label, wanted) =>
            soon(label, async () => (await jobs()) === wanted, jobs);

        /** Fills in one condition row, by what it should say. */
        const fillRow = async (row, column, how, value) => {
            const choose = async (label, option) => {
                await row.getByRole('combobox', { name: label }).click();
                const item = page.getByRole('option', {
                    name: option,
                    exact: true,
                });
                await item.click();
                await item.waitFor({ state: 'hidden' });
            };

            await choose('Column', column);
            await choose('How it compares', how);

            if (value !== undefined) {
                await row.locator('[data-test="filter-value"]').fill(value);
            }
        };
        const rows = test('filter-row');
        const openBox = async () => {
            await test('table-filter').click();
            await box.waitFor();
        };
        const closeBox = async () => {
            await page.keyboard.press('Escape');
            await box.waitFor({ state: 'hidden' });
        };

        await open(page, `${base}/tables/${ref}`);
        await test('table-row').nth(3).waitFor();

        // ---- The plain list, as it always was ----
        await openBox();
        check(
            'the plain box offers no groups until asked',
            (await test('filter-add-group').count()) === 0 &&
                (await test('filter-match-or').count()) === 0,
        );
        await shot('groups-plain.png');
        await page.getByRole('button', { name: 'Add a filter' }).click();
        await fillRow(rows.nth(0), 'Cost', '>', '100');
        await shows('one plain filter narrows the rows', 'Roof,Paint,Fence');
        await page.getByRole('button', { name: 'Add a filter' }).click();
        await fillRow(rows.nth(1), 'Status', 'is', 'Done');
        await shows('two plain filters must both be met', 'Fence');
        check(
            'with no word between them',
            (await test('filter-join').count()) === 0,
        );

        // ---- Any ----
        await test('filter-more').click();
        await test('filter-match-or').waitFor();
        await shows('asking for more changes nothing by itself', 'Fence');
        await test('filter-match-or').click();
        await shows('Any takes rows that meet either', 'Roof,Door,Paint,Fence');
        check(
            'and says OR between them',
            (await test('filter-join').first().innerText())
                .trim()
                .toLowerCase() === 'or',
        );

        // ---- A half-typed condition says nothing yet ----
        await page.getByRole('button', { name: 'Add a filter' }).click();
        await shows(
            'a new empty condition under Any changes nothing',
            'Roof,Door,Paint,Fence',
        );
        await rows.nth(2).getByTitle('Remove this filter').click();
        await rows.nth(2).waitFor({ state: 'detached' });

        // ---- A group: Cost > 100 AND (Status is Done OR Job contains Roof) ----
        await rows.nth(1).getByTitle('Remove this filter').click();
        await rows.nth(1).waitFor({ state: 'detached' });
        await test('filter-match-and').click();
        await test('filter-add-group').click();
        const group = test('filter-group').first();
        await group.waitFor();
        await shows(
            'a new group with nothing in it changes nothing',
            'Roof,Paint,Fence',
        );
        await fillRow(
            group.locator('[data-test="filter-row"]').first(),
            'Status',
            'is',
            'Done',
        );
        await group.locator('[data-test="group-add-condition"]').click();
        await fillRow(
            group.locator('[data-test="filter-row"]').nth(1),
            'Job',
            'contains',
            'Roof',
        );
        await shows('A and (B or C) gives the rows that fit', 'Roof,Fence');
        check(
            'the button counts the conditions in the group too',
            (await test('table-filter').innerText()).includes('3'),
            await test('table-filter').innerText(),
        );
        check(
            'the count says so',
            (await test('table-count').innerText()).includes('2 of 4'),
            await test('table-count').innerText(),
        );
        await shot('groups-built.png');

        // ---- The group's own join, and the outer one ----
        await group.locator('[data-test="group-match-and"]').click();
        await shows('the group joined by All narrows it', '');
        await group.locator('[data-test="group-match-or"]').click();
        await test('filter-match-or').click();
        await shows('A or (B or C) takes any of them', 'Roof,Door,Paint,Fence');
        await test('filter-match-and').click();
        await shows('and back', 'Roof,Fence');

        await closeBox();

        // ---- The same rows everywhere the filters reach ----
        await test('tab-gallery').click();
        await test('view-gallery').waitFor();
        const cards = () =>
            test('view-gallery').locator('article h4').allInnerTexts();
        await soon(
            'the gallery shows the same rows',
            async () => (await cards()).join() === 'Roof,Fence',
            cards,
        );
        await test('tab-board').click();
        await test('view-board').waitFor();
        const onBoard = async () =>
            (await test('view-board').innerText()).toString();
        await soon(
            'the board does too',
            async () => {
                const text = await onBoard();

                return (
                    text.includes('Roof') &&
                    text.includes('Fence') &&
                    !text.includes('Door') &&
                    !text.includes('Paint')
                );
            },
            onBoard,
        );
        await test('tab-grid').click();
        await test('table-row').first().waitFor();

        const download = page.waitForEvent('download');
        await test('table-export').click();
        await test('table-export-csv').click();
        const file = readFileSync(await (await download).path(), 'utf8');
        check(
            'Export takes the same rows',
            file.includes('Roof') &&
                file.includes('Fence') &&
                !file.includes('Door') &&
                !file.includes('Paint'),
            file.replace(/\n/g, ' / ').slice(0, 160),
        );

        // The same rows as an Excel workbook: its words are in its sheet
        const workbook = page.waitForEvent('download');
        await test('table-export').click();
        await test('table-export-excel').click();
        const saved = await workbook;
        const words = execFileSync(
            'unzip',
            ['-p', await saved.path(), 'xl/worksheets/sheet1.xml'],
            { encoding: 'utf8' },
        );
        check(
            'and as Excel, the same rows, in a workbook named after the table',
            saved.suggestedFilename() !== 'table.xlsx' &&
                saved.suggestedFilename().endsWith('.xlsx') &&
                words.includes('Roof') &&
                words.includes('Fence') &&
                !words.includes('Door') &&
                !words.includes('Paint'),
            `${saved.suggestedFilename()}: ${words
                .replace(/<[^>]+>/g, ' ')
                .replace(/\s+/g, ' ')
                .slice(0, 160)}`,
        );

        // ---- Taken away ----
        await openBox();
        await group.locator('[data-test="group-remove"]').click();
        await shows('removing the group lifts it', 'Roof,Paint,Fence');
        await page.setViewportSize(PHONE);
        await test('filter-add-group').click();
        await group.waitFor();
        await group.locator('[data-test="group-add-condition"]').click();
        const placed = await box.boundingBox();
        check(
            'on a phone the box stays on the screen',
            placed.x >= 0 && placed.x + placed.width <= PHONE.width,
            `x ${Math.round(placed.x)}, width ${Math.round(placed.width)}`,
        );
        const topRow = rows.first();
        const bin = await topRow.getByTitle('Remove this filter').boundingBox();
        const first = await topRow
            .getByRole('combobox', { name: 'Column' })
            .boundingBox();
        const binMiddle = bin.y + bin.height / 2;
        check(
            'a plain condition keeps its bin on its first line there',
            binMiddle >= first.y && binMiddle <= first.y + first.height,
            `bin's middle at ${Math.round(binMiddle)}, column from ${Math.round(first.y)} to ${Math.round(first.y + first.height)}`,
        );
        const lastRow = await group
            .locator('[data-test="filter-row"]')
            .last()
            .boundingBox();
        check(
            'and a condition in a group stays inside it',
            lastRow.x + lastRow.width <= placed.x + placed.width,
            `row ends at ${Math.round(lastRow.x + lastRow.width)}, box at ${Math.round(placed.x + placed.width)}`,
        );
        await shot('groups-phone.png');
        await page.setViewportSize({ width: 1400, height: 900 });

        await test('filter-clear').click();
        await shows('Clear all lifts everything', 'Roof,Door,Paint,Fence');
        check(
            'and the box is plain again',
            (await test('filter-add-group').count()) === 0,
        );
        await closeBox();
    },
    { canvas: false },
);
