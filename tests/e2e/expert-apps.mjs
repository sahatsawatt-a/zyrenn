// Controls for people who know their field, app by app: a table's > and < on
// dates, a board's arrows, typed angle and lining up, a workflow's own tries and
// going back to a published version, and an exercise timed by the server with
// its results as a spreadsheet.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import {
    SHOTS,
    makeExercise,
    open,
    runBoard,
    steady,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
const PHONE = { width: 390, height: 844 };
const COMPUTER = { width: 1400, height: 900 };

await runBoard(
    '/tables',
    async (b) => {
        const { page, check, soon, afterwards, screenOf } = b;
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);

        // ---- Tables: > and < read dates, and an empty cell is neither ----
        const tableArgs = Buffer.from(
            JSON.stringify({
                title: `Dated ${RUN}`,
                columns: [
                    { label: 'Name', type: 'varchar' },
                    { label: 'Due', type: 'date' },
                ],
                rows: [
                    { Name: 'Early', Due: '2020-01-10' },
                    { Name: 'Late', Due: '2099-09-10' },
                    { Name: 'Undated' },
                ],
            }),
        ).toString('base64');
        const table = /"ref_id":"([a-z0-9]+)"/.exec(
            tinker(
                `Illuminate\\Support\\Facades\\Auth::setUser(${user}); $a = app(App\\Mcp\\Tools\\Tables\\CreateTable::class)->handle(new Laravel\\Mcp\\Request(json_decode(base64_decode('${tableArgs}'), true))); echo $a instanceof Laravel\\Mcp\\ResponseFactory ? $a->responses()->map(fn ($x) => (string) $x->content())->implode('') : (string) $a->content();`,
            ),
        )?.[1];
        afterwards(() =>
            tinker(
                `App\\Models\\Table\\Table::where('ref_id', '${table}')->first()?->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${base}/tables/${table}`);
        await test('table-row').first().waitFor();
        await test('table-filter').click();
        await page.getByRole('button', { name: 'Add a filter' }).click();

        const pick = async (label, option) => {
            await page.getByRole('combobox', { name: label }).last().click();
            await page
                .getByRole('option', { name: option, exact: true })
                .click();
        };

        await pick('Column', 'Due');
        await pick('How it compares', '>');
        await test('table-filter-date').click();
        // Any day this month: one row is long past, one far off
        await page
            .locator('[data-datetime-pop] [role="grid"] button', {
                hasText: /^15$/,
            })
            .click();
        await soon(
            'a date filter with > keeps the later date only',
            async () => (await test('table-row').count()) === 1,
        );
        const firstName = () =>
            test('table-row')
                .first()
                .locator('[data-column="name"] input')
                .first();
        check(
            'and that row is the late one, not the undated one',
            (await firstName().inputValue()) === 'Late',
        );
        await pick('How it compares', '<');
        await soon(
            'with < the earlier date only, the empty cell left out',
            async () =>
                (await test('table-row').count()) === 1 &&
                (await firstName().inputValue()) === 'Early',
        );
        await page.getByText('Clear all').click();
        await page.keyboard.press('Escape');
        await soon(
            'the filter taken off, all three show',
            async () => (await test('table-row').count()) === 3,
        );

        // A file brought in: matched by name, a new field for the rest, Undo takes it back
        await test('table-import').click();
        await test('table-import-file').setInputFiles({
            name: 'orders.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from(
                '\uFEFFName,Due,Shop\n"Tea, green",5/11/2026,กาแฟ\nCake,soon,Bakery\n',
            ),
        });
        await test('table-import-column').first().waitFor();
        check(
            'it says what can’t be read before anything is added',
            (await test('table-import-unread').innerText()).startsWith(
                '1 in Due',
            ),
        );
        await page.screenshot({ path: `${SHOTS}/expert-table-import.png` });
        await test('table-import-go').click();
        await soon(
            'the rows come in at the end',
            async () => (await test('table-row').count()) === 5,
        );
        const rowsNow = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Support\\Table\\TableStorage::rows(App\\Models\\Table\\Table::where('ref_id', '${table}')->first()));`,
                ),
            );
        const brought = rowsNow().find((row) => row.name === 'Tea, green');
        check(
            'matched by name, the date read day first, a new field for the rest',
            brought?.due === '2026-11-05' && brought?.shop === 'กาแฟ',
            JSON.stringify(brought),
        );
        check(
            'what couldn’t be read stays empty',
            rowsNow().find((row) => row.name === 'Cake')?.due === null,
        );
        await page.keyboard.press('Control+z');
        await soon(
            'one undo takes them all back',
            async () =>
                (await test('table-row').count()) === 3 &&
                rowsNow().length === 3,
        );

        // A file with no names at the top: its first row is a row too, its
        // columns matched to the table's fields in order
        await test('table-import').click();
        await test('table-import-file').setInputFiles({
            name: 'bare.csv',
            mimeType: 'text/csv',
            buffer: Buffer.from('Pie,6/11/2026\nJam,7/11/2026\n'),
        });
        await test('table-import-column').first().waitFor();
        const found = () => page.getByText(/\d+ rows? found/).innerText();
        const tookNames = await found();
        await test('table-import-names').click();
        await soon(
            'told the first row holds no names, both rows count',
            async () => (await found()).startsWith('2 rows'),
            found,
        );
        check(
            'where before only one did',
            tookNames.startsWith('1 row'),
            tookNames,
        );
        await test('table-import-go').click();
        await soon(
            'both come in, matched to the fields in order',
            async () => {
                const rows = rowsNow();
                const pie = rows.find((row) => row.name === 'Pie');

                return rows.length === 5 && pie?.due === '2026-11-06';
            },
            async () => JSON.stringify(rowsNow().slice(-2)),
        );
        await page.keyboard.press('Control+z');
        await soon(
            'and undo takes them back',
            async () => rowsNow().length === 3,
        );

        // ---- Tables: the first column frozen stays put as the rest scroll ----
        await page.setViewportSize({ width: 700, height: 900 });
        await test('column-header').first().hover();
        await test('column-menu').first().click();
        await test('column-freeze').click();
        await test('column-header')
            .first()
            .locator('[data-frozen]')
            .or(page.locator('[data-test="column-header"][data-frozen]'))
            .first()
            .waitFor();
        const headersAt = () =>
            page
                .locator('[data-test="column-header"]')
                .evaluateAll((all) =>
                    all
                        .slice(0, 2)
                        .map((one) =>
                            Math.round(one.getBoundingClientRect().left),
                        ),
                );
        const [frozenBefore, nextBefore] = await headersAt();
        const scrolled = await page
            .locator('[data-test="table-grid"]')
            .evaluate((grid) => {
                grid.scrollLeft = 150;

                return grid.scrollLeft;
            });
        await soon(
            'a frozen column stays put as the rest scroll by',
            async () => {
                const [frozenNow, nextNow] = await headersAt();

                return (
                    scrolled > 0 &&
                    frozenNow === frozenBefore &&
                    nextNow === nextBefore - scrolled
                );
            },
            async () =>
                JSON.stringify({
                    before: [frozenBefore, nextBefore],
                    now: await headersAt(),
                }),
        );
        await page.locator('[data-test="table-grid"]').evaluate((grid) => {
            grid.scrollLeft = 0;
        });
        // On a phone it stays frozen only if it fits in 60% of the width, as
        // worked out from the real widths there
        await page.setViewportSize({ width: 390, height: 844 });
        await soon(
            'on a phone a frozen column stays only while it leaves room for the rest',
            async () => {
                const { across, first, frozen } = await test(
                    'table-grid',
                ).evaluate((grid) => ({
                    across: grid.getBoundingClientRect().width,
                    first: grid
                        .querySelector('[data-test="column-header"]')
                        .getBoundingClientRect().width,
                    frozen: Number(grid.dataset.frozen),
                }));

                return frozen === (56 + first <= across * 0.6 ? 1 : 0);
            },
            async () =>
                JSON.stringify(
                    await test('table-grid').evaluate((grid) => ({
                        across: Math.round(grid.getBoundingClientRect().width),
                        frozen: grid.dataset.frozen,
                    })),
                ),
        );
        await page.setViewportSize({ width: 700, height: 900 });
        await soon(
            'and frozen again with room',
            async () =>
                (await test('table-grid').getAttribute('data-frozen')) === '1',
            async () => test('table-grid').getAttribute('data-frozen'),
        );
        await test('column-header').first().hover();
        await test('column-menu').first().click();
        await test('column-unfreeze').click();
        await page.setViewportSize(COMPUTER);

        // ---- Boards: the arrows, a typed angle, lining up ----
        const title = `Lining up ${RUN}`;
        const board = tinker(
            `$u = ${user}; App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => '${title}', 'items' => [
            ['id' => 'a', 'kind' => 'rect', 'x' => 100, 'y' => 100, 'width' => 120, 'height' => 80],
            ['id' => 'b', 'kind' => 'rect', 'x' => 360, 'y' => 240, 'width' => 120, 'height' => 80],
            ['id' => 'c', 'kind' => 'rect', 'x' => 700, 'y' => 400, 'width' => 120, 'height' => 80],
            ['id' => 'frame', 'kind' => 'frame', 'x' => 100, 'y' => 700, 'width' => 400, 'height' => 300],
            ['id' => 'on', 'kind' => 'rect', 'x' => 200, 'y' => 800, 'width' => 80, 'height' => 60],
        ]]); echo $u->boards()->where('title', '${title}')->sole()->ref_id;`.replace(
                /\n\s*/g,
                ' ',
            ),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${board}')->first()?->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${base}/boards/${board}`);
        await b.ready();
        const kept = () =>
            page.evaluate(async (ref) => {
                const answer = await (
                    await fetch(`/boards/${ref}/content`, {
                        headers: { Accept: 'application/json' },
                    })
                ).json();

                return Object.fromEntries(
                    answer.items.map((item) => [item.id, item]),
                );
            }, board);
        const items = await kept();
        const clickOn = async (id, modifiers = []) => {
            const item = items[id];
            const at = await screenOf(
                item.x + item.width / 2,
                item.y + item.height / 2,
            );

            await page.mouse.click(at.x, at.y, {
                modifiers: modifiers.length ? modifiers : undefined,
            });
        };
        const shiftClick = async (id) => {
            await page.keyboard.down('Shift');
            await clickOn(id);
            await page.keyboard.up('Shift');
        };

        await steady(() => b.camera());
        await clickOn('a');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Shift+ArrowDown');
        await soon(
            'the arrows move what is selected, Shift by ten',
            async () => {
                const { x, y } = (await kept()).a;

                return x === 102 && y === 110;
            },
            '',
            { timeout: 15000 },
        );
        await page.keyboard.press('Control+z');
        await soon(
            'a run of arrow presses is one thing to undo',
            async () => {
                const { x, y } = (await kept()).a;

                return x === 100 && y === 100;
            },
            '',
            { timeout: 15000 },
        );

        // A frame takes along what is on it
        await clickOn('frame');
        await page.keyboard.press('ArrowLeft');
        await soon(
            'a frame moved by the arrows carries what is on it',
            async () => {
                const now = await kept();

                return now.frame.x === 99 && now.on.x === 199;
            },
            '',
            { timeout: 15000 },
        );

        // A typed angle turns it about its middle
        await clickOn('b');
        await test('geometry').click();
        const angle = test('prop-rotation');
        await angle.waitFor();
        await angle.fill('90');
        await angle.press('Enter');
        await soon(
            'an angle can be typed',
            async () => (await kept()).b.rotation === 90,
            '',
            { timeout: 15000 },
        );
        const turned = (await kept()).b;
        // Turned 90° about its top left corner, the box runs left of x and down from y
        const middle = {
            x: turned.x - turned.height / 2,
            y: turned.y + turned.width / 2,
        };
        check(
            'and it stays where it was, turning about its middle',
            Math.abs(middle.x - 420) < 1 && Math.abs(middle.y - 280) < 1,
            JSON.stringify(middle),
        );
        await angle.fill('0');
        await angle.press('Enter');
        await soon(
            'turned back, it is where it began',
            async () => {
                const { rotation, x, y } = (await kept()).b;

                return (
                    rotation === 0 &&
                    Math.abs(x - 360) < 1 &&
                    Math.abs(y - 240) < 1
                );
            },
            '',
            { timeout: 15000 },
        );

        await page.mouse.click(5, 5);
        await clickOn('a');
        check(
            'one thing has nothing to line up',
            (await test('align-actions').count()) === 0,
        );
        await shiftClick('b');
        await test('align-actions').waitFor();
        check(
            'two can be lined up but not spaced',
            (await test('line-up-left').count()) === 1 &&
                (await test('space-across').count()) === 0,
        );
        await shiftClick('c');
        await test('space-across').waitFor();
        await test('align-actions').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/expert-board-align.png` });
        await test('line-up-top').click();
        await soon(
            'lining up brings their tops to the highest',
            async () => {
                const { a, b: second, c } = await kept();

                return a.y === 100 && second.y === 100 && c.y === 100;
            },
            '',
            { timeout: 15000 },
        );
        await test('space-across').click();
        await soon(
            'spacing makes the gaps the same, the ends staying',
            async () => {
                const { a, b: second, c } = await kept();

                return (
                    a.x === 100 &&
                    c.x === 700 &&
                    second.x - (a.x + a.width) ===
                        c.x - (second.x + second.width)
                );
            },
            '',
            { timeout: 15000 },
        );

        // Kept to a 20-unit grid, a rectangle dragged an odd way lands on it
        await page.keyboard.press('Escape');
        await test('snap-20').click();
        const moving = (await kept()).c;
        const from = await screenOf(
            moving.x + moving.width / 2,
            moving.y + moving.height / 2,
        );
        const to = await screenOf(
            moving.x + moving.width / 2 + 37,
            moving.y + moving.height / 2 + 23,
        );
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, {
            steps: 4,
        });
        await page.mouse.move(to.x, to.y, { steps: 4 });
        await page.mouse.up();
        await soon(
            'kept to a grid, a drag lands on it',
            async () => {
                const { x, y } = (await kept()).c;

                return x !== moving.x && x % 20 === 0 && y % 20 === 0;
            },
            async () => JSON.stringify((await kept()).c),
            { timeout: 15000 },
        );
        // The arrows keep to it too: a line on, Shift five lines on
        await clickOn('c').catch(() => {});
        const landed = (await kept()).c;
        const onC = await screenOf(
            landed.x + landed.width / 2,
            landed.y + landed.height / 2,
        );
        await page.mouse.click(onC.x, onC.y);
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Shift+ArrowDown');
        await soon(
            'and the arrows move it a line of the grid, Shift five',
            async () => {
                const { x, y } = (await kept()).c;

                return x === landed.x + 20 && y === landed.y + 100;
            },
            async () =>
                JSON.stringify({
                    was: [landed.x, landed.y],
                    now: [(await kept()).c.x, (await kept()).c.y],
                }),
            { timeout: 15000 },
        );
        // Resized by its corner an odd way, its edges land on the grid
        const sized = (await kept()).c;
        const corner = await screenOf(
            sized.x + sized.width,
            sized.y + sized.height,
        );
        const pulled = await screenOf(
            sized.x + sized.width + 37,
            sized.y + sized.height + 23,
        );
        await page.mouse.move(corner.x, corner.y);
        await page.mouse.down();
        await page.mouse.move(
            (corner.x + pulled.x) / 2,
            (corner.y + pulled.y) / 2,
            {
                steps: 4,
            },
        );
        await page.mouse.move(pulled.x, pulled.y, { steps: 4 });
        await page.mouse.up();
        await soon(
            'and a box resized lands with its edges on it',
            async () => {
                const { x, y, width, height } = (await kept()).c;

                return (
                    x === sized.x &&
                    y === sized.y &&
                    width !== sized.width &&
                    width % 20 === 0 &&
                    height % 20 === 0
                );
            },
            async () => {
                const { x, y, width, height } = (await kept()).c;

                return JSON.stringify({
                    was: [sized.x, sized.y, sized.width, sized.height],
                    now: [x, y, width, height],
                });
            },
            { timeout: 15000 },
        );
        await page.keyboard.press('Escape');
        await test('snap-0').click();

        // ---- Workflows: its own tries, a trigger's runs at once, and going back ----
        const workflowTitle = `e2e versions ${RUN}`;
        const definition = JSON.stringify({
            nodes: [
                {
                    id: 'start',
                    key: 'start',
                    type: 'trigger.manual',
                    position: { x: 0, y: 0 },
                },
                {
                    id: 'call',
                    key: 'call',
                    label: 'First call',
                    type: 'http.request',
                    position: { x: 300, y: 0 },
                    config: { url: 'https://example.com/' },
                },
            ],
            edges: [
                {
                    id: 'e',
                    source: 'start',
                    sourceHandle: 'out',
                    target: 'call',
                },
            ],
        });
        const encoded = Buffer.from(definition).toString('base64');
        const workflow = tinker(
            `$u = ${user}; $w = new App\\Models\\Workflow\\Workflow; $w->ownedBy($u, $u); $w->title = '${workflowTitle}'; $w->definition = App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${encoded}'), true)); $w->save(); $w->freeze('published', $u); $d = $w->definition; $d['nodes'][1]['label'] = 'Second call'; $w->definition = $d; $w->save(); $w->freeze('published', $u); echo $w->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Workflow\\Workflow::where('ref_id', '${workflow}')->delete(); echo 'ok';`,
            ),
        );
        const flow = () =>
            JSON.parse(
                tinker(
                    `$w = App\\Models\\Workflow\\Workflow::where('ref_id', '${workflow}')->first(); echo json_encode(['live' => $w->publishedVersion->number, 'call' => collect($w->definition['nodes'])->firstWhere('key', 'call'), 'start' => collect($w->definition['nodes'])->firstWhere('key', 'start')]);`,
                ),
            );

        await open(page, `${base}/workflows/${workflow}`);
        const step = page.locator('[data-step="call"]');
        await step.waitFor();
        await step.click();
        const settings = page.locator('[data-step-settings]');
        await settings.waitFor();
        check(
            'an HTTP step says how long it waits for an answer',
            await settings.getByText('Waits for an answer').isVisible(),
        );
        await settings.locator('[data-more-settings]').click();
        await test('step-own-tries').click();
        await test('step-retries').fill('4');
        await test('step-retries').press('Tab');
        await test('step-retry-wait').fill('20');
        await test('step-retry-wait').press('Tab');
        await soon(
            'a step can be told how often and how long apart to try again',
            async () => {
                const { retries, retryWait } = flow().call;

                return retries === 4 && retryWait === 20;
            },
            '',
            { timeout: 15000 },
        );
        await test('step-own-tries').click();
        await soon(
            'and back to the usual',
            async () => flow().call.retries === undefined,
            '',
            { timeout: 15000 },
        );

        // A trigger's runs at once, under its own "More"
        await page.locator('[data-step="start"]').click();
        // The panel is the trigger's once its More names its key
        await page
            .locator('[data-step-settings] [data-more-settings]', {
                hasText: /start\s*$/,
            })
            .waitFor();
        if (!(await test('step-at-once-on').isVisible())) {
            await settings.locator('[data-more-settings]').click();
        }
        await test('step-at-once-on').click();
        await test('step-at-once').fill('3');
        await test('step-at-once').press('Tab');
        await soon(
            'a trigger can be told how many runs go at once',
            async () => flow().start.atOnce === 3,
            async () => JSON.stringify(flow().start),
            { timeout: 15000 },
        );
        await test('step-at-once-on').click();
        await soon(
            'and let every run go again',
            async () => flow().start.atOnce === undefined,
            async () => JSON.stringify(flow().start),
            { timeout: 15000 },
        );

        await test('workflow-versions').click();
        const versions = test('workflow-version');
        await versions.first().waitFor();
        check(
            'each publish is listed, the one that runs shown',
            (await versions.count()) === 2 &&
                (await versions
                    .first()
                    .locator('[data-test="workflow-version-live"]')
                    .count()) === 1,
        );
        await page.screenshot({
            path: `${SHOTS}/expert-workflow-versions.png`,
        });
        await versions
            .nth(1)
            .locator('[data-test="workflow-version-run"]')
            .click();
        await soon(
            'an earlier version runs again at once',
            async () => flow().live === 1,
        );
        check(
            'and the draft is left as it was',
            flow().call.label === 'Second call',
        );
        await versions
            .nth(1)
            .locator('[data-test="workflow-version-live"]')
            .waitFor();

        await versions
            .nth(1)
            .locator('[data-test="workflow-version-draft"]')
            .click();
        await test('workflow-version-replace').click();
        await soon(
            'an earlier version comes into the draft, asked first as it had changes',
            async () => flow().call.label === 'First call',
        );
        await soon('and the canvas shows it', async () =>
            (await page.locator('[data-step="call"]').innerText()).includes(
                'First call',
            ),
        );
        await page.keyboard.press('Escape');

        // A run held back for room says it is waiting its turn: one at once,
        // the first waiting on a minute's delay, the second held
        const heldDefinition = Buffer.from(
            JSON.stringify({
                nodes: [
                    {
                        id: 'start',
                        key: 'start',
                        type: 'trigger.manual',
                        position: { x: 0, y: 0 },
                        atOnce: 1,
                    },
                    {
                        id: 'think',
                        key: 'think',
                        type: 'logic.delay',
                        position: { x: 300, y: 0 },
                        config: { amount: '1', unit: 'minutes' },
                    },
                ],
                edges: [
                    {
                        id: 'e',
                        source: 'start',
                        sourceHandle: 'out',
                        target: 'think',
                    },
                ],
            }),
        ).toString('base64');
        const held = tinker(
            `$u = ${user}; $w = new App\\Models\\Workflow\\Workflow; $w->ownedBy($u, $u); $w->title = 'e2e at once ${RUN}'; $w->definition = App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${heldDefinition}'), true)); $w->save(); $v = $w->freeze('test', $u); App\\Support\\Workflow\\Engine::start($w, $v, $u); App\\Support\\Workflow\\Engine::start($w, $v, $u); echo $w->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Workflow\\Workflow::where('ref_id', '${held}')->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/workflows/${held}`);
        await page.locator('[data-runs-toggle]').click();
        const pastRuns = page.locator('[data-history-run]');
        await soon(
            'a run held back for room says it is waiting its turn, the one going says waiting',
            async () =>
                (await pastRuns.count()) === 2 &&
                (await pastRuns.nth(0).innerText()).includes(
                    'Waiting its turn',
                ) &&
                /Waiting(?! its turn)/.test(await pastRuns.nth(1).innerText()),
            async () => (await pastRuns.allInnerTexts()).join(' / '),
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/expert-workflow-held.png` });

        // The workflow's own values: set in a folded dialog, a run by hand reading the test one
        const envDefinition = Buffer.from(
            JSON.stringify({
                nodes: [
                    {
                        id: 'start',
                        key: 'start',
                        type: 'trigger.manual',
                        position: { x: 0, y: 0 },
                        config: { payload: '{}' },
                    },
                    {
                        id: 'say',
                        key: 'say',
                        type: 'output.log',
                        position: { x: 300, y: 0 },
                        config: { message: 'to {{ env.api }}' },
                    },
                ],
                edges: [
                    {
                        id: 'e',
                        source: 'start',
                        sourceHandle: 'out',
                        target: 'say',
                    },
                ],
            }),
        ).toString('base64');
        const envFlow = tinker(
            `$u = ${user}; $w = new App\\Models\\Workflow\\Workflow; $w->ownedBy($u, $u); $w->title = 'e2e values ${RUN}'; $w->definition = App\\Support\\Workflow\\Definition::normalize(json_decode(base64_decode('${envDefinition}'), true)); $w->save(); echo $w->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Workflow\\Workflow::where('ref_id', '${envFlow}')->delete(); echo 'ok';`,
            ),
        );
        const envOf = () =>
            tinker(
                `echo json_encode(App\\Models\\Workflow\\Workflow::where('ref_id', '${envFlow}')->first()->definition['settings']['env'] ?? []);`,
            );
        await open(page, `${base}/workflows/${envFlow}`);
        await page.locator('[data-step="say"]').waitFor();
        await test('workflow-values').click();
        await test('workflow-value-add').click();
        await test('workflow-value-name').fill('api');
        await test('workflow-value-test').fill('test.example');
        await test('workflow-value-live').fill('example.com');
        await soon(
            'a value set in its folded dialog is kept with the draft',
            // jsonb keeps its keys in an order of its own: compared field by field
            async () => {
                const [value, ...more] = JSON.parse(envOf());

                return (
                    more.length === 0 &&
                    value?.name === 'api' &&
                    value?.test === 'test.example' &&
                    value?.live === 'example.com'
                );
            },
            async () => envOf(),
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/expert-workflow-values.png` });
        await page.keyboard.press('Escape');
        await page.locator('[data-run]').click();
        const ranWith = () =>
            tinker(
                `echo json_encode(App\\Models\\Workflow\\Workflow::where('ref_id', '${envFlow}')->first()->runs()->latest('id')->first()?->logs()->pluck('message')->all() ?? []);`,
            );
        await soon(
            'a run by hand of the draft reads its test value',
            async () => ranWith() === '["to test.example"]',
            async () => ranWith(),
            { timeout: 30000 },
        );

        // A step being set up is offered them beside its settings, to click in
        await page.locator('[data-step="say"]').click();
        const valuesData = page.locator('[data-test-data]');
        await soon(
            'a step’s test data has a Values card, with what a run of the draft reads',
            async () => {
                const shown = await valuesData.innerText().catch(() => '');

                return (
                    shown.includes('Values') && shown.includes('test.example')
                );
            },
            async () =>
                (await valuesData.innerText().catch(() => ''))
                    .replace(/\s+/g, ' ')
                    .slice(0, 200),
        );
        const message = page.locator('#setting-message');
        await message.click();
        await page.keyboard.press('End');
        await page.keyboard.type(' or ');
        await valuesData.getByText('api', { exact: true }).first().click();
        const messageText = () =>
            message.evaluate((el) => el.value ?? el.textContent ?? '');
        await soon(
            'and clicking one puts env.name in the setting',
            async () => (await messageText()).includes('env.api'),
            messageText,
        );
        await page.screenshot({
            path: `${SHOTS}/expert-workflow-values-data.png`,
        });

        // ---- Exercises: the server's clock ----
        const exercise = makeExercise(
            { afterwards },
            `Timed ${RUN}`,
            [
                {
                    kind: 'choice',
                    prompt: 'Which is right?',
                    options: [
                        { text: 'A', right: true },
                        { text: 'B', right: false },
                    ],
                },
                { kind: 'number', prompt: 'How many?', answer: 10 },
            ],
            { settings: { minutes: 1, reveal: 'end' } },
        );
        const inDb = `App\\Models\\Exercise\\Exercise::where('ref_id', '${exercise}')->first()`;
        const token = tinker(
            `$e = ${inDb}; $e->forceFill(['share_token' => Illuminate\\Support\\Str::random(40)])->saveQuietly(); echo $e->share_token;`,
        );
        const setRules = (rules) =>
            tinker(
                `$e = ${inDb}; $e->settings = [...$e->rules(), ...json_decode('${JSON.stringify(rules)}', true)]; $e->save(); echo 'ok';`,
            );

        const stranger = await page.context().browser().newContext({
            viewport: PHONE,
        });
        afterwards(() => stranger.close());
        const guest = await stranger.newPage();
        const theirs = (id) => guest.locator(`[data-test="${id}"]`);

        await guest.goto(`${base}/shared/exercises/${token}`);
        await theirs('shared-exercise-name').fill(`Guest ${RUN}`);
        await theirs('shared-exercise-start').click();
        await theirs('exercise-start').waitFor();
        check(
            'a timed exercise shows no question until it is started',
            (await theirs('exercise-question').count()) === 0,
        );
        await guest.screenshot({ path: `${SHOTS}/expert-exercise-start.png` });
        await theirs('exercise-start').click();
        await theirs('exercise-clock').waitFor();
        await theirs('exercise-question').first().waitFor();
        check(
            'started, the questions come and the clock runs',
            /0:5\d|1:00/.test(await theirs('exercise-clock').innerText()),
            await theirs('exercise-clock').innerText(),
        );
        await guest
            .locator('[data-question="1"] [data-test="exercise-option"]', {
                hasText: /^A$/,
            })
            .click();
        await guest.screenshot({ path: `${SHOTS}/expert-exercise-clock.png` });

        // Time passes on the server: nothing on the page knows until told
        const started = `$a = ${inDb}->attempts()->latest('id')->first();`;
        tinker(
            `${started} $a->forceFill(['started_at' => now()->subSeconds(40)])->saveQuietly(); echo 'ok';`,
        );
        await guest.reload();
        await theirs('exercise-clock').waitFor();
        check(
            'reloading gains nothing: the clock is the server’s',
            /0:(1\d|20)/.test(await theirs('exercise-clock').innerText()),
            await theirs('exercise-clock').innerText(),
        );
        tinker(
            `${started} $a->forceFill(['started_at' => now()->subSeconds(56)])->saveQuietly(); echo 'ok';`,
        );
        await guest.reload();
        await soon(
            'at the end of its time it is handed in by itself',
            () =>
                tinker(`${started} echo $a->finished_at ? 'in' : 'out';`) ===
                'in',
            '',
            { timeout: 20000 },
        );
        await theirs('exercise-again').waitFor();
        check(
            'with the answer it had',
            tinker(
                `${started} echo collect($a->marks)->where('right', true)->count();`,
            ) === '1',
        );

        setRules({
            opens_at: new Date(Date.now() + 86400000).toISOString(),
        });
        await guest.reload();
        await theirs('exercise-waiting').waitFor();
        check(
            'before it opens it says when, and shows no question',
            (await theirs('exercise-waiting').innerText()).startsWith(
                'Opens',
            ) && (await theirs('exercise-question').count()) === 0,
        );
        setRules({
            opens_at: null,
            closes_at: new Date(Date.now() - 86400000).toISOString(),
            minutes: null,
        });
        await guest.reload();
        await theirs('exercise-waiting').waitFor();
        check(
            'after it closes it says so',
            (await theirs('exercise-waiting').innerText()).startsWith('Closed'),
        );
        setRules({ closes_at: null });

        // Its writer: the settings, and the results as a spreadsheet
        await open(page, `${base}/exercises/${exercise}?tab=edit`);
        await test('exercise-settings').click();
        await test('exercise-timed').click();
        await test('exercise-minutes').waitFor();
        await soon(
            'a time for each try can be set',
            () => tinker(`echo ${inDb}->rules()['minutes'];`) === '30',
        );

        await open(page, `${base}/exercises/${exercise}?tab=results`);
        await test('exercise-result-person').first().waitFor();
        const sheet = await page.evaluate(
            async (url) => (await fetch(url)).text(),
            await test('exercise-results-csv').getAttribute('href'),
        );
        check(
            'the results come as a spreadsheet, a question a column',
            sheet.includes(`Guest ${RUN}`) &&
                sheet.split('\r\n')[0].endsWith('Q1,Q2'),
            sheet.slice(0, 120),
        );

        // ---- Notes: the paper a PDF prints on ----
        const note = tinker(
            `$n = (new App\\Models\\Note\\Note(['title' => 'Paper ${RUN}']))->ownedBy(${user}, ${user}); $n->content = ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'On paper.']]]]]; $n->save(); echo $n->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('ref_id', '${note}')->first()?->delete(); echo 'ok';`,
            ),
        );
        /** The size of the first page a PDF asked for comes out at, in points. */
        const sizeOf = (query) =>
            page.evaluate(
                async ([ref, asked]) => {
                    const bytes = await (
                        await fetch(`/notes/${ref}/pdf?${asked}`)
                    ).arrayBuffer();
                    const found =
                        /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(
                            new TextDecoder('latin1').decode(bytes),
                        );

                    return found ? [Number(found[1]), Number(found[2])] : null;
                },
                [note, query],
            );
        const near = (size, width, height) =>
            size &&
            Math.abs(size[0] - width) < 2 &&
            Math.abs(size[1] - height) < 2;

        await open(page, `${base}/notes/${note}`);
        const upright = await sizeOf('');
        check(
            'left alone it is A4, upright',
            near(upright, 595, 842),
            String(upright),
        );
        const sideways = await sizeOf('paper=a4&landscape=1');
        check(
            'sideways is the other way round',
            near(sideways, 842, 595),
            String(sideways),
        );
        const letter = await sizeOf('paper=letter&margin=wide');
        check('Letter is Letter', near(letter, 612, 792), String(letter));

        await test('note-export').click();
        await test('note-export-pdf').click();
        await test('note-pdf-page').waitFor();
        await page.screenshot({ path: `${SHOTS}/expert-note-pdf.png` });
        const asked = page.waitForRequest((request) =>
            /\/pdf\?.*paper=a3/.test(request.url()),
        );
        await test('note-pdf-paper').click();
        await page.getByRole('option', { name: 'A3', exact: true }).click();
        check(
            'choosing a paper prints it again on that paper',
            Boolean(await asked),
        );

        // Its own header and footer, folded behind one button
        const withHeader = page.waitForRequest((request) =>
            /\/pdf\?.*header=Lab(\+|%20)notes.*footer=.*numbers=0/.test(
                request.url(),
            ),
        );
        await test('note-pdf-margins').click();
        await test('note-pdf-header').fill('Lab notes');
        await test('note-pdf-footer').fill('{title}: {page} of {pages}');
        await test('note-pdf-numbers').click();
        check(
            'a header, a footer and no page numbers print it again, once the typing stops',
            Boolean(await withHeader),
        );
        await page.screenshot({ path: `${SHOTS}/expert-note-pdf-margins.png` });
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');

        // Read back from the real printer's PDF: in the margins, and nothing else
        const printed = await page.evaluate(async (ref) => {
            const bytes = new Uint8Array(
                await (
                    await fetch(
                        `/notes/${ref}/pdf?header=${encodeURIComponent('Lab notes ไทย')}&footer=${encodeURIComponent('{title}: {page} of {pages}')}&numbers=0`,
                    )
                ).arrayBuffer(),
            );
            let text = '';

            for (const byte of bytes) {
                text += String.fromCharCode(byte);
            }

            return btoa(text);
        }, note);
        const pdfFile = `${SHOTS}/note-margins-${RUN}.pdf`;
        writeFileSync(pdfFile, Buffer.from(printed, 'base64'));
        const pdfText = execFileSync('pdftotext', ['-layout', pdfFile, '-'], {
            encoding: 'utf8',
        });
        check(
            'the PDF has the header and footer filled in, and no corner numbers',
            pdfText.includes('Lab notes ไทย') &&
                pdfText.includes(`Paper ${RUN}: 1 of 1`) &&
                !/\b1 ?\/ ?1\b/.test(pdfText),
            pdfText,
        );
        const plainText = execFileSync('pdftotext', ['-layout', '-', '-'], {
            input: Buffer.from(
                await page.evaluate(async (ref) => {
                    const bytes = new Uint8Array(
                        await (await fetch(`/notes/${ref}/pdf`)).arrayBuffer(),
                    );
                    let text = '';

                    for (const byte of bytes) {
                        text += String.fromCharCode(byte);
                    }

                    return btoa(text);
                }, note),
                'base64',
            ),
            encoding: 'utf8',
        });
        check(
            'asked for nothing, it prints as before: numbers in the corner',
            /\b1 ?\/ ?1\b/.test(plainText) && !plainText.includes('Lab notes'),
            plainText,
        );

        // ---- Drive: a file deleted waits in the trash ----
        const trashName = `trash-${RUN}.txt`;
        const trashRef = tinker(
            `Illuminate\\Support\\Facades\\Auth::setUser(${user}); $f = (new App\\Models\\Drive\\DriveFile)->forceFill(['user_id' => ${user}->id, 'name' => '${trashName}', 'path' => 'e2e/${trashName}', 'kind' => 'other', 'size' => 2048, 'mime' => 'text/plain']); $f->save(); Illuminate\\Support\\Facades\\Storage::disk(App\\Models\\Drive\\DriveFile::DISK)->put('e2e/${trashName}', 'x'); echo $f->ref_id;`,
        );
        const trashRow = `App\\Models\\Drive\\DriveFile::withTrashed()->where('ref_id', '${trashRef}')`;
        afterwards(() =>
            tinker(`${trashRow}->first()?->forceDelete(); echo 'ok';`),
        );

        await open(page, `${base}/drive`);
        await page.getByText(trashName).first().waitFor();
        tinker(`${trashRow}->first()->delete(); echo 'ok';`);
        await page.reload();
        await test('drive-trash').waitFor();
        check(
            'a deleted file leaves the Drive',
            (await page.getByText(trashName).count()) === 0,
        );
        await test('drive-trash').click();
        const inTrash = test('drive-trash-file').filter({ hasText: trashName });
        await inTrash.waitFor();
        check(
            'and waits in the trash, saying for how long',
            /30 days left/.test(await inTrash.innerText()),
            await inTrash.innerText(),
        );
        await steady(() => inTrash.boundingBox());
        await page.screenshot({ path: `${SHOTS}/expert-drive-trash.png` });
        await inTrash.locator('[data-test="drive-trash-restore"]').click();
        await soon(
            'put back, it is in the Drive again',
            async () =>
                (await page
                    .locator('main, body')
                    .getByText(trashName)
                    .count()) > 0 &&
                tinker(
                    `echo ${trashRow}->first()->deleted_at ? 'gone' : 'back';`,
                ) === 'back',
        );
        await page.keyboard.press('Escape');
        tinker(`${trashRow}->first()->delete(); echo 'ok';`);
        await test('drive-trash').click();
        const again = test('drive-trash-file').filter({ hasText: trashName });
        await again.waitFor();
        await again.locator('[data-test="drive-trash-forever"]').click();
        await test('drive-trash-confirm').click();
        await soon(
            'deleted for good, after being asked, it and its bytes go',
            () =>
                tinker(
                    `echo ${trashRow}->count().(Illuminate\\Support\\Facades\\Storage::disk(App\\Models\\Drive\\DriveFile::DISK)->exists('e2e/${trashName}') ? 'y' : 'n');`,
                ) === '0n',
        );
        await page.keyboard.press('Escape');

        // ---- On a phone ----
        await page.setViewportSize(PHONE);
        await open(page, `${base}/workflows/${workflow}`);
        await page.locator('[data-step="call"]').waitFor();
        await test('workflow-versions').click();
        await test('workflow-version').first().waitFor();
        // Sliding in: pictured where it comes to rest
        await steady(() => test('workflow-version').first().boundingBox());
        const wide = await until(() =>
            page.evaluate(() => document.documentElement.scrollWidth),
        );
        check('versions fit a phone', wide <= PHONE.width, String(wide));
        await page.screenshot({
            path: `${SHOTS}/expert-workflow-versions-phone.png`,
        });
        await page.setViewportSize(COMPUTER);
    },
    { ...COMPUTER, canvas: false },
);
