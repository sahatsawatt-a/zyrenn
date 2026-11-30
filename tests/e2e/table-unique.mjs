// A column that takes each value once. Turned on while two rows share a
// value (whatever its case), it says so and marks them, and "Show them" lists
// only those to choose from -- where a change lands on the row shown, not the
// row kept at that place. Once they differ, a value another row has is
// refused in words and the cell keeps its own.
import { SHOTS, open, reopen, runBoard, saved, tinker } from './harness.mjs';

const TITLE = `Unique ${Date.now().toString().slice(-6)}`;
const USER = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->firstOrFail()`;

await runBoard(
    '/tables',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const rows = page.locator('[data-test="table-row"]');
        const code = (row) =>
            rows.nth(row).locator('[data-column="code"] input').first();
        const done = (row) =>
            rows.nth(row).locator('[data-column="done"] [role="checkbox"]');
        const toast = (words) =>
            page.locator('[data-sonner-toast]', { hasText: words });
        const unique = page.locator('[data-test="column-unique"]');
        const bar = page.locator('[data-test="table-repeats"]');
        const marks = page.locator('[data-test="cell-repeated"]');
        // What the table keeps, row by row in id order
        const kept = () =>
            tinker(
                `$t = App\\Models\\Table\\Table::where('ref_id', '${ref}')->first(); echo json_encode(collect(App\\Support\\Table\\TableStorage::rows($t))->map(fn ($r) => [$r['code'], $r['done']]));`,
            );

        // The table behind the scenes: A1 is in the second and third rows,
        // so shown alone they sit at places the first row is kept at
        const ref = tinker(
            `$t = App\\Models\\Table\\Table::factory()->create(['user_id' => ${USER}->id, 'project_id' => null, 'title' => '${TITLE}']);
            App\\Support\\Table\\TableStorage::newColumn($t, ['label' => 'Code', 'type' => 'varchar']);
            App\\Support\\Table\\TableStorage::newColumn($t, ['label' => 'Done', 'type' => 'boolean']);
            $t = $t->fresh('columns');
            foreach (['B2', 'A1', 'a1'] as $c) { App\\Support\\Table\\TableStorage::insertRow($t, ['code' => $c, 'done' => false]); }
            echo $t->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `$t = App\\Models\\Table\\Table::where('ref_id', '${ref}')->first(); if ($t) { App\\Support\\Table\\TableStorage::drop($t); $t->delete(); } echo 'ok';`,
            ),
        );

        await open(page, `${base}/tables/${ref}`);
        await rows.nth(2).waitFor();
        check('nothing is marked before', (await bar.count()) === 0);

        const editCode = async () => {
            await page
                .locator('[data-test="column-header"][data-column="code"]')
                .hover();
            await page
                .locator(
                    '[data-test="column-header"][data-column="code"] [data-test="column-menu"]',
                )
                .click();
            await page.getByText(/edit field/i).click();
            await page.locator('[data-test="column-limits"]').waitFor();
        };

        await editCode();
        await page.locator('[data-test="column-limits"] summary').click();
        await unique.click();
        await page.locator('[data-test="column-save"]').click();
        await page
            .locator('[data-test="column-limits"]')
            .waitFor({ state: 'detached' });
        await soon(
            'turned on while two rows share a value: it says which, and marks both',
            async () =>
                (await toast('has “A1” in 2 rows').isVisible()) &&
                (await bar.isVisible()) &&
                (await marks.count()) === 2,
            async () =>
                `${await page.locator('[data-sonner-toast]').allInnerTexts()}; ${await marks.count()} marked`,
        );
        await saved(page);

        await page.locator('[data-test="table-repeats-show"]').click();
        await soon(
            '“Show them” lists only those rows',
            async () => (await rows.count()) === 2,
            () => rows.count(),
        );
        await page.locator('[title="Select every row shown"]').click();
        await soon('and selecting every row shown takes only them', () =>
            page.getByText('2 rows selected').isVisible(),
        );
        await page.locator('[title="Select every row shown"]').click();
        await page.screenshot({ path: `${SHOTS}/table-unique-repeats.png` });

        // Changed where they are shown: the first shown is kept second
        await done(0).click();
        await code(1).fill('C3');
        await code(1).press('Tab');
        await soon(
            'once they differ the marks go, and every row shows again',
            async () => (await bar.count()) === 0 && (await rows.count()) === 3,
            () => rows.count(),
        );
        await saved(page);
        await soon(
            'each change was kept on the row it was made on',
            async () => kept() === '[["B2",false],["A1",true],["C3",false]]',
            async () => kept(),
        );

        // A search moves rows too: the one found is ticked, not the first kept
        await page.locator('[data-test="table-search"]').fill('C3');
        await soon(
            'a search finds one',
            async () => (await rows.count()) === 1,
        );
        await done(0).click();
        await page.locator('[data-test="table-search"]').fill('');
        await soon('every row back', async () => (await rows.count()) === 3);
        check(
            'the row found was ticked on the screen, and only it',
            (await done(0).getAttribute('data-state')) !== 'checked' &&
                (await done(2).getAttribute('data-state')) === 'checked',
        );
        await saved(page);

        await code(1).fill('b2');
        await code(1).press('Tab');
        await soon(
            'a value another row has is refused whatever its case, and the cell keeps its own',
            async () =>
                (await toast('already has “b2” (ID 1)').isVisible()) &&
                (await code(1).inputValue()) === 'A1',
            async () =>
                `${await code(1).inputValue()}; ${await page.locator('[data-sonner-toast]').allInnerTexts()}`,
        );
        await page.screenshot({ path: `${SHOTS}/table-unique.png` });

        await reopen(page);
        await rows.nth(2).waitFor();
        check(
            'and what is kept is what was meant',
            kept() === '[["B2",false],["A1",true],["C3",true]]',
            kept(),
        );
        await editCode();
        check(
            'the column still takes each value once',
            (await unique.getAttribute('data-state')) === 'checked',
            await unique.getAttribute('data-state'),
        );
    },
    { canvas: false },
);
