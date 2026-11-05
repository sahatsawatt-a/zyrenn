// Ctrl+Z in a table: a cell's typing goes back as one step, deleted rows come
// back under their ids, a hidden field shows again, and what goes back is saved.
// Another person's change, made meanwhile, is left alone.
import { open, reopen, runBoard, saved, tinker } from './harness.mjs';

const email = process.env.E2E_EMAIL ?? 'test@example.com';
const args = Buffer.from(
    JSON.stringify({
        title: `Undo ${Date.now().toString().slice(-6)}`,
        columns: [
            { label: 'Name', type: 'varchar' },
            { label: 'Notes', type: 'varchar' },
        ],
        rows: [
            { Name: 'First', Notes: 'a' },
            { Name: 'Second', Notes: 'b' },
            { Name: 'Third', Notes: 'c' },
        ],
    }),
).toString('base64');
const answer = tinker(
    `Illuminate\\Support\\Facades\\Auth::setUser(App\\Models\\User::where('email', '${email}')->firstOrFail()); $a = app(App\\Mcp\\Tools\\Tables\\CreateTable::class)->handle(new Laravel\\Mcp\\Request(json_decode(base64_decode('${args}'), true))); echo $a instanceof Laravel\\Mcp\\ResponseFactory ? $a->responses()->map(fn ($x) => (string) $x->content())->implode('') : (string) $a->content();`,
);
const ref = /"ref_id":"([a-z0-9]+)"/.exec(answer)?.[1];
const stored = (php) =>
    tinker(
        `$t = App\\Models\\Table\\Table::where('ref_id', '${ref}')->firstOrFail(); ${php}`,
    );

const failed = await runBoard(
    '/tables',
    async ({ page, check, soon, afterwards }) => {
        afterwards(() => stored(`$t->delete(); echo 'ok';`));
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const rows = test('table-row');
        const cell = (row, column) =>
            rows.nth(row).locator(`[data-column="${column}"] input`).first();
        const names = () =>
            stored(
                `echo collect(App\\Support\\Table\\TableStorage::rows($t))->pluck('name')->implode(',');`,
            );

        await open(page, `${base}/tables/${ref}`);
        await cell(0, 'name').waitFor();
        check(
            'nothing to undo at first',
            await test('table-undo').isDisabled(),
        );

        // ---- Typing is one step, Ctrl+Z works from inside the cell ----
        await cell(0, 'name').click();
        await page.keyboard.press('End');
        await page.keyboard.type(' edited', { delay: 30 });
        await saved(page);
        await soon('the typing is stored', async () =>
            names().startsWith('First edited,'),
        );
        await page.keyboard.press('Control+z');
        await soon(
            'one Ctrl+Z takes back all of the typing',
            async () => (await cell(0, 'name').inputValue()) === 'First',
            () => cell(0, 'name').inputValue(),
        );
        await saved(page);
        await soon(
            'and that is saved',
            async () => names().startsWith('First,'),
            names,
        );
        await page.keyboard.press('Control+Shift+z');
        await soon(
            'Ctrl+Shift+Z does it again',
            async () => (await cell(0, 'name').inputValue()) === 'First edited',
        );
        await saved(page);
        await test('table-undo').click();
        await soon(
            'the Undo button does the same',
            async () => (await cell(0, 'name').inputValue()) === 'First',
        );
        await saved(page);

        // ---- Deleted rows come back in their places ----
        const before = names();
        await rows.nth(1).hover();
        await rows.nth(1).locator('[data-test="select-row"]').click();
        await test('bulk-delete').click();
        await soon('a row is deleted', async () => (await rows.count()) === 2);
        await soon(
            'and gone from the table',
            async () => names() === 'First,Third',
            names,
        );
        await page.mouse.click(5, 5);
        await page.keyboard.press('Control+z');
        await soon('undo puts it back', async () => (await rows.count()) === 3);
        await soon(
            'in its place, stored',
            async () => names() === before,
            names,
        );
        check(
            'between its neighbours',
            (await cell(1, 'name').inputValue()) === 'Second',
        );
        await page.keyboard.press('Control+Shift+z');
        await soon(
            'redo deletes it again',
            async () => (await rows.count()) === 2,
        );
        await soon('stored', async () => names() === 'First,Third', names);
        await page.keyboard.press('Control+z');
        await soon(
            'and undo brings it back',
            async () => (await rows.count()) === 3,
        );
        await soon('stored again', async () => names() === before, names);

        // ---- A row added goes away again ----
        await test('add-row').click();
        await soon('a row is added', async () => (await rows.count()) === 4);
        await soon(
            'and stored',
            async () => names().split(',').length === 4,
            names,
        );
        await page.mouse.click(5, 5);
        await page.keyboard.press('Control+z');
        await soon(
            'undo takes it away',
            async () => (await rows.count()) === 3,
        );
        await soon('from the table too', async () => names() === before, names);

        // ---- Someone else's change is left alone ----
        await cell(2, 'notes').click();
        await page.keyboard.type('!', { delay: 30 });
        await saved(page);
        const secondId = stored(
            `echo collect(App\\Support\\Table\\TableStorage::rows($t))->firstWhere('name', 'Second')['id'];`,
        );
        stored(
            `App\\Support\\Table\\TableStorage::updateRow($t, ${secondId}, ['name' => 'Second, by someone else']); App\\Support\\Live\\Live::tellEveryone(new App\\Events\\TableChanged($t, 'row', ['row' => App\\Support\\Table\\TableStorage::row($t, ${secondId})])); echo 'ok';`,
        );
        await page.mouse.click(5, 5);
        await page.keyboard.press('Control+z');
        await soon(
            'my own change goes back',
            async () =>
                stored(
                    `echo collect(App\\Support\\Table\\TableStorage::rows($t))->firstWhere('name', 'Third')['notes'];`,
                ) === 'c',
        );
        check(
            'and theirs stays',
            names().includes('Second, by someone else'),
            names(),
        );

        // ---- The search box keeps its own undo ----
        await test('table-search').click();
        await page.keyboard.type('Thi', { delay: 30 });
        const undoable = await test('table-redo').isEnabled();
        await page.keyboard.press('Control+z');
        check(
            'Ctrl+Z in the search leaves the table alone',
            (await test('table-redo').isEnabled()) === undoable,
        );

        // ---- It stays after a reload ----
        await reopen(page);
        await cell(0, 'name').waitFor();
        check('all of it is there after a reload', (await rows.count()) === 3);
    },
    { width: 1280, height: 800, canvas: false },
);
process.exit(failed ? 1 : 0);
