// The dashboards: one's own and a project's -- what is in each, the to-dos
// still open in its notes, its members, and the sidebar and project switcher
// keeping to the dashboard. Makes a project shared with E2E_MEMBER
// (e2e-member@example.com) and a note over MCP, and takes both away again.
import {
    runBoard,
    makeNote,
    shareProject,
    deleteProject,
    open,
    saved,
    SHOTS,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

await runBoard(
    '/dashboard',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        await makeNote(
            ctx,
            `Dash todos ${RUN}`,
            `- [ ] Personal task ${RUN}\n- [x] Done task ${RUN}\n`,
        );
        await open(page, page.url());
        // The to-dos still open in one's notes are among what waits on one
        const todos = await page.locator('[data-test="waiting"]').innerText();
        check(
            'own to-do listed (Postgres)',
            todos.includes(`Personal task ${RUN}`) &&
                !todos.includes(`Done task ${RUN}`),
            todos.slice(0, 120).replace(/\n/g, ' | '),
        );

        const { project, base } = await shareProject(
            page,
            `Dash ${RUN}`,
            process.env.E2E_MEMBER ?? 'e2e-member@example.com',
        );
        afterwards(() => deleteProject(page, base, project));

        await open(page, `${base}/p/${project}`);
        check(
            'project opens on its dashboard',
            page.url().endsWith(`/p/${project}/dashboard`),
            page.url(),
        );
        const members = await page.locator('[data-test="members"]').innerText();
        check(
            'members listed',
            members.includes('(you)') && /Editor/.test(members),
            members.replace(/\n/g, ' | '),
        );
        const sidebarDash = await page
            .locator('[data-sidebar="menu-button"]', { hasText: 'Dashboard' })
            .getAttribute('href');
        check(
            'sidebar dashboard link follows project',
            (sidebarDash ?? '').endsWith(`/p/${project}/dashboard`),
            sidebarDash,
        );

        await page.locator('[data-test="new-menu"]').click();
        await page.locator('[data-test="new-note"]').click();
        await page.waitForURL(/\/notes\/\w+$/);
        await page.waitForSelector('.ProseMirror');
        // (the note is in step with the others before it is typed into)
        await saved(page);
        await page.locator('.ProseMirror').click();
        await page.keyboard.type(`[ ] Project task ${RUN}`);
        await page
            .locator('.ProseMirror', { hasText: `Project task ${RUN}` })
            .waitFor();
        await saved(page);

        // The dashboard reads what the app has kept, which is a moment after
        // the note says it is saved: it is opened until the task is on it
        let ptodos;
        await until(
            async () => {
                await open(page, `${base}/p/${project}/dashboard`);
                ptodos = await page
                    .locator('[data-test="waiting"]')
                    .innerText();

                return ptodos.includes(`Project task ${RUN}`);
            },
            { timeout: 15000, every: 400 },
        );
        check(
            'project to-do listed',
            ptodos.includes(`Project task ${RUN}`),
            ptodos.slice(0, 120).replace(/\n/g, ' | '),
        );
        check(
            'new note in recent activity',
            (await page.locator('[data-test="recent"] a').count()) === 1,
        );
        await page.screenshot({
            path: `${SHOTS}/dash-project.png`,
            fullPage: true,
        });

        // New makes a presentation too, in the project, opened on its slide
        await page.locator('[data-test="new-menu"]').click();
        await page.locator('[data-test="new-presentation"]').click();
        await page.waitForURL(/\/presentations\/\w+$/);
        const made = page.url().split('/').pop();
        const kept = JSON.parse(
            tinker(
                `$b = App\\Models\\Board\\Board::where('ref_id', '${made}')->first(); echo json_encode([$b?->kind, $b?->project?->ref_id, $b?->content['items'][0]['kind'] ?? null]);`,
            ),
        );
        check(
            'New makes a presentation in the project, on its first slide',
            JSON.stringify(kept) ===
                JSON.stringify(['presentation', project, 'frame']),
            JSON.stringify(kept),
        );
        await open(page, `${base}/p/${project}/dashboard`);

        await page.locator('[data-test="project-switcher"]').click();
        await page.getByRole('menuitem', { name: /Personal/ }).click();
        await page
            .waitForURL((url) => url.pathname === '/dashboard', {
                timeout: 8000,
            })
            .catch(() => {});
        check(
            'switcher keeps to the dashboard',
            new URL(page.url()).pathname === '/dashboard',
            page.url(),
        );
        const proj = await page.locator('[data-test="projects"]').innerText();
        check(
            'project in own list',
            proj.includes(`Dash ${RUN}`),
            proj.replace(/\n/g, ' | '),
        );

        // ------------------------------------------------ Choosing what shows
        const choose = page.locator('[data-test="dashboard-sections"]');
        const part = (key) =>
            page.locator(`[data-test="dashboard-section-${key}"]`);
        const there = (name) => page.locator(`[data-test="${name}"]`).count();
        afterwards(() =>
            page.evaluate(() => localStorage.removeItem('dashboard.hidden')),
        );
        await choose.click();
        await part('recent').click();
        await part('counts').click();
        await soon(
            "parts left off go from one's own dashboard at once",
            async () => !(await there('recent')) && !(await there('counts')),
        );
        await page.keyboard.press('Escape');
        await open(page, page.url());
        await soon(
            'and stay off after a reload, the button saying how many',
            async () =>
                !(await there('recent')) &&
                !(await there('counts')) &&
                (await there('projects')) === 1 &&
                /2 hidden/.test(await choose.innerText()),
            async () => choose.innerText(),
        );
        const edge = () =>
            choose.evaluate((el) => {
                const row = el.closest('div.ml-auto').parentElement;

                return Math.round(
                    row.getBoundingClientRect().right -
                        el.getBoundingClientRect().right,
                );
            });
        check(
            'the button sits at the right of the foot, counts or not',
            (await edge()) <= 2,
            `${await edge()} px from the right`,
        );
        await page.screenshot({
            path: `${SHOTS}/dash-sections.png`,
            fullPage: true,
        });

        // A project's dashboard has its own choice, and leaves one's own as it was
        await open(page, `${base}/p/${project}/dashboard`);
        await soon(
            "a project's dashboard is not touched by one's own choice",
            async () =>
                (await there('members')) === 1 &&
                (await there('counts')) === 1 &&
                !/hidden/.test(await choose.innerText()),
        );
        await choose.click();
        await part('members').click();
        await part('activity').click();
        await soon(
            'members and what happened left off, chat still there',
            async () =>
                !(await there('members')) && (await there('chats')) === 1,
        );
        await page.keyboard.press('Escape');
        await page.screenshot({
            path: `${SHOTS}/dash-project-sections.png`,
            fullPage: true,
        });
        await page.locator('[data-test="dashboard-sections"]').click();
        await page.locator('[data-test="dashboard-sections-all"]').click();
        await soon(
            'Show all brings them back',
            async () => (await there('members')) === 1,
        );
        await page.keyboard.press('Escape');

        await open(page, `${base}/dashboard`);
        await soon(
            "one's own still has its two left off",
            async () =>
                !(await there('recent')) &&
                /2 hidden/.test(await choose.innerText()),
        );
        await choose.click();
        await page.locator('[data-test="dashboard-sections-all"]').click();
        await soon(
            'and Show all brings them back there too',
            async () =>
                (await there('counts')) === 1 && (await there('recent')) === 1,
        );
        check(
            'with the counts shown, the button still sits at the right',
            (await edge()) <= 2,
            `${await edge()} px from the right`,
        );
    },
    { canvas: false },
);
