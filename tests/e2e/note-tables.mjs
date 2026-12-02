// A table shown in a note (#82): a ```table fence draws one of the space's
// Tables as a table, a chart, a board, a calendar or a map, from its rows as
// they are now; the block's own dropdown changes the view and writes it back
// into the fence; a table of someone else's is never shown. In the Tables
// app the same views are tabs beside the grid, and the one chosen is kept for
// the person. Then on a phone, where a wide written table scrolls sideways.
import {
    SHOTS,
    makeNote,
    open,
    reopen,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const PLOTS = `Plots ${RUN}`;
// A written (Markdown) table too wide for a phone: an emoji column, then text
const WIDE = [
    '|  | Option | Plan | Price | Works without a VPN? | Notes |',
    '| --- | --- | --- | --- | --- | --- |',
    '| 📶 | Thai carrier pack | Fifteen days of data | 859 baht list price | Yes, it is roaming | Covers four places |',
    '| 📱 | Travel eSIM | Unlimited for ten days | 1,225 baht | Yes, routed abroad | Data only, no number |',
].join('\n');
const SECRET = `Secret ${RUN}`;

/** The test account's table, and one of another account's; their ref_ids. */
const makeTables = (afterwards) => {
    const plots = (name, status, day, lat, lng, height) =>
        `['Plot' => '${name}', 'Status' => '${status}', 'Planted on' => '2026-10-${day}', 'Place' => ['lat' => ${lat}, 'lng' => ${lng}, 'label' => '${name} plot'], 'Height' => ${height}]`;
    const [mine, theirs] = JSON.parse(
        tinker(
            `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail();
            $m = App\\Models\\User::where('email', '${MEMBER}')->firstOrFail();
            App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Tables\\CreateTable::class, [
                'title' => '${PLOTS}',
                'columns' => [
                    ['label' => 'Plot'],
                    ['label' => 'Status', 'type' => 'select', 'choices' => ['Planted', 'Growing', 'Harvested']],
                    ['label' => 'Planted on', 'type' => 'date'],
                    ['label' => 'Place', 'type' => 'location'],
                    ['label' => 'Height', 'type' => 'numeric'],
                ],
                'rows' => [${[
                    plots('Tomatoes', 'Growing', '02', 13.7563, 100.5018, 62),
                    plots('Basil', 'Harvested', '05', 13.765, 100.538, 41),
                    plots('Lettuce', 'Planted', '12', 13.73, 100.523, 12),
                    plots('Lemongrass', 'Harvested', '12', 13.78, 100.545, 88),
                ].join(', ')}],
            ]);
            App\\Mcp\\Servers\\UserServer::actingAs($m)->tool(App\\Mcp\\Tools\\Tables\\CreateTable::class, [
                'title' => '${SECRET}', 'columns' => [['label' => 'Word']], 'rows' => [['Word' => 'hidden-${RUN}']],
            ]);
            echo json_encode([$u->tables()->where('title', '${PLOTS}')->value('ref_id'), $m->tables()->where('title', '${SECRET}')->value('ref_id')]);`.replace(
                /\n\s*/g,
                ' ',
            ),
        ),
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Table\\Table::whereIn('ref_id', ['${mine}', '${theirs}'])->get()->each->delete(); echo 'ok';`,
        ),
    );

    return { mine, theirs };
};

const fence = (lines) => `\`\`\`table\n${lines}\n\`\`\``;

const markdownOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->value('content')));`,
        ),
    );

let tables;

const failedDesk = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        tables = makeTables(afterwards);

        const ref = await makeNote(
            ctx,
            `Garden ${RUN}`,
            [
                'The plots, shown from their table.',
                fence(
                    `table: ${PLOTS}\nview: table\ncolumns: Plot, Status, Height\nsort: -Height`,
                ),
                fence(`table: ${PLOTS}\nview: chart\nx: Plot\ny: Height`),
                fence(`table: ${PLOTS}\nview: board\ngroup: Status`),
                fence(`table: ${PLOTS}\nview: calendar\ndate: Planted on`),
                fence(`table: ${PLOTS}\nview: map\nplace: Place`),
                // Another account's, by its own ref_id and by its title
                fence(`table: ${tables.theirs}`),
                fence(`table: ${SECRET}`),
            ].join('\n\n'),
        );
        await open(page, `${base}/notes/${ref}`);
        const blocks = page.locator('[data-test="table-block"]');
        const block = (at, inside) =>
            blocks.nth(at).locator(`[data-test="${inside}"]`);

        // ------------------------------------------------ Every view, drawn
        await block(0, 'view-table').waitFor();
        await soon(
            'the table shows the columns asked for, largest first',
            async () =>
                (
                    await block(0, 'view-table')
                        .locator('tbody tr')
                        .first()
                        .innerText()
                ).startsWith('Lemongrass') &&
                (
                    await block(0, 'view-table').locator('th').allInnerTexts()
                ).join('|') === 'Plot|Status|Height',
            () => block(0, 'view-table').innerText(),
        );
        await soon(
            'the chart has a bar for each plot, with its height',
            async () => {
                const text = await block(1, 'view-chart').innerText();

                return [
                    'Tomatoes',
                    'Basil',
                    'Lettuce',
                    'Lemongrass',
                    '88',
                    '12',
                ].every((each) => text.includes(each));
            },
            () => block(1, 'view-chart').innerText(),
        );
        await soon(
            'the board puts each plot under its status',
            async () =>
                /Harvested\s*2/.test(await block(2, 'view-board').innerText()),
            () => block(2, 'view-board').innerText(),
        );
        await soon(
            'the calendar puts two plots on the 12th',
            async () => {
                const text = await block(3, 'view-calendar').innerText();

                return text.includes('Lettuce') && text.includes('Lemongrass');
            },
            () => block(3, 'view-calendar').innerText(),
        );
        await soon(
            'the map is drawn, with every plot placed',
            async () =>
                ((await block(4, 'table-map').locator('canvas').boundingBox())
                    ?.height ?? 0) > 200 &&
                (await block(4, 'map-count').innerText()).startsWith('4 of 4'),
            () => block(4, 'map-count').innerText(),
        );

        // ------------------------------------------- Someone else's table
        await soon(
            "another account's table is not shown, by its ref_id or its title",
            async () =>
                (await block(5, 'table-block-problem').innerText()).startsWith(
                    'There is no table',
                ) &&
                (await block(6, 'table-block-problem').innerText()).startsWith(
                    'There is no table',
                ),
            () => block(5, 'table-block-problem').innerText(),
        );
        check(
            'nothing of it reaches the page',
            !(await page.content()).includes(`hidden-${RUN}`),
        );
        await page.screenshot({
            path: `${SHOTS}/note-tables.png`,
            fullPage: true,
        });

        // ------------------------------------- Changed from its dropdown
        await blocks.nth(0).locator('[data-test="table-block-view"]').click();
        await page
            .getByRole('option', { name: 'Gallery', exact: true })
            .click();
        await block(0, 'view-gallery').waitFor();
        check(
            'the gallery has a card for each plot',
            (await block(0, 'view-gallery').innerText()).includes('Lettuce'),
        );
        await soon(
            'the view chosen is written into the fence the note keeps',
            async () =>
                markdownOf(ref).includes(`table: ${PLOTS}\nview: gallery\n`),
            () => markdownOf(ref),
        );

        // ------------------------------------------ Tabs in the Tables app
        await open(page, `${base}/tables/${tables.mine}`);
        await page.locator('[data-test="tab-chart"]').click();
        await page
            .locator('[data-test="table-look"] [data-test="view-chart"]')
            .waitFor();
        await page.locator('[data-test="tab-board"]').click();
        await soon(
            'the board tab groups by the first choice column by itself',
            async () =>
                /Harvested\s*2/.test(
                    await page
                        .locator(
                            '[data-test="table-look"] [data-test="view-board"]',
                        )
                        .innerText(),
                ),
        );
        await until(
            () =>
                tinker(
                    `echo App\\Support\\Table\\TableLooks::of(App\\Models\\User::where('email', '${OWNER}')->first(), App\\Models\\Table\\Table::where('ref_id', '${tables.mine}')->first())['view'];`,
                ) === 'board',
        );
        await reopen(page);
        await page
            .locator('[data-test="table-look"] [data-test="view-board"]')
            .waitFor();
        check(
            'the tab chosen is the one it opens on next time',
            (await page
                .locator('[data-test="tab-board"]')
                .getAttribute('aria-selected')) === 'true',
        );
        await page.screenshot({ path: `${SHOTS}/note-tables-app.png` });
    },
    { width: 1280, height: 900, canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        // The first run's were taken away when it ended
        tables = makeTables(afterwards);
        const ref = await makeNote(
            ctx,
            `Garden phone ${RUN}`,
            [
                fence(`table: ${PLOTS}\nview: table\nsort: Plot`),
                fence(`table: ${PLOTS}\nview: calendar\ndate: Planted on`),
                fence(`table: ${PLOTS}\nview: map\nplace: Place`),
                WIDE,
            ].join('\n\n'),
        );
        await open(page, `${base}/notes/${ref}`);
        const blocks = page.locator('[data-test="table-block"]');
        await blocks.nth(0).locator('[data-test="view-table"]').waitFor();
        await soon(
            'on a phone the calendar is a list of the days with plots',
            async () =>
                (
                    await blocks
                        .nth(1)
                        .locator('[data-test="view-calendar"]')
                        .innerText()
                ).includes('Lemongrass'),
        );
        await blocks.nth(2).locator('[data-test="table-map"] canvas').waitFor();
        // A wide Markdown table keeps readable columns and scrolls in its block
        const grid = await page
            .locator('.tiptap .tableWrapper')
            .first()
            .evaluate((wrap) => {
                const cells = [...wrap.querySelectorAll('tr:first-child > *')];

                return {
                    scrolls: wrap.scrollWidth > wrap.clientWidth + 40,
                    narrowest: Math.min(
                        ...cells.slice(1).map((cell) => cell.offsetWidth),
                    ),
                    first: cells[0].offsetWidth,
                };
            });
        check(
            'a wide written table scrolls sideways, its columns kept readable',
            grid.scrolls && grid.narrowest >= 120 && grid.first < 120,
            JSON.stringify(grid),
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check(
            'nothing runs off the side; a wide table scrolls in its block',
            wide <= 390,
            `${wide}`,
        );

        await open(page, `${base}/tables/${tables.mine}`);
        await page.locator('[data-test="tab-calendar"]').click();
        await soon('the Tables app shows its views on a phone too', async () =>
            (
                await page
                    .locator(
                        '[data-test="table-look"] [data-test="view-calendar"]',
                    )
                    .innerText()
            ).includes('Basil'),
        );
        check(
            'its tabs fit beside the search',
            (await page.evaluate(() => document.documentElement.scrollWidth)) <=
                390,
        );
        await page.screenshot({ path: `${SHOTS}/note-tables-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
