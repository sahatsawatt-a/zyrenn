// A ticket, read and changed in place: its description as rendered words,
// its title changed by clicking it, put on hold with what it waits on asked
// right there, its facts changed in one click each and kept without a Save,
// its description and steps edited and done, turned into a feature, what has
// happened to it listed -- and on a phone, the facts as chips that open a
// sheet, with Discuss along the foot.
import {
    deleteProject,
    open,
    reopen,
    runBoard,
    SHOTS,
    shareProject,
    tinker,
    until,
} from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const RUN = Date.now().toString().slice(-6);

await runBoard(
    '/dashboard',
    async ({ page, check, soon, afterwards }) => {
        const { project, base } = await shareProject(
            page,
            `Ticket view ${RUN}`,
            MEMBER,
        );
        afterwards(() => deleteProject(page, base, project));

        tinker(
            `App\\Models\\Ticket\\Ticket::file(App\\Models\\Project::where('ref_id', '${project}')->firstOrFail(), App\\Models\\User::where('email', '${EMAIL}')->firstOrFail(), ['type' => 'bug', 'title' => 'Saving a board on a phone loses the last shape', 'unit' => 'Boards', 'body' => "On a phone, the **last shape** is gone.\\n\\n- Android Chrome\\n- iOS Safari", 'repro' => ['steps' => ['Open a board', 'Draw a rectangle'], 'expected' => 'It is kept', 'happens' => 'It is gone']]); echo 'ok';`,
        );
        const kept = (column) =>
            tinker(
                `echo json_encode(App\\Models\\Project::where('ref_id', '${project}')->firstOrFail()->tickets()->where('number', 1)->value('${column}'));`,
            );

        const test = (name) => page.locator(`[data-test="${name}"]`);
        const view = test('ticket-view');

        await open(page, `${base}/p/${project}/tickets?ticket=1`);
        await view.waitFor();
        check(
            'it opens to read: its number and title together at the top',
            /#1\s+Saving a board on a phone/.test(
                await test('ticket-title').innerText(),
            ),
        );
        await soon(
            'its description is drawn, not shown as Markdown',
            async () =>
                (await test('ticket-body-view').locator('strong').count()) >
                    0 &&
                !(await test('ticket-body-view').innerText()).includes('**'),
        );
        check(
            'its steps are a numbered list, with what should happen beside what does',
            (await test('ticket-step-list').locator('li').count()) === 2 &&
                /Should happen[\s\S]*It is kept[\s\S]*Happens instead[\s\S]*It is gone/i.test(
                    await test('ticket-steps').innerText(),
                ),
        );
        await soon('and what has happened to it', async () =>
            /filed it/.test(await test('ticket-activity').innerText()),
        );
        await page.screenshot({ path: `${SHOTS}/ticket-view.png` });

        // ------------------------------------------------- The title, in place
        await test('ticket-title').click();
        await test('ticket-title-input').fill(
            'A board on a phone loses its last shape',
        );
        await test('ticket-title-input').press('Enter');
        await soon(
            'the title is changed by clicking it, and kept at Enter',
            async () =>
                kept('title') === '"A board on a phone loses its last shape"',
        );

        // --------------------------------------------- On hold, asked in place
        await test('ticket-status-chip').click();
        await page.locator('[data-status="on_hold"]').click();
        await test('ticket-reason-ask').waitFor();
        await test('ticket-reason-save').click();
        check(
            'on hold asks what it waits on, and will not go without it',
            /Say what it is waiting on/.test(
                await test('ticket-reason-ask').innerText(),
            ),
        );
        await test('ticket-reason').fill('A phone to test with');
        await test('ticket-reason-save').click();
        await soon(
            'with it, it is on hold, saying what it waits on',
            async () =>
                kept('status') === '"on_hold"' &&
                /Waiting on:\s*A phone to test with/i.test(
                    await view
                        .locator('[data-test="ticket-reason-line"]')
                        .innerText()
                        .catch(() => ''),
                ),
            async () =>
                `${kept('status')} | ${await view.locator('[data-test="ticket-reason-line"]').count()} lines | ${await test('ticket-reason-ask').count()} asking`,
        );

        // ------------------------------------------- Facts, kept as they change
        await test('ticket-priority').click();
        await page.locator('[data-pick="high"]').click();
        await soon(
            'a fact changed in one click is kept, no Save',
            async () => kept('priority') === '"high"',
        );
        check(
            'and there is no Save button',
            (await view.getByRole('button', { name: 'Save' }).count()) === 0,
        );

        // ------------------------------------------- Description and steps
        await test('ticket-body-edit').click();
        await test('ticket-body').fill('Only on a **phone**.');
        await test('ticket-body-done').click();
        await soon('the description is edited, then drawn again', async () =>
            /Only on a phone\./.test(
                await test('ticket-body-view')
                    .innerText()
                    .catch(() => ''),
            ),
        );

        await test('ticket-repro-edit').click();
        await test('ticket-repro-add').click();
        await page
            .locator('[data-test="ticket-repro-step"]')
            .nth(2)
            .fill('Go back at once');
        await test('ticket-repro-done').click();
        await soon(
            'and so are its steps',
            async () =>
                (await test('ticket-step-list')
                    .locator('li')
                    .count()
                    .catch(() => 0)) === 3,
        );

        // ------------------------------------------------ Turned into a feature
        await test('ticket-more').click();
        await test('ticket-turn').click();
        await soon(
            'it turns into a feature from its menu, and a feature has no steps',
            async () =>
                kept('type') === '"feature"' &&
                (await test('ticket-steps').count()) === 0,
        );
        await test('ticket-more').click();
        await test('ticket-turn').click();
        await soon('(a bug again)', async () => kept('type') === '"bug"');

        // ------------------------------------------------------------- Dark
        await page.emulateMedia({ colorScheme: 'dark' });
        await reopen(page);
        await view.waitFor();
        await page.screenshot({ path: `${SHOTS}/ticket-view-dark.png` });
        await page.emulateMedia({ colorScheme: 'light' });

        // ------------------------------------------------------------- Phone
        await page.setViewportSize({ width: 390, height: 844 });
        await reopen(page);
        await view.waitFor();
        const box = await view.boundingBox();
        check(
            'on a phone it fills the screen, one column, nothing to the side',
            box.width <= 390 && (await test('ticket-side').count()) === 0,
            JSON.stringify(box),
        );
        check(
            'with Discuss along the foot',
            await test('ticket-foot')
                .getByRole('button', { name: /Discuss/ })
                .isVisible(),
        );
        await test('ticket-owner-chip').click();
        await test('ticket-sheet').waitFor();
        await page.screenshot({ path: `${SHOTS}/ticket-view-phone-sheet.png` });
        await test('ticket-sheet')
            .locator('[data-pick]')
            .filter({ hasText: 'E2E Member' })
            .click();
        await soon(
            'a fact chip opens a sheet of its choices, and one is kept',
            async () => kept('assigned_to') !== 'null',
        );
        await until(async () => (await test('ticket-sheet').count()) === 0);
        await page.screenshot({ path: `${SHOTS}/ticket-view-phone.png` });

        // ----------------------------------------------------------- Delete
        await page.setViewportSize({ width: 1500, height: 950 });
        await reopen(page);
        await view.waitFor();
        await test('ticket-more').click();
        await test('ticket-delete').click();
        await page.getByRole('button', { name: 'Delete', exact: true }).click();
        await soon(
            'deleted from its menu, after the app’s own question',
            async () => kept('id') === 'null',
        );
    },
    { canvas: false },
);
