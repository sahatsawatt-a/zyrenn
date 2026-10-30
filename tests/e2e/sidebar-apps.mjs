// The sidebar grouped by a space's apps: Dashboard first, then each group,
// folding and remembered; a new project of a type showing that type's apps,
// grouped its way; apps switched on and off in Project settings and in one's
// own settings; a type changed, its apps switched on too; the dashboard's New
// menu following what is on; and all of it collapsed, on a phone, and dark.
import {
    deleteProject,
    open,
    reopen,
    runBoard,
    SHOTS,
    tinker,
    until,
} from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const RUN = Date.now().toString().slice(-6);
const NAME = `Sidebar ${RUN}`;

await runBoard(
    '/dashboard',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const groups = () =>
            page
                .locator('[data-sidebar="content"] [data-group]')
                .evaluateAll((all) =>
                    all.map((one) => one.dataset.group).filter(Boolean),
                );
        const apps = () =>
            page
                .locator('[data-sidebar="content"] [data-app]')
                .evaluateAll((all) =>
                    all
                        .filter((one) => one.offsetParent !== null)
                        .map((one) => one.dataset.app),
                );
        const appLink = (key) =>
            page.locator(`[data-sidebar="content"] [data-app="${key}"] a`);

        // One's own apps as they were, whatever this run switches
        // Help & admin is an admin's: this account is one while the suite runs
        const wasAdmin = tinker(
            `echo App\\Models\\User::where('email', '${EMAIL}')->value('is_admin') ? 'true' : 'false';`,
        );
        tinker(
            `App\\Models\\User::where('email', '${EMAIL}')->update(['is_admin' => true]); echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\User::where('email', '${EMAIL}')->update(['is_admin' => ${wasAdmin}]); echo 'ok';`,
            ),
        );
        const own = tinker(
            `echo json_encode(App\\Models\\User::where('email', '${EMAIL}')->firstOrFail()->apps);`,
        );
        afterwards(() =>
            tinker(
                `$u = App\\Models\\User::where('email', '${EMAIL}')->firstOrFail(); $u->apps = json_decode('${own}', true); $u->save(); echo 'ok';`,
            ),
        );

        // ------------------------------------------------------- One's own space
        await page.evaluate(() => localStorage.removeItem('sidebar.folded'));
        await reopen(page);
        await test('sidebar-groups').first().waitFor();
        check(
            'Dashboard comes first, then the space’s groups',
            (await page.locator('[data-sidebar="content"]').innerText())
                .trim()
                .startsWith('Dashboard') && (await groups()).length > 1,
            JSON.stringify(await groups()),
        );
        const ownApps = await apps();
        check(
            'one’s own space has none of the apps only a project has',
            !['inbox', 'product', 'tickets', 'prototypes'].some((key) =>
                ownApps.includes(key),
            ),
            JSON.stringify(ownApps),
        );
        check(
            'and Help & admin sits at the foot',
            await page.getByText('Help & admin').isVisible(),
        );

        // A group folded stays folded
        const first = page
            .locator('[data-test="sidebar-group-toggle"]')
            .first();
        const firstGroup = await first.innerText();
        const before = (await apps()).length;
        await first.click();
        await soon(
            'a group folds away',
            async () => (await apps()).length < before,
        );
        await reopen(page);
        await test('sidebar-groups').first().waitFor();
        check(
            'and is still folded when the page opens again',
            (await apps()).length < before &&
                (await first.getAttribute('aria-expanded')) === 'false',
            firstGroup,
        );
        await first.click();
        await soon('(unfolded)', async () => (await apps()).length === before);

        // ------------------------------------------------- A new project, typed
        await test('project-switcher').click();
        await test('new-project').click();
        await test('project-type').first().waitFor();
        await page.getByPlaceholder('Name').fill(NAME);
        await page
            .locator('[data-test="project-type"][data-type="software"]')
            .click();
        await page.screenshot({ path: `${SHOTS}/sidebar-new-project.png` });
        await page.getByRole('button', { name: 'Create' }).click();
        await page.waitForURL(/\/p\/\w+\/notes$/);
        const project = page.url().match(/\/p\/(\w+)\//)[1];
        afterwards(() => deleteProject(page, base, project));

        await soon(
            'a Software project is grouped the Software way',
            async () =>
                JSON.stringify(await groups()) ===
                JSON.stringify(['Gather', 'Design', 'Build', 'Check']),
            async () => JSON.stringify(await groups()),
        );
        check(
            'with its apps, and not the ones it has no use for',
            (await apps()).includes('tickets') &&
                !(await apps()).includes('maps'),
            JSON.stringify(await apps()),
        );
        check(
            'its links go into the project',
            (await appLink('boards').getAttribute('href')) ===
                `/p/${project}/boards`,
        );
        check(
            'and Project settings is in the switcher, not the list',
            !(await page
                .locator('[data-sidebar="content"]')
                .getByText('Project settings')
                .count()),
        );
        await page.screenshot({ path: `${SHOTS}/sidebar-software.png` });

        // --------------------------------------------- Apps in Project settings
        await test('sidebar-more').click();
        await page.waitForURL(/\/p\/\w+\/settings/);
        await test('apps-editor').waitFor();
        check(
            '“More apps” opens the project’s apps',
            page.url().endsWith('#apps'),
            page.url(),
        );
        await test('app-switch-maps').click();
        await soon('an app switched on joins the sidebar', async () =>
            (await apps()).includes('maps'),
        );
        await test('app-switch-maps').click();
        await soon(
            'and switched off, leaves it',
            async () => !(await apps()).includes('maps'),
        );

        // A new type: asked whether its apps come on too
        await test('project-type-select').click();
        await page.locator('[role="option"][data-type="travel"]').click();
        await test('type-change-dialog').waitFor();
        await test('type-change-switch-on').click();
        await soon(
            'changing the type, its apps can come on too',
            async () =>
                (await apps()).includes('maps') &&
                (await apps()).includes('trips'),
        );
        check(
            'and nothing that was on goes off',
            (await apps()).includes('tickets'),
        );
        await page.screenshot({ path: `${SHOTS}/sidebar-settings-apps.png` });

        // --------------------------------------------------- The dashboard's New
        await test('app-switch-tables').click();
        await soon(
            '(tables off)',
            async () => !(await apps()).includes('tables'),
        );
        await open(page, `${base}/p/${project}/dashboard`);
        await test('new-menu').click();
        await test('new-note').waitFor();
        check(
            'the dashboard’s New offers only what the project has',
            (await test('new-table').count()) === 0,
        );
        await page.keyboard.press('Escape');

        // ----------------------------------------------- One's own apps
        await open(page, `${base}/settings/apps`);
        await test('apps-editor').waitFor();
        check(
            'one’s own Apps leave out what only a project has',
            (await test('app-switch-tickets').count()) === 0,
        );
        const tripsOn =
            (await test('app-switch-trips').getAttribute('data-state')) ===
            'checked';
        await test('app-switch-trips').click();
        await soon(
            'switching one’s own app changes one’s own sidebar',
            async () =>
                tripsOn
                    ? !(await apps()).includes('trips')
                    : (await apps()).includes('trips'),
        );

        // ------------------------------------------- Collapsed, phone, dark
        await open(page, `${base}/p/${project}/notes`);
        await test('sidebar-groups').first().waitFor();
        await page.locator('[data-sidebar="trigger"]').first().click();
        await until(
            async () =>
                (await page
                    .locator('[data-slot="sidebar"][data-state="collapsed"]')
                    .count()) === 1,
        );
        check(
            'collapsed, the apps are icons -- folded groups too',
            (await appLink('notes').isVisible()) &&
                !(await page.getByText('Gather').isVisible()),
        );
        // (pictured once it has shrunk all the way)
        await until(
            async () =>
                (await page
                    .locator('[data-slot="sidebar-container"]')
                    .first()
                    .evaluate((side) => side.getBoundingClientRect().width)) <
                80,
        );
        await page.screenshot({ path: `${SHOTS}/sidebar-collapsed.png` });
        await page.locator('[data-sidebar="trigger"]').first().click();

        await page.emulateMedia({ colorScheme: 'dark' });
        await reopen(page);
        await test('sidebar-groups').first().waitFor();
        await page.screenshot({ path: `${SHOTS}/sidebar-dark.png` });
        await page.emulateMedia({ colorScheme: 'light' });

        await page.setViewportSize({ width: 390, height: 844 });
        await reopen(page);
        await page.locator('[data-sidebar="trigger"]').first().click();
        await test('sidebar-groups').first().waitFor();
        // Once it has slid all the way in
        const sheet = await until(async () => {
            const box = await page
                .locator('[data-sidebar="sidebar"][data-mobile="true"]')
                .boundingBox();

            return box && box.x >= 0 ? box : null;
        });
        check(
            'on a phone it is a sheet, its groups and apps within the screen',
            sheet && sheet.x >= 0 && sheet.x + sheet.width <= 390,
            JSON.stringify(sheet),
        );
        await page.screenshot({ path: `${SHOTS}/sidebar-phone.png` });
        await appLink('tickets').click();
        await page.waitForURL(/\/tickets$/);
        await soon(
            'and a page chosen in it closes it',
            async () =>
                (await page
                    .locator('[data-sidebar="sidebar"][data-mobile="true"]')
                    .count()) === 0,
        );
    },
    { canvas: false },
);
