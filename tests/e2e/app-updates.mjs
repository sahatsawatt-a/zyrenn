// Zyrenn built again while a page is open: the page is told (AppUpdated,
// as bin/deploy sends it), says so in a small note, keeps what is being
// written, and reloads itself once that is gone and the page is quiet.
//
// On the built app, as the person using Zyrenn has it: a dev-server page
// follows the code as it is saved and never waits on a build. Any address
// but the dev ones (DEV_HOSTS) serves the built app; 127.0.0.2 here, so run
// `npx vp build` (or bin/deploy) after changing resources/js/lib/appUpdates.ts.
import { runBoard, signIn, tinker, until } from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const PASSWORD = process.env.E2E_PASSWORD ?? 'password';

await runBoard(
    '/dashboard',
    async ({ page: dev, browser, check, soon, afterwards }) => {
        const base =
            process.env.E2E_BUILT_URL ??
            new URL(dev.url()).origin.replace('127.0.0.1', '127.0.0.2');
        const { context, page } = await signIn(
            browser,
            base,
            EMAIL,
            PASSWORD,
            '/settings/profile',
        );
        afterwards(() => context.close());

        // Told to this account's pages alone, so no one else's reloads
        const me = tinker(
            `echo App\\Models\\User::where('email', '${EMAIL}')->value('id');`,
        );
        const tell = () =>
            tinker(
                `broadcast(new App\\Events\\AppUpdated('a-newer-build', ${me})); echo 'ok';`,
            );
        const note = page.locator('[data-sonner-toast]', {
            hasText: 'Zyrenn was updated',
        });
        const sameLoad = () =>
            page.evaluate(() => window.__beforeTheUpdate === true);

        await page.evaluate(() => (window.__beforeTheUpdate = true));

        // Something written and not sent
        const name = page.locator('#name');
        const was = await name.inputValue();
        await name.fill(`${was} (not sent)`);

        // Told until it hears (its socket may still be joining the channel)
        await soon(
            'a page on the older build is told, and says so in a small note',
            async () => (await note.isVisible()) || (tell(), false),
            '',
            { timeout: 20_000, every: 1500 },
        );
        await soon(
            'with something written and not sent, it waits, and says why',
            async () =>
                /once what you’re writing is sent or cleared/.test(
                    await note.innerText(),
                ),
            async () => await note.innerText().catch(() => 'no note'),
            { timeout: 25_000 },
        );
        check('so it is still the same page', await sameLoad());

        // Cleared: the next quiet moment is the page's to go
        await name.fill('');
        await soon(
            'cleared, it reloads by itself once the page is quiet',
            async () => (await sameLoad()) === false,
            '',
            { timeout: 25_000 },
        );
        await page.locator('#name').waitFor();
        check(
            'as the app has it now: nothing was sent, and no note is left',
            (await page.locator('#name').inputValue()) === was &&
                (await until(async () => (await note.count()) === 0)),
        );
    },
    { canvas: false },
);
