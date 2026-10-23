// Inviting someone who has no account yet (#72): from a project's Members
// settings the invitation is made, its link shown to send by hand, sent
// again with a new link, or taken back; a workflow to send them is made
// from the one to start from. Opened signed out, the link is sign-up with
// the address filled in, and signing up joins the project.
import { SHOTS, open, runBoard, signIn, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const PROJECT = `Invites ${RUN}`;
const NEWCOMER = `newcomer-${RUN}@example.com`;
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

const failed = await runBoard(
    '/notes',
    async ({ browser, page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const project = tinker(
            `echo App\\Models\\Project::start(${user}, '${PROJECT}')->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Project::where('ref_id', '${project}')->first()?->delete(); App\\Models\\User::where('email', '${NEWCOMER}')->first()?->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${base}/p/${project}/settings`);
        const form = test('add-member');
        await form.waitFor();

        // ------------------------------- A workflow to send them, to adapt
        await test('invite-workflow-sample').click();
        await soon(
            'a workflow to send invitations is made from the one to start from, and chosen',
            async () =>
                /Send project invitations/.test(
                    await test('invite-workflow').innerText(),
                ),
            () => test('invite-workflow').innerText(),
        );

        // ----------------------------------------------- Someone new, asked
        await form.getByPlaceholder('Their email address').fill(NEWCOMER);
        await form.getByRole('button', { name: 'Add' }).click();
        const link = test('invited-link');
        await soon(
            'someone without an account is invited, waiting in the list',
            async () =>
                (await page
                    .locator(
                        `[data-test="invitation"][data-email="${NEWCOMER}"]`,
                    )
                    .count()) === 1,
        );
        check(
            'and, its workflow not yet published, the link is shown to send by hand',
            /isn't published/.test(await test('invited').innerText()) &&
                /\/invitations\/[A-Za-z0-9]{40}$/.test(await link.innerText()),
            await test('invited').innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/project-invitations.png` });

        // ---------------------------------------------- Sent again: new link
        const first = await link.innerText();
        await test('invitation-resend').click();
        await soon('sent again, it has a new link', async () => {
            const now = await link.innerText().catch(() => first);

            return now !== first && /\/invitations\//.test(now);
        });
        const second = await link.innerText();

        // ---------------------------------- Opened signed out: sign up, join
        const stranger = await browser.newContext();
        const guest = await stranger.newPage();
        await guest.goto(first);
        await soon(
            'the link it replaced no longer works',
            async () =>
                (await guest
                    .locator('[data-test="invitation-gone"]')
                    .count()) === 1,
        );

        await guest.goto(second);
        await guest.locator('#name').waitFor();
        check(
            'signed out, the link is sign-up with its address filled in, and says which project',
            (await guest.locator('#email').inputValue()) === NEWCOMER &&
                new RegExp(PROJECT).test(
                    await guest
                        .locator('[data-test="invitation-note"]')
                        .innerText(),
                ),
            await guest.locator('#email').inputValue(),
        );
        await guest.locator('#name').fill('New Comer');
        await guest.locator('#password').fill('a-long-password-1');
        await guest.locator('#password_confirmation').fill('a-long-password-1');
        await guest.getByRole('button', { name: /create account/i }).click();
        await soon(
            'signing up joins the project, and lands in it',
            async () =>
                new URL(guest.url()).pathname.startsWith(`/p/${project}`),
            () => guest.url(),
        );
        check(
            'with the role it was asked with',
            (await until(
                () =>
                    tinker(
                        `echo App\\Models\\Project::where('ref_id', '${project}')->first()->roleOf(App\\Models\\User::where('email', '${NEWCOMER}')->first()) ?? '';`,
                    ) || null,
            )) === 'editor',
        );
        await stranger.close();

        // ---------------- Opened signed in as someone else: sign out, and join
        const other = `other-${RUN}@example.com`;
        const third = `third-${RUN}@example.com`;
        tinker(
            `App\\Models\\User::factory()->create(['email' => '${other}', 'password' => 'a-long-password-1']); echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\User::whereIn('email', ['${other}', '${third}'])->get()->each->delete(); echo 'ok';`,
            ),
        );
        await form.getByPlaceholder('Their email address').fill(third);
        await form.getByRole('button', { name: 'Add' }).click();
        await until(async () =>
            new RegExp(third).test(
                (await test('invited')
                    .innerText()
                    .catch(() => '')) ?? '',
            ),
        );
        const thirds = await link.innerText();
        const { context: elsewhere, page: theirs } = await signIn(
            browser,
            base,
            other,
            'a-long-password-1',
        );
        await theirs.goto(thirds);
        await theirs.locator('[data-test="invitation-switch"]').click();
        await soon(
            'signed in as someone else, the link offers to sign out and join: sign-up with its address',
            async () =>
                (await theirs
                    .locator('#email')
                    .inputValue()
                    .catch(() => '')) === third,
        );
        await elsewhere.close();

        // ---------------------------------------- Taken back, the list is empty
        await page.reload();
        await form.waitFor();
        check(
            'once used, it is no longer waiting',
            (await page
                .locator(`[data-test="invitation"][data-email="${NEWCOMER}"]`)
                .count()) === 0,
        );
    },
    { canvas: false },
);

// ----------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/notes',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const project = tinker(
            `echo App\\Models\\Project::start(${user}, '${PROJECT} phone')->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Project::where('ref_id', '${project}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/p/${project}/settings`);
        const form = page.locator('[data-test="add-member"]');
        await form.waitFor();
        await form
            .getByPlaceholder('Their email address')
            .fill(`phone-${RUN}@example.com`);
        await form.getByRole('button', { name: 'Add' }).click();
        await soon(
            'on a phone the invitation and its link show',
            async () =>
                (await page.locator('[data-test="invited-link"]').count()) ===
                1,
        );
        await page
            .locator('[data-test="invitations"]')
            .scrollIntoViewIfNeeded();
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('and nothing runs off its side', wide <= 390, `${wide}`);
        await page.screenshot({
            path: `${SHOTS}/project-invitations-phone.png`,
        });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failed || failedPhone ? 1 : 0;
