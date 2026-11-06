// The project types, as the app's admins keep them: one added (a copy of
// General), a heading renamed, apps moved from group to group -- dragged, or
// from their menu -- and out of the sidebar, one switched off for new
// projects, the preview beside it following each change; kept after a
// reload; taken away while a project is of it, which asks what that project
// becomes. Then on a phone, and a person's own space without project apps.
import { SHOTS, reopen, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const NAME = `E2E Kit ${RUN}`;
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

tinker(`${user}->forceFill(['is_admin' => true])->save(); echo 'ok';`);

// What this run made, taken away after each part (the admin flag, after
// both) -- only its own: another lane may be running this suite at once
const cleanUp = () =>
    tinker(
        `App\\Models\\Apps\\ProjectType::where('name', '${NAME}')->get()->each->delete(); App\\Models\\Project::where('name', 'E2E typed ${RUN}')->get()->each->delete(); echo 'ok';`,
    );

const failedDesk = await runBoard(
    '/admin/project-types',
    async ({ page, check, soon, afterwards }) => {
        afterwards(cleanUp);
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const editor = test('groups-editor');
        const preview = test('type-preview');
        const inEditor = (key) => editor.locator(`li[data-app="${key}"]`);
        const inPreview = (key) => preview.locator(`[data-app="${key}"]`);

        // ---------------------------------------------------- A new type
        await test('type-add').click();
        await page.getByPlaceholder('Name').fill(NAME);
        await page.getByRole('button', { name: 'Add' }).click();
        await soon(
            'a new type is chosen at once, named as it was asked',
            async () =>
                (await test('type-name')
                    .inputValue()
                    .catch(() => '')) === NAME,
            () => test('type-name').inputValue(),
        );
        const groups = editor.locator('[data-test="group-title"]');
        await soon(
            "its preview is a project's: the apps only projects have are in it",
            async () => (await inPreview('inbox').count()) === 1,
        );
        check(
            'Parts, in the Help menu, is no app to place',
            (await editor.locator('[data-app="parts"]').count()) === 0,
        );
        await soon(
            'and starts as a copy of General: every app in its place',
            async () =>
                (await groups.count()) >= 4 &&
                (await editor.locator('li[data-app]').count()) >= 14,
            async () => `${await groups.count()} groups`,
        );

        // What it is for, said when a project is made
        await test('type-description').fill('Kits and their parts');
        await test('type-description').press('Tab');

        // ------------------------------------------- A heading renamed
        await groups.first().fill('First steps');
        await groups.first().press('Enter');
        await soon(
            'a heading renamed shows in the preview',
            async () =>
                (await preview
                    .locator('[data-group="First steps"]')
                    .count()) === 1,
        );

        // ------------------------------------- Apps moved and taken out
        // Maps, from its menu, out of the sidebar
        await inEditor('maps').locator('[data-test="app-move"]').click();
        await test('app-to-out').click();
        await soon(
            'an app moved out of the sidebar leaves the preview',
            async () =>
                (await inPreview('maps').count()) === 0 &&
                (await page
                    .locator('[data-group-out] [data-app="maps"]')
                    .count()) === 1,
        );

        // Trips, dragged onto the first group's first app
        const first = editor.locator('section[data-group]').first();
        const firstApp = await first
            .locator('li[data-app]')
            .first()
            .getAttribute('data-app');
        // Dragged by its events, not the pointer: the two may be a screen
        // apart, the list longer than the window
        await page.evaluate(() => {
            const editor = document.querySelector(
                '[data-test="groups-editor"]',
            );
            const source = editor.querySelector('li[data-app="trips"]');
            const target = editor.querySelector(
                'section[data-group] li[data-app]',
            );
            const box = target.getBoundingClientRect();
            const data = new DataTransfer();
            const fire = (element, type) =>
                element.dispatchEvent(
                    new DragEvent(type, {
                        bubbles: true,
                        cancelable: true,
                        dataTransfer: data,
                        clientX: box.left + 8,
                        clientY: box.top + box.height / 2,
                    }),
                );
            fire(source, 'dragstart');
            fire(target, 'dragenter');
            fire(target, 'dragover');
            fire(target, 'drop');
            fire(source, 'dragend');
        });
        await soon(
            'an app dragged onto another goes in just before it',
            async () => {
                const apps = await first
                    .locator('li[data-app]')
                    .evaluateAll((rows) => rows.map((row) => row.dataset.app));

                return (
                    apps.includes('trips') &&
                    apps.indexOf('trips') === apps.indexOf(firstApp) - 1
                );
            },
        );
        await soon(
            'and in the preview it is in that group',
            async () =>
                (await preview
                    .locator('[data-group="First steps"] [data-app="trips"]')
                    .count()) === 1,
        );

        // Chat, switched off: still in its place, drawn faded
        await inEditor('chat').locator('[data-test="app-on"]').click();
        await soon(
            'an app switched off for new projects is faded in the preview',
            async () =>
                /opacity-45/.test(
                    (await inPreview('chat').getAttribute('class')) ?? '',
                ),
        );
        await page.screenshot({ path: `${SHOTS}/project-types.png` });

        // --------------------------------------------- Kept, as it was
        // Once the page has every change saved
        await until(
            async () => (await page.locator('[data-saving]').count()) === 0,
        );
        // (opened again at the same address: the type chosen is in it)
        await reopen(page);
        await soon(
            'after a reload the same type is open, as it was left',
            async () =>
                (await test('type-name').inputValue()) === NAME &&
                (await test('type-description').inputValue()) ===
                    'Kits and their parts' &&
                (await groups.first().inputValue()) === 'First steps' &&
                (await page
                    .locator('[data-group-out] [data-app="maps"]')
                    .count()) === 1 &&
                (await inEditor('chat')
                    .locator('[data-test="app-on"]')
                    .getAttribute('data-state')) === 'unchecked',
        );

        // ----------------------------- Taken away while a project has it
        // The project is made after the page was opened, so the page still
        // has the type as unused: asked to delete it, the server says it is
        // in use, and the page asks what its project becomes after all
        const key = tinker(
            `$type = App\\Models\\Apps\\ProjectType::where('name', '${NAME}')->sole(); App\\Models\\Project::start(${user}, 'E2E typed ${RUN}', $type->key); echo $type->key;`,
        );
        await test('type-remove').click();
        await page.getByRole('button', { name: 'Delete', exact: true }).click();
        await soon(
            'taking away a type a project was made of since asks what it becomes',
            async () =>
                /General/.test(
                    (await test('type-move-to')
                        .innerText()
                        .catch(() => '')) ?? '',
                ),
            () =>
                test('type-move-to')
                    .innerText()
                    .catch(() => 'not asked'),
        );
        await test('type-remove-confirm').click();
        await soon(
            'and it goes, its project now of the type chosen',
            async () =>
                (await page.locator(`[data-type="${key}"]`).count()) === 0 &&
                tinker(
                    `echo App\\Models\\Project::where('name', 'E2E typed ${RUN}')->value('type');`,
                ) === 'general',
        );

        // --------------------------------------- A person's own space
        await page.locator('[data-type="personal"]').click();
        await until(async () => (await groups.count()) > 0);
        const projectOnly = ['inbox', 'product', 'tickets', 'prototypes'];
        const shown = await editor
            .locator('[data-app]')
            .evaluateAll((rows) => rows.map((row) => row.dataset.app));
        check(
            "a person's own space has no apps only projects have",
            shown.length > 0 &&
                projectOnly.every((app) => !shown.includes(app)),
            shown.join(),
        );

        await page.emulateMedia({ colorScheme: 'dark' });
        await reopen(page);
        await page.locator('[data-type="personal"]').click();
        await until(async () => (await groups.count()) > 0);
        await page.screenshot({ path: `${SHOTS}/project-types-dark.png` });
        await page.emulateMedia({ colorScheme: 'light' });
    },
    { width: 1440, height: 900, canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/admin/project-types',
    async ({ page, check, soon, afterwards }) => {
        afterwards(cleanUp);
        tinker(
            `App\\Models\\Apps\\ProjectType::create(['key' => 'e2e-kit-${RUN}', 'name' => '${NAME}', 'description' => '', 'icon' => 'bookmark', 'groups' => [['title' => 'Talk', 'apps' => ['chat']], ['title' => 'Work', 'apps' => ['notes', 'tables']]], 'on' => ['chat', 'notes'], 'sort_order' => 99]); echo 'ok';`,
        );
        await reopen(page);
        const test = (name) => page.locator(`[data-test="${name}"]`);

        await test('type-pick').click();
        await page.getByRole('option', { name: NAME }).click();
        const editor = test('groups-editor');
        await until(
            async () =>
                (await editor.locator('section[data-group]').count()) === 2,
        );

        // No dragging under a finger: the menu moves it
        await editor
            .locator('li[data-app="chat"] [data-test="app-move"]')
            .click();
        await test('app-to-1').click();
        await soon(
            'on a phone an app is moved from its menu',
            async () =>
                (await editor
                    .locator('section[data-group="Work"] li[data-app="chat"]')
                    .count()) === 1,
        );

        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side of a phone', wide <= 390, `${wide}`);
        await page.screenshot({
            path: `${SHOTS}/project-types-phone.png`,
            fullPage: true,
        });
    },
    { width: 390, height: 844, canvas: false },
);

tinker(`${user}->forceFill(['is_admin' => false])->save(); echo 'ok';`);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
