// A table's colour rules (#138): added from the bar, for a cell or a whole row,
// the first that fits winning; moved, taken back with undo, still there after a
// reload, on a date, in a table shown in a note, and on a phone.
import {
    SHOTS,
    makeNote,
    open,
    reopen,
    runBoard,
    saved,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Colours ${RUN}`;
const PHONE = { width: 390, height: 844 };

const makeTable = (afterwards) => {
    const args = Buffer.from(
        JSON.stringify({
            title: TITLE,
            columns: [
                { label: 'Job', type: 'varchar' },
                { label: 'Cost', type: 'numeric' },
                { label: 'Due', type: 'date' },
            ],
            rows: [
                { Job: 'Roof', Cost: 900, Due: '2026-01-10' },
                { Job: 'Door', Cost: 40, Due: '2026-03-10' },
                { Job: 'Paint', Cost: 250 },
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

const keptRules = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Table\\Table::where('ref_id', '${ref}')->first()->format_rules ?? []);`,
        ),
    );

await runBoard(
    '/tables',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const ref = makeTable(afterwards);

        const rowAt = (at) => test('table-row').nth(at);
        const toneOf = (at, column) =>
            column
                ? rowAt(at)
                      .locator(`[data-column="${column}"]`)
                      .getAttribute('data-tone')
                : rowAt(at).getAttribute('data-tone');
        const fill = (at, column) =>
            rowAt(at)
                .locator(`[data-column="${column}"]`)
                .evaluate((cell) => getComputedStyle(cell).backgroundColor);
        // Colours and boxes ease in: a picture is of where they end up
        const shot = (name) =>
            page.screenshot({
                path: `${SHOTS}/${name}`,
                animations: 'disabled',
            });
        const panel = test('colour-rules');
        const rule = (at) => test('colour-rule').nth(at);
        const pick = async (at, label, option) => {
            await rule(at).getByRole('combobox', { name: label }).click();
            await page
                .getByRole('option', { name: option, exact: true })
                .click();
            await page
                .getByRole('option', { name: option, exact: true })
                .waitFor({ state: 'hidden' });
        };
        const openPanel = async () => {
            await test('table-colours').click();
            await panel.waitFor();
        };
        const closePanel = async () => {
            await page.keyboard.press('Escape');
            await panel.waitFor({ state: 'hidden' });
        };

        // One's own changes are heard by others, not by this page
        let ownReloads = 0;
        page.on('request', (request) => {
            if (request.headers()['x-inertia-partial-data'] === 'formats') {
                ownReloads++;
            }
        });

        await open(page, `${base}/tables/${ref}`);
        await rowAt(2).waitFor();

        check(
            'a table with no rules shows no colours',
            (await page.locator('[data-tone]').count()) === 0,
        );

        // ---- A rule for a cell ----
        await openPanel();
        check(
            'and says so in its box',
            (await panel.innerText()).includes('No colour rules yet'),
        );
        await shot(`colours-empty.png`);
        await test('colour-rule-add').click();
        await rule(0).waitFor();
        check(
            'a rule with nothing typed colours nothing',
            (await page.locator('[data-tone]').count()) === 0,
        );
        await pick(0, 'Column', 'Cost');
        await pick(0, 'When', 'is more than');
        await rule(0).locator('[data-test="colour-value"]').fill('100');
        await rule(0).locator('[data-test="colour-value"]').press('Tab');
        await rule(0).locator('[data-test="colour-tone-amber"]').click();
        await soon(
            'a rule on Cost colours the cells over 100, and no others',
            async () =>
                (await toneOf(0, 'cost')) === 'amber' &&
                (await toneOf(1, 'cost')) === null &&
                (await toneOf(2, 'cost')) === 'amber' &&
                (await toneOf(0, 'job')) === null,
        );
        check(
            'and the colour is really there on the page',
            (await fill(0, 'cost')) !== (await fill(1, 'cost')),
            `${await fill(0, 'cost')} / ${await fill(1, 'cost')}`,
        );
        check(
            'the button counts the rules',
            (await test('table-colours').innerText()).trim() === '1',
        );

        // ---- A second, for the whole row: the first that fits wins, place by place ----
        await test('colour-rule-add').click();
        await rule(1).waitFor();
        await pick(1, 'Column', 'Cost');
        await pick(1, 'When', 'is more than');
        await rule(1).locator('[data-test="colour-value"]').fill('500');
        await rule(1).locator('[data-test="colour-value"]').press('Tab');
        await rule(1).locator('[data-test="colour-tone-sky"]').click();
        await rule(1).locator('[data-test="colour-scope-row"]').click();
        await soon(
            'a rule for the row colours it, and the earlier rule keeps its cell',
            async () =>
                (await toneOf(0)) === 'sky' &&
                (await toneOf(0, 'cost')) === 'amber' &&
                (await toneOf(2)) === null,
        );
        await shot(`colours-rules-open.png`);

        const nameCell = (at) =>
            rowAt(at)
                .locator('> div')
                .first()
                .evaluate((cell) => getComputedStyle(cell).backgroundColor);
        check(
            'the pinned number cell takes the row colour, solid',
            (await nameCell(0)) !== (await nameCell(1)) &&
                !/\/ 0\)|, 0\)$/.test(await nameCell(0)),
            await nameCell(0),
        );

        // ---- Moved: now the row's rule comes first ----
        await rule(1).locator('[data-test="colour-rule-up"]').click();
        await soon(
            'moved up, the row rule takes the cell as well',
            async () =>
                (await toneOf(0)) === 'sky' &&
                (await toneOf(0, 'cost')) === null,
        );
        check(
            'and a row it does not fit keeps the other rule',
            (await toneOf(2, 'cost')) === 'amber',
        );

        // ---- Undo and redo ----
        await closePanel();
        await test('table-undo').click();
        await soon(
            'undo puts the order back',
            async () =>
                (await toneOf(0)) === 'sky' &&
                (await toneOf(0, 'cost')) === 'amber',
        );
        await test('table-redo').click();
        await soon(
            'redo does it again',
            async () => (await toneOf(0, 'cost')) === null,
        );

        await openPanel();
        await rule(0).locator('[data-test="colour-rule-delete"]').click();
        await soon(
            'a rule can be removed',
            async () =>
                (await toneOf(0)) === null &&
                (await test('colour-rule').count()) === 1,
        );
        await closePanel();
        await test('table-undo').click();
        await soon(
            'and undo brings it back, where it was',
            async () =>
                (await toneOf(0)) === 'sky' &&
                (await toneOf(0, 'cost')) === null,
        );
        await saved(page);
        await until(() => keptRules(ref)[0]?.scope === 'row');
        check(
            'undo reaches the server too',
            keptRules(ref)
                .map((one) => one.scope)
                .join() === 'row,cell',
            JSON.stringify(keptRules(ref)),
        );

        // ---- Between, on numbers, typed ----
        await openPanel();
        await test('colour-rule-add').click();
        await rule(2).waitFor();
        await pick(2, 'Column', 'Cost');
        await pick(2, 'When', 'is between');
        await rule(2).locator('[data-test="colour-value"]').fill('30');
        await rule(2).locator('[data-test="colour-value"]').press('Tab');
        await rule(2).locator('[data-test="colour-up-to"]').fill('50');
        await rule(2).locator('[data-test="colour-up-to"]').press('Tab');
        await rule(2).locator('[data-test="colour-tone-emerald"]').click();
        await soon(
            'between finds what falls inside',
            async () => (await toneOf(1, 'cost')) === 'emerald',
        );
        await closePanel();
        await saved(page);

        // ---- Dates compare as dates; empties are found ----
        tinker(
            `$t = App\\Models\\Table\\Table::where('ref_id', '${ref}')->first(); $t->format_rules = [...$t->format_rules, ['id' => 'd', 'column' => 'due', 'condition' => 'between', 'value' => '2026-03-01', 'upTo' => '2026-03-31', 'tone' => 'purple', 'scope' => 'cell'], ['id' => 'e', 'column' => 'due', 'condition' => 'is_empty', 'value' => '', 'upTo' => '', 'tone' => 'rose', 'scope' => 'cell']]; $t->save(); echo 'ok';`,
        );
        await reopen(page);
        await rowAt(2).waitFor();
        await soon(
            'rules are still there after a reload',
            async () =>
                (await toneOf(0)) === 'sky' &&
                (await toneOf(1, 'cost')) === 'emerald',
        );
        check(
            'a date between two dates is coloured, and one outside is not',
            (await toneOf(1, 'due')) === 'purple' &&
                (await toneOf(0, 'due')) !== 'purple',
        );
        check('an empty cell is found', (await toneOf(2, 'due')) === 'rose');
        await shot(`colours-grid.png`);

        // ---- A value changed: the colour follows, with no reload ----
        const costAt = (at) =>
            rowAt(at).locator('[data-column="cost"] input').first();
        await costAt(1).fill('800');
        await costAt(1).press('Tab');
        await soon(
            'a new value changes the row colour at once',
            async () => (await toneOf(1)) === 'sky',
        );
        await costAt(1).fill('40');
        await costAt(1).press('Tab');
        await soon(
            'and back',
            async () =>
                (await toneOf(1)) === null &&
                (await toneOf(1, 'cost')) === 'emerald',
        );
        await saved(page);
        check(
            'changing rules here never reloaded them over what was just done',
            ownReloads === 0,
            `${ownReloads} reloads`,
        );

        // ---- Dark ----
        await page.evaluate(() =>
            document.documentElement.classList.add('dark'),
        );
        await shot(`colours-grid-dark.png`);
        await page.evaluate(() =>
            document.documentElement.classList.remove('dark'),
        );

        // ---- In a note: Cost is not shown there, and its rules still count ----
        const note = await makeNote(
            ctx,
            `Colour note ${RUN}`,
            `\`\`\`table\ntable: ${TITLE}\nview: table\ncolumns: Job, Due\n\`\`\``,
        );
        await open(page, `${base}/notes/${note}`);
        const inNote = page.locator('[data-test="view-table"] tbody tr');
        await inNote.nth(2).waitFor();
        await soon(
            'a table in a note colours its rows from a column it does not show',
            async () =>
                (await inNote.nth(0).getAttribute('data-tone')) === 'sky' &&
                (await inNote.nth(1).getAttribute('data-tone')) === null,
        );
        check(
            'and its cells',
            (await inNote
                .nth(1)
                .locator('td')
                .nth(1)
                .getAttribute('data-tone')) === 'purple',
        );
        check(
            'without drawing that column',
            !(await page.locator('[data-test="view-table"] thead').innerText())
                .toLowerCase()
                .includes('cost'),
        );
        await page
            .locator('[data-test="table-block"]')
            .first()
            .screenshot({ path: `${SHOTS}/colours-note.png` });

        // ---- On a phone ----
        await page.setViewportSize(PHONE);
        await shot(`colours-note-phone.png`);
        await open(page, `${base}/tables/${ref}`);
        await rowAt(2).waitFor();
        await openPanel();
        const box = await panel.boundingBox();
        check(
            'on a phone the box stays on the screen',
            box.x >= 0 && box.x + box.width <= PHONE.width,
            `x ${Math.round(box.x)}, width ${Math.round(box.width)}`,
        );
        const adding = test('colour-rule-add');
        await adding.scrollIntoViewIfNeeded();
        const addBox = await adding.boundingBox();
        check(
            'and with several rules, Add a rule can still be reached',
            addBox.y >= 0 && addBox.y + addBox.height <= PHONE.height,
            `y ${Math.round(addBox.y)}, of ${PHONE.height}`,
        );
        await shot(`colours-rules-phone.png`);
        await closePanel();
        await shot(`colours-grid-phone.png`);
    },
    { canvas: false },
);
