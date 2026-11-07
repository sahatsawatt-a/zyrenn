// A formula column written by someone new to formulas: the table's fields
// clicked in, what it comes to on the first rows before saving, a slip caught
// by name and put right, "Add up" built from plain words, and saved. Then the
// same box on a phone. Makes a table over MCP, and takes it away again.
import { SHOTS, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Formulas ${RUN}`;

const makeTable = (afterwards) => {
    const args = Buffer.from(
        JSON.stringify({
            title: TITLE,
            columns: [
                { label: 'Item', type: 'varchar' },
                { label: 'Price', type: 'numeric' },
                { label: 'Qty', type: 'integer' },
                { label: 'Done', type: 'boolean' },
            ],
            rows: [
                { Item: 'Tea', Price: 40, Qty: 2, Done: true },
                { Item: 'Cake', Price: 90, Qty: 1, Done: false },
                { Item: 'Juice', Price: 55, Qty: 3, Done: true },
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
        const box = test('column-expression');
        const values = () => test('formula-preview-value').allInnerTexts();

        await page.goto(`${base}/tables/${ref}`);
        await test('table-row').first().waitFor();

        await test('add-column').first().click();
        await test('column-label').fill('Total');
        await test('column-type-formula').click();
        await test('formula-editor').waitFor();

        // ------------------------------------------- nothing written yet
        await soon(
            'the table’s fields are offered as chips, with formulas to start from',
            async () =>
                (await test('formula-chips').innerText()).includes('Price') &&
                (await test('formula-examples').isVisible()),
            () => test('formula-chips').innerText(),
        );
        check(
            'the examples use the table’s own numbers, not its row numbers',
            (await test('formula-examples').innerText()).includes(
                '[Price] × [Qty]',
            ),
            await test('formula-examples').innerText(),
        );

        // ------------------------------------------- fields clicked in
        const chip = (label) =>
            test('formula-chips').getByRole('button', {
                name: label,
                exact: true,
            });
        await chip('Price').click();
        await box.press('End');
        await box.pressSequentially(' * ');
        await chip('Qty').click();
        check(
            'a field clicked goes in where the cursor is, as the formula reads it',
            (await box.inputValue()) === '[Price] * [Qty]',
            await box.inputValue(),
        );
        await soon(
            'what it comes to on the first rows shows before saving',
            async () =>
                JSON.stringify(await values()) ===
                JSON.stringify(['80', '90', '165']),
            async () => JSON.stringify(await values()),
        );
        await page.screenshot({ path: `${SHOTS}/tables-formula-preview.png` });

        // ------------------------------------------- a slip, by name
        await box.fill('[Price] * Qyt');
        await soon(
            'a name the table hasn’t is underlined, with what it likely meant',
            async () =>
                (await test('formula-slips').innerText()).includes(
                    'did you mean',
                ) && (await test('formula-slips').innerText()).includes('Qty'),
            () => test('formula-slips').innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/tables-formula-slip.png` });
        await test('formula-fix-0').click();
        await soon(
            'one click puts it right',
            async () =>
                (await box.inputValue()) === '[Price] * [Qty]' &&
                !(await test('formula-slips').count()),
            () => box.inputValue(),
        );

        // ------------------------------------------- suggestions as typed
        await box.fill('[Price] * q');
        await box.press('End');
        await box.focus();
        await soon(
            'typing offers the fields going on from it',
            async () =>
                (await test('formula-suggestions').innerText()).includes('Qty'),
            () =>
                test('formula-suggestions')
                    .innerText()
                    .catch(() => ''),
        );
        await box.press('Tab');
        check(
            'Tab takes the first',
            (await box.inputValue()) === '[Price] * [Qty]',
            await box.inputValue(),
        );

        // ------------------------------------------- built from plain words
        await box.fill('');
        await test('formula-build').click();
        await test('formula-build-addUp').click();
        await test('formula-build-form').waitFor();
        await test('formula-build-field').selectOption({ label: 'Price' });
        await test('formula-build-use').click();
        const sumWritten = await box.inputValue();
        check(
            '“Add up” writes the formula for it',
            sumWritten === `sum(table("${TITLE}").price)`,
            sumWritten,
        );
        await soon(
            'and every row shows the total, 185',
            async () =>
                JSON.stringify(await values()) ===
                JSON.stringify(['185', '185', '185']),
            async () => JSON.stringify(await values()),
        );

        // ------------------------------------------- saved, as before
        await box.fill('[Price] * [Qty]');
        await box.press('Enter');
        await soon(
            'Enter still saves, and the column works out every row',
            async () =>
                (await page.locator('[data-test="formula-editor"]').count()) ===
                0,
            '',
            // Saved through the server first: a moment longer on the built app
            { timeout: 10000 },
        );
        const kept = await until(
            () =>
                tinker(
                    `echo App\\Models\\Table\\Table::where('ref_id', '${ref}')->first()->columns->firstWhere('label', 'Total')?->options_meta['expression'] ?? '';`,
                ) || null,
            { timeout: 8000 },
        );
        check('kept as written', kept === '[Price] * [Qty]', kept);

        // ------------------------------------------- on a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await test('add-column').first().click();
        await test('column-type-formula').click();
        await test('formula-editor').waitFor();
        await soon(
            'on a phone too, with the fields and examples',
            async () =>
                (await test('formula-chips').innerText()).includes('Total') &&
                (await test('formula-examples').isVisible()),
            () =>
                test('formula-chips')
                    .innerText()
                    .catch(() => ''),
        );
        const fits = await test('formula-editor').evaluate(
            (editor) => editor.getBoundingClientRect().right <= 390,
        );
        check('the editor fits a phone', fits);
        await page.screenshot({ path: `${SHOTS}/tables-formula-phone.png` });
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);
