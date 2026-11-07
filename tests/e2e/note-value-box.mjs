// A note's live value written in the shared formula box: the owner's tables
// as chips, what it comes to now, a mistyped title put right in a click, a
// table's columns offered as typed, an average built a step at a time, kept
// with Enter -- and the box on a phone. Makes a table over MCP and a note,
// and takes both away again.
import { makeNote, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TABLE = `Budget ${RUN}`;

await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const args = Buffer.from(
            JSON.stringify({
                title: TABLE,
                columns: [
                    { label: 'Item', type: 'varchar' },
                    { label: 'THB', type: 'numeric' },
                ],
                rows: [
                    { Item: 'Tea', THB: 100 },
                    { Item: 'Hotel', THB: 250 },
                ],
            }),
        ).toString('base64');
        tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(App\\Models\\User::where('email', '${WHO}')->firstOrFail())->tool(App\\Mcp\\Tools\\Tables\\CreateTable::class, json_decode(base64_decode('${args}'), true)); echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\User::where('email', '${WHO}')->firstOrFail()->tables()->where('title', '${TABLE}')->get()->each->delete(); echo 'ok';`,
            ),
        );
        const ref = await makeNote(
            ctx,
            `Values ${RUN}`,
            `It costs {{ sum(table("${TABLE}").thb) }} in all.\n`,
        );

        const base = new URL(page.url()).origin;
        const chip = page.locator('[data-test="note-value"]').first();
        const box = page.locator('[data-test="note-value-expression"]');
        const now = () =>
            page
                .locator('[data-test="note-value-now"]')
                .innerText()
                .catch(() => '');

        await page.goto(`${base}/notes/${ref}`);
        // The first page after a deploy loads its pieces cold: a longer wait
        await soon(
            'the value shows what it comes to',
            async () => (await chip.innerText()).includes('350'),
            () => chip.innerText().catch(() => ''),
            { timeout: 15000 },
        );

        // ------------------------------------------- opened to change
        await chip.click();
        await box.waitFor();
        await soon(
            'its box offers the owner’s tables as chips, and says what it comes to now',
            async () =>
                (
                    await page
                        .locator('[data-test="formula-chips"]')
                        .innerText()
                ).includes(TABLE) && (await now()).includes('350'),
            async () => `${await now()}`,
        );

        // ------------------------------------------- a title mistyped
        await box.fill(`sum(table("Budgte ${RUN}").thb)`);
        await soon(
            'a title the owner hasn’t is caught, with the one it likely meant',
            async () =>
                (
                    await page
                        .locator('[data-test="formula-slips"]')
                        .innerText()
                ).includes(TABLE),
            () =>
                page
                    .locator('[data-test="formula-slips"]')
                    .innerText()
                    .catch(() => ''),
        );
        await page.screenshot({ path: `${SHOTS}/note-value-slip.png` });
        await page.locator('[data-test="formula-fix-0"]').click();
        await soon(
            'one click puts it right',
            async () =>
                (await box.inputValue()) === `sum(table("${TABLE}").thb)` &&
                (await now()).includes('350'),
            async () => `${await box.inputValue()} | ${await now()}`,
        );

        // ------------------------------------------- a column, as typed
        await box.fill(`sum(table("${TABLE}").T`);
        await box.focus();
        await box.press('End');
        await soon(
            'after a table, its columns are offered',
            async () =>
                (
                    await page
                        .locator('[data-test="formula-suggestions"]')
                        .innerText()
                ).includes('THB'),
            () =>
                page
                    .locator('[data-test="formula-suggestions"]')
                    .innerText()
                    .catch(() => ''),
        );

        // ------------------------------------------- built a step at a time
        await box.fill('');
        await page.locator('[data-test="note-value-build"]').click();
        await page
            .locator('[data-test="note-value-build-source"]')
            .selectOption(`table:${TABLE}`);
        await page
            .locator('[data-test="note-value-build-how"]')
            .selectOption('avg');
        const startsOn = await page
            .locator('[data-test="note-value-build-column"]')
            .inputValue();
        check(
            'it starts on the number column, not the row’s id',
            startsOn === 'thb',
            startsOn,
        );
        await page.locator('[data-test="note-value-build-use"]').click();
        await soon(
            'an average built from the table comes to 175',
            async () =>
                (await box.inputValue()) === `avg(table("${TABLE}").thb)` &&
                (await now()).includes('175'),
            async () => `${await box.inputValue()} | ${await now()}`,
        );

        // ------------------------------------------- kept with Enter
        await box.focus();
        await box.press('Enter');
        await soon(
            'Enter keeps it, and the note shows it',
            async () => (await chip.innerText()).includes('175'),
            () => chip.innerText(),
            { timeout: 10000 },
        );

        // ------------------------------------------- on a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await chip.click();
        await box.waitFor();
        const slipsShown = () =>
            page.locator('[data-test="formula-slips"]').count();
        check(
            'reopened, a kept title isn’t called a slip while the names come',
            (await slipsShown()) === 0,
            `${await slipsShown()} slips`,
        );
        await soon(
            'and once the tables are there, still none, with what it comes to',
            async () =>
                (
                    await page
                        .locator('[data-test="formula-chips"]')
                        .innerText()
                        .catch(() => '')
                ).includes(TABLE) &&
                (await now()).includes('175') &&
                (await slipsShown()) === 0,
            async () => `${await slipsShown()} slips | ${await now()}`,
        );
        const right = await page
            .locator('[data-test="note-value-expression"]')
            .evaluate((el) => el.getBoundingClientRect().right);
        check('on a phone the box fits the screen', right <= 390, `${right}`);
        await page.screenshot({ path: `${SHOTS}/note-value-phone.png` });
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);
