// A table's saved views (#138): named filters, sort, hidden columns and how it
// is drawn, back with one click, renamed, updated, deleted, and one the table
// opens on. A viewer can use them and not change them, and follows along live,
// colour rules too. Hiding a column in a view leaves the table as everyone has it.
import {
    SHOTS,
    deleteProject,
    open,
    reopen,
    runBoard,
    shareProject,
    signIn,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Views ${RUN}`;
const PHONE = { width: 390, height: 844 };

await runBoard(
    '/tables',
    async (ctx) => {
        const { page, check, soon, afterwards, problems, browser } = ctx;
        const shared = await shareProject(
            page,
            `Views ${RUN}`,
            MEMBER,
            'viewer',
        );
        const { base, project } = shared;
        afterwards(() => deleteProject(page, base, project));

        const args = Buffer.from(
            JSON.stringify({
                project,
                title: TITLE,
                columns: [
                    { label: 'Job', type: 'varchar' },
                    { label: 'Cost', type: 'numeric' },
                    { label: 'Due', type: 'date' },
                ],
                rows: [
                    { Job: 'Door', Cost: 40, Due: '2026-03-10' },
                    { Job: 'Paint', Cost: 250 },
                    { Job: 'Roof', Cost: 900, Due: '2026-01-10' },
                ],
            }),
        ).toString('base64');
        tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(App\\Models\\User::where('email', '${WHO}')->firstOrFail())->tool(App\\Mcp\\Tools\\Tables\\CreateTable::class, json_decode(base64_decode('${args}'), true)); echo 'ok';`,
        );
        const ref = tinker(
            `echo App\\Models\\Table\\Table::where('title', '${TITLE}')->value('ref_id');`,
        );
        const table = `App\\Models\\Table\\Table::where('ref_id', '${ref}')->first()`;
        const kept = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(${table}->views()->get(['name', 'is_default', 'settings'])->all());`,
                ),
            );
        const dueHiddenForAll = () =>
            tinker(
                `echo ${table}->columns->firstWhere('name', 'due')->hidden ? 'yes' : 'no';`,
            ) === 'yes';

        /** Everything said about one page, so two people read the same way. */
        const on = (who) => {
            const test = (name) => who.locator(`[data-test="${name}"]`);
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
            const view = (name) =>
                who.locator(`[data-test="saved-view"][data-name="${name}"]`);

            return {
                test,
                jobs,
                view,
                openBox: async () => {
                    await test('saved-views-button').click();
                    await test('saved-views').waitFor();
                },
                closeBox: async () => {
                    await who.keyboard.press('Escape');
                    await test('saved-views').waitFor({ state: 'hidden' });
                },
                onNow: async () =>
                    (await test('saved-views-on').innerText()).trim(),
                headers: async () =>
                    (await test('column-header').allInnerTexts()).join(' '),
            };
        };
        const me = on(page);
        const { test, view } = me;
        const shows = (label, wanted) =>
            soon(label, async () => (await me.jobs()) === wanted, me.jobs);
        const shot = (name, who = page) =>
            who.screenshot({
                path: `${SHOTS}/${name}`,
                animations: 'disabled',
            });
        const saveAs = async (name) => {
            await test('saved-view-name').fill(name);
            await test('saved-view-save').click();
            await view(name).waitFor();
            await until(async () => (await me.onNow()) === name);
        };
        const choose = async (within, label, option) => {
            await within.getByRole('combobox', { name: label }).click();
            const item = page.getByRole('option', {
                name: option,
                exact: true,
            });
            await item.click();
            await item.waitFor({ state: 'hidden' });
        };

        await open(page, `${base}/tables/${ref}`);
        await test('table-row').nth(2).waitFor();
        check(
            'a table with no views says only Views',
            (await me.onNow()) === 'Views',
        );

        // ---- Filters, sort and a hidden column, by hand ----
        await test('table-filter').click();
        await page.getByRole('button', { name: 'Add a filter' }).click();
        const row = test('filter-row').first();
        await choose(row, 'Column', 'Cost');
        await choose(row, 'How it compares', '>');
        await row.locator('[data-test="filter-value"]').fill('100');
        await shows('the filter is on', 'Paint,Roof');
        await page.keyboard.press('Escape');
        await test('filter-box').waitFor({ state: 'hidden' });

        await test('table-sort').click();
        await choose(page.locator('body'), 'Sort by', 'Cost');
        await page.getByRole('button', { name: 'Z → A' }).click();
        await shows('the sort is on', 'Roof,Paint');
        await page.keyboard.press('Escape');

        await test('table-fields').click();
        await page
            .locator('label', { hasText: 'Due' })
            .locator('button')
            .click();
        await until(async () => !(await me.headers()).includes('Due'));
        await page.keyboard.press('Escape');
        await until(() => dueHiddenForAll());
        check(
            'hiding a field with no view on hides it for everyone, as it always did',
            dueHiddenForAll(),
        );
        await test('table-fields').click();
        await page
            .locator('label', { hasText: 'Due' })
            .locator('button')
            .click();
        await until(() => !dueHiddenForAll());
        await page.keyboard.press('Escape');
        await until(async () => (await me.headers()).includes('Due'));

        // ---- Saved: then a view's hidden column stays on this screen ----
        await me.openBox();
        await shot('views-empty.png');
        await saveAs('Big jobs');
        check('saving makes it the view on', (await me.onNow()) === 'Big jobs');
        await me.closeBox();

        await test('table-fields').click();
        await page
            .locator('label', { hasText: 'Due' })
            .locator('button')
            .click();
        await until(async () => !(await me.headers()).includes('Due'));
        await page.keyboard.press('Escape');
        await test('saved-view-changed').waitFor();
        check('a change since it was saved is marked', true);
        check(
            'and hiding a field in a view leaves the table as everyone has it',
            !dueHiddenForAll(),
        );
        await me.openBox();
        await test('saved-view-update').click();
        await test('saved-view-changed').waitFor({ state: 'hidden' });
        const first = kept()[0].settings;
        check(
            'Update keeps it all: filter, sort, hidden',
            first.filters[0].column === 'cost' &&
                first.filters[0].value === '100' &&
                first.sort.direction === 'desc' &&
                first.hidden.join() === 'due' &&
                first.view === 'grid',
            JSON.stringify(first).slice(0, 200),
        );
        check(
            'Update offers itself no more',
            (await test('saved-view-update').count()) === 0,
        );

        // ---- A second, as a gallery: one click back and forth ----
        await test('saved-view-none').click();
        await shows('the whole table comes back', 'Door,Paint,Roof');
        check(
            'with no sort or filter, and every field',
            (await me.headers()).includes('Due') &&
                (await me.onNow()) === 'Views',
        );
        await me.closeBox();
        await test('tab-gallery').click();
        await test('view-gallery').waitFor();
        await me.openBox();
        await saveAs('As cards');
        await view('Big jobs').locator('[data-test="saved-view-use"]').click();
        await shows('one click on a view brings it all back', 'Roof,Paint');
        check(
            'on the grid, with its field hidden',
            !(await me.headers()).includes('Due') &&
                (await test('tab-grid').getAttribute('aria-selected')) ===
                    'true',
        );
        await view('As cards').locator('[data-test="saved-view-use"]').click();
        await test('view-gallery').waitFor();
        check(
            'one click on the other is the gallery, of every row',
            (await test('view-gallery').locator('article').count()) === 3,
        );
        await shot('views-box.png');

        // ---- Named twice: said where it was typed ----
        await test('saved-view-name').fill('big JOBS');
        await test('saved-view-save').click();
        await test('saved-view-problem').waitFor();
        const told = await test('saved-view-problem').innerText();
        check(
            'the same name twice is refused where it was typed',
            told.includes('already has a view'),
            told,
        );
        // The refusal is a 422, which the browser reports; it was asked for
        await until(() => problems.some((one) => one.includes('422')), {
            timeout: 2000,
        });
        const asked = problems.findIndex((one) => one.includes('422'));

        if (asked !== -1) {
            problems.splice(asked, 1);
        }

        await test('saved-view-name').fill('');

        // ---- Renamed, and the default ----
        await view('Big jobs')
            .locator('[data-test="saved-view-rename"]')
            .click();
        await test('saved-view-rename-box').fill('Largest');
        await test('saved-view-rename-box').press('Enter');
        await view('Largest').waitFor();
        check('a view can be renamed', kept()[0].name === 'Largest');

        await view('Largest')
            .locator('[data-test="saved-view-default"]')
            .click();
        await until(() => kept()[0].is_default);
        await me.closeBox();
        await reopen(page);
        await test('table-row').first().waitFor();
        await shows('the table opens on its default', 'Roof,Paint');
        check(
            'and says so, with its filter counted',
            (await me.onNow()) === 'Largest' &&
                (await test('table-filter').innerText()).includes('1'),
        );

        // ---- A viewer ----
        const { context, page: them } = await signIn(
            browser,
            base,
            MEMBER,
            'password',
            `/tables/${ref}`,
        );
        afterwards(() => context.close());
        const they = on(them);
        await they.test('table-row').first().waitFor();
        await soon(
            'a viewer opens on the default too',
            async () =>
                (await they.jobs()) === 'Roof,Paint' &&
                (await they.onNow()) === 'Largest',
            they.jobs,
        );
        check(
            'their table is view only',
            (await they.test('table-status').innerText()).includes('View only'),
        );
        await they.openBox();
        await shot('views-viewer.png', them);
        check(
            'a viewer has nothing to change views with',
            (await they.test('saved-view-name').count()) === 0 &&
                (await they.test('saved-view-rename').count()) === 0 &&
                (await they.test('saved-view-delete').count()) === 0 &&
                (await they.test('saved-view-default').count()) === 0,
        );
        await they
            .view('As cards')
            .locator('[data-test="saved-view-use"]')
            .click();
        await they.test('view-gallery').waitFor();
        check('and can use one', (await they.onNow()) === 'As cards');
        await they.test('saved-view-none').click();
        await they.test('table-row').nth(2).waitFor();
        check(
            'and go back to the whole table',
            (await they.jobs()) === 'Door,Paint,Roof',
        );
        await they.closeBox();
        check(
            'none of which changed the view for anyone',
            kept()[0].settings.filters.length === 1 && kept()[0].is_default,
        );

        // ---- What the owner does reaches them, once each is there ----
        const sees = (who) => async () =>
            (await who.locator('[data-test="presence-member"]').count()) === 1;
        await soon('the owner sees the viewer there', sees(page));
        await soon('and the viewer sees the owner', sees(them));
        await me.openBox();
        await saveAs('New one');
        await me.closeBox();
        await they.openBox();
        await soon(
            'a new view reaches a viewer with the table open',
            async () => (await they.view('New one').count()) === 1,
        );
        await they.closeBox();

        await test('table-colours').click();
        await test('colour-rule-add').click();
        const rule = test('colour-rule').first();
        await choose(rule, 'Column', 'Job');
        await choose(rule, 'When', 'contains');
        await rule.locator('[data-test="colour-value"]').fill('Door');
        await rule.locator('[data-test="colour-value"]').press('Tab');
        await page.keyboard.press('Escape');
        await soon(
            'a colour rule reaches a viewer live, and they see its colour',
            async () =>
                (await them
                    .locator('[data-test="table-row"] [data-tone]')
                    .count()) === 1,
        );
        await shot('views-viewer-colour.png', them);

        // ---- Deleted ----
        await me.openBox();
        await view('New one')
            .locator('[data-test="saved-view-delete"]')
            .click();
        await test('saved-view-delete-yes').click();
        await view('New one').waitFor({ state: 'detached' });
        check(
            'a view can be deleted, after asking',
            kept().length === 2 && (await me.onNow()) === 'Views',
        );

        // ---- Two changes at once: neither reload stops the other ----
        await they.openBox();
        tinker(
            `$t = ${table}; $t->views()->create(['name' => 'Pair', 'settings' => $t->views()->first()->settings]); $t->format_rules = [...$t->format_rules, ['id' => 'p', 'column' => 'job', 'condition' => 'contains', 'value' => 'Paint', 'upTo' => '', 'tone' => 'sky', 'scope' => 'cell']]; $t->save(); App\\Support\\Live\\Live::tell(new App\\Events\\TableChanged($t, 'views')); App\\Support\\Live\\Live::tell(new App\\Events\\TableChanged($t, 'formats')); echo 'ok';`,
        );
        await soon(
            'a view and a colour rule changed together both reach a viewer',
            async () =>
                (await they.view('Pair').count()) === 1 &&
                (await them
                    .locator('[data-test="table-row"] [data-tone]')
                    .count()) === 2,
        );
        await they.closeBox();

        // ---- A view that names a field taken away ----
        tinker(
            `$v = ${table}->views()->where('name', 'Largest')->first(); $s = $v->settings; $s['filters'][] = ['id' => 'x', 'column' => 'gone', 'operator' => 'contains', 'value' => 'x']; $s['hidden'][] = 'gone'; $v->settings = $s; $v->save(); echo 'ok';`,
        );
        await me.closeBox();
        await reopen(page);
        await test('table-row').first().waitFor();
        await shows(
            'a field since taken away from a view does not hide every row',
            'Roof,Paint',
        );

        // ---- Hiding the field a view filters and sorts by ----
        await test('table-fields').click();
        await page
            .locator('label', { hasText: 'Cost' })
            .locator('button')
            .click();
        await until(async () => !(await me.headers()).includes('Cost'));
        await page.keyboard.press('Escape');
        await test('table-filter').click();
        await test('filter-box').waitFor();
        check(
            'a condition on a hidden field still names it',
            (
                await test('filter-row')
                    .first()
                    .getByRole('combobox', { name: 'Column' })
                    .innerText()
            ).includes('Cost'),
        );
        await shows('and still counts', 'Roof,Paint');
        await page.keyboard.press('Escape');
        await test('filter-box').waitFor({ state: 'hidden' });
        await test('table-sort').click();
        check(
            'as does the sort',
            (await test('table-sort-column').innerText()).includes('Cost'),
        );
        await page.keyboard.press('Escape');

        // ---- On a phone ----
        await page.setViewportSize(PHONE);
        await me.openBox();
        const placed = await test('saved-views').boundingBox();
        check(
            'on a phone the box stays on the screen',
            placed.x >= 0 && placed.x + placed.width <= PHONE.width,
            `x ${Math.round(placed.x)}, width ${Math.round(placed.width)}`,
        );
        await shot('views-phone.png');
        await me.closeBox();
        await shot('views-grid-phone.png');
    },
    { canvas: false },
);
