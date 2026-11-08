// A right-click opens the app's own menu, not the browser's, on what each
// app lists: a browser check's row, a design's part, a table's column, a
// board's layer, a song's track, a trip's stop and a workflow's step -- the
// same actions as each one's "…" or buttons, and one of them done from it.
// Makes what it changes for E2E_EMAIL (a check suite, a design, a board, a
// trip, a workflow) and takes it away again; a table and a song of theirs
// are only looked at, or changed and put back.
import { open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const as = `App\\Mcp\\Servers\\UserServer::actingAs(${user})`;

/** The app's menu where something was right-clicked, and what it holds. */
const helpers = (page) => {
    const menu = page.locator('[data-test="right-click-menu"]');

    return {
        menu,
        items: () =>
            menu
                .getByRole('menuitem')
                .evaluateAll((all) => all.map((one) => one.innerText.trim())),
        listen: () =>
            page.evaluate(() => {
                window.__rightClicks = [];
                window.addEventListener('contextmenu', (event) =>
                    window.__rightClicks.push(event.defaultPrevented),
                );
            }),
        claimed: () =>
            page.evaluate(() => window.__rightClicks.at(-1) === true),
        pick: (name) =>
            menu.getByRole('menuitem', { name, exact: true }).click(),
    };
};

/** It opened with these items, and the browser's own was kept from showing. */
const opens = async ({ soon, check }, h, label, want) => {
    await soon(
        label,
        async () => {
            const said = await h.items();

            return want.every((one) => said.includes(one));
        },
        async () => JSON.stringify(await h.items()),
    );
    check(`${label}: the browser’s own kept from showing`, await h.claimed());
};

// ------------------------------------------------------- a browser check
await runBoard(
    '/checks',
    async (ctx) => {
        const { page, soon, afterwards } = ctx;
        const title = `Right click checks ${RUN}`;
        const ref = tinker(
            `$u = ${user}; $s = (new App\\Models\\Browser\\BrowserSuite(['title' => '${title}', 'checks' => []]))->ownedBy($u, $u); $s->take(['checks' => [['title' => 'Walk', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]]]])->save(); echo $s->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Browser\\BrowserSuite::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const h = helpers(page);
        await open(page, `${new URL(page.url()).origin}/checks`);
        await page
            .locator('[data-test="suite-row"]', { hasText: title })
            .click();
        const checks = page.locator('[data-test="check"]');
        await checks.first().waitFor();
        await h.listen();
        await checks
            .first()
            .click({ button: 'right', position: { x: 200, y: 15 } });
        await opens(ctx, h, 'a check’s row: its "…" menu', [
            'Demo video of this one',
            'Duplicate',
            'Remove',
        ]);
        await h.pick('Duplicate');
        await soon(
            'Duplicate from it makes a copy',
            async () => (await checks.count()) === 2,
        );
    },
    { canvas: false },
);

// ------------------------------------------------------- a design's part
await runBoard(
    '/designs',
    async (ctx) => {
        const { page, soon, afterwards } = ctx;
        const title = `Right click design ${RUN}`;
        const ref = tinker(
            `${as}->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${title}', 'source' => "a: box 10, 10, 10\\nb: box 5, 5, 5"]); echo ${user}->designs()->where('title', '${title}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
            ),
        );
        const source = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
                ),
            );
        const h = helpers(page);
        await open(page, `${new URL(page.url()).origin}/designs/${ref}`);
        const row = page.locator('li', {
            has: page.locator('[data-test="part-menu-b"]'),
        });
        await row.waitFor();
        await h.listen();
        await row.click({ button: 'right', position: { x: 60, y: 10 } });
        await opens(ctx, h, 'a design’s part: its "…" menu', [
            'Move up',
            'A copy beside it',
            'Take it away',
        ]);
        await h.pick('Move up');
        await soon(
            'Move up from it moves the part up',
            async () => source().trim().startsWith('b:'),
            source,
            { timeout: 15000 },
        );
    },
    { canvas: false },
);

// ------------------------------------------------------- a table's column
await runBoard(
    '/tables',
    async (ctx) => {
        const { page, soon } = ctx;
        const ref = tinker(
            `echo ${user}->tables()->latest('updated_at')->value('ref_id');`,
        );
        const h = helpers(page);
        await open(page, `${new URL(page.url()).origin}/tables/${ref}`);
        const header = page
            .locator('[data-test="column-menu"]')
            .first()
            .locator('xpath=..');
        await header.waitFor();
        await h.listen();
        await header.click({ button: 'right', position: { x: 30, y: 10 } });
        await opens(ctx, h, 'a table’s column header: its menu', [
            'Edit field',
            'Sort ascending',
        ]);
        await h.pick('Edit field');
        await soon('Edit field from it opens the field', () =>
            page.getByRole('dialog').isVisible(),
        );
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);

// ------------------------------------------------------- a board's layer
await runBoard(
    '/boards',
    async (ctx) => {
        const { page, soon, afterwards } = ctx;
        const title = `Right click board ${RUN}`;
        const ref = tinker(
            `${as}->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => '${title}', 'slides' => [['id' => 'one', 'layout' => 'title', 'title' => 'One']]]); echo ${user}->boards()->where('title', '${title}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const h = helpers(page);
        await open(page, `${new URL(page.url()).origin}/boards/${ref}`);
        // (a frame's heading, and the title on it: both layers)
        const layer = page
            .locator('[data-test^="layer-"]:not([data-test^="layer-group-"])')
            .first();
        await layer.waitFor();
        const id = (await layer.getAttribute('data-test')).slice(6);
        await h.listen();
        await layer.click({ button: 'right' });
        await opens(ctx, h, 'a board’s layer: select, lock, hide', [
            'Select',
            'Lock',
            'Hide',
        ]);
        await page
            .locator('[data-test^="layer-group-"]')
            .first()
            .click({ button: 'right' });
        await opens(ctx, h, 'a frame’s heading: the same', [
            'Select',
            'Lock',
            'Hide',
        ]);
        await page.keyboard.press('Escape');
        await layer.click({ button: 'right' });
        await h.pick('Lock');
        await soon(
            'Lock from it locks the layer',
            async () =>
                (await page
                    .locator(`[data-test="lock-${id}"]`)
                    .getAttribute('aria-label')) === 'Unlock',
        );
    },
    { canvas: false },
);

// ------------------------------------------------------- a song's track
await runBoard(
    '/songs',
    async (ctx) => {
        const { page, soon } = ctx;
        const ref = tinker(
            `echo ${user}->songs()->get()->first(fn ($s) => count($s->content['tracks'] ?? []) > 0)?->ref_id;`,
        );
        const h = helpers(page);
        await open(page, `${new URL(page.url()).origin}/songs/${ref}`);
        const track = page.locator('[data-test="music-track"]').first();
        await track.waitFor();
        await h.listen();
        await track.click({ button: 'right', position: { x: 20, y: 10 } });
        await opens(ctx, h, 'a song’s track: mute, solo, delete', [
            'Play it alone (solo)',
            'Delete the track',
        ]);
        const was = (await h.items())[0];
        await h.pick(was);
        await track.click({ button: 'right', position: { x: 20, y: 10 } });
        await soon(
            'Mute from it mutes the track (and Unmute puts it back)',
            async () =>
                (await h.items())[0] === (was === 'Mute' ? 'Unmute' : 'Mute'),
            async () => JSON.stringify(await h.items()),
        );
        await h.pick(was === 'Mute' ? 'Unmute' : 'Mute');
    },
    { canvas: false },
);

// ------------------------------------------------------- a trip's stop
await runBoard(
    '/trips',
    async (ctx) => {
        const { page, soon, afterwards } = ctx;
        const title = `Right click trip ${RUN}`;
        const ref = tinker(
            `${as}->tool(App\\Mcp\\Tools\\Trips\\CreateTrip::class, ['title' => '${title}', 'start_date' => '2026-12-01', 'days' => [['stops' => [['name' => 'The Bund', 'lat' => 31.2397, 'lng' => 121.4906, 'minutes' => 60], ['name' => 'Yu Garden', 'lat' => 31.2272, 'lng' => 121.4921, 'minutes' => 60]]]]]); echo ${user}->trips()->where('title', '${title}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Map\\Trip::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const h = helpers(page);
        await open(page, `${new URL(page.url()).origin}/trips/${ref}`);
        const stops = page.locator('[data-test="stop"]');
        await stops.first().waitFor();
        await h.listen();
        await stops.first().click({ button: 'right' });
        await opens(ctx, h, 'a trip’s stop: show on the map, take it off', [
            'Show on the map',
            'Take it off the day',
        ]);
        await h.pick('Take it off the day');
        await soon(
            'taken off the day from it, one stop is left',
            async () => (await stops.count()) === 1,
        );
    },
    { canvas: false },
);

// ------------------------------------------------------- a workflow's step
await runBoard(
    '/workflows',
    async (ctx) => {
        const { page, soon, afterwards } = ctx;
        const title = `Right click flow ${RUN}`;
        const definition = JSON.stringify({
            nodes: [
                {
                    id: 'a1',
                    key: 'start',
                    type: 'trigger.manual',
                    position: { x: 0, y: 0 },
                    config: {},
                },
                {
                    id: 'b2',
                    key: 'work',
                    type: 'output.log',
                    position: { x: 300, y: 0 },
                    config: { message: 'Hi' },
                },
            ],
            edges: [
                {
                    id: 'a1.out.b2',
                    source: 'a1',
                    sourceHandle: 'out',
                    target: 'b2',
                },
            ],
        });
        const ref = tinker(
            `$w = App\\Models\\Workflow\\Workflow::factory()->for(${user})->create(['title' => '${title}', 'definition' => App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${Buffer.from(definition).toString('base64')}'), true))]); echo $w->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `${user}->workflows()->where('title', '${title}')->delete(); echo 'ok';`,
            ),
        );
        const h = helpers(page);
        await open(page, `${new URL(page.url()).origin}/workflows/${ref}`);
        const step = page.locator('[data-step="work"]');
        await step.waitFor();
        await h.listen();
        await step.click({ button: 'right' });
        await opens(ctx, h, 'a workflow’s step: its settings, a copy, remove', [
            'Its settings',
            'Duplicate',
            'Remove',
        ]);
        await h.pick('Duplicate');
        await soon(
            'Duplicate from it adds a copy of the step',
            async () => (await page.locator('[data-step]').count()) === 3,
        );
        // (left before it is taken away, so nothing it still asks for is lost)
        await open(page, `${new URL(page.url()).origin}/workflows`);
    },
    { canvas: false },
);
