// The welcome page lists what the app has and shows real screens of it; the
// dashboard offers, and takes you back to, more than notes, boards and tables.
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const OUT = process.env.E2E_SHOTS ?? SHOTS;

// Things appear as they are scrolled to: down the whole page, for its picture
const walk = async (page) => {
    const height = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < height; y += 500) {
        await page.evaluate((to) => window.scrollTo(0, to), y);
        await page.waitForTimeout(120);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
};

const failed = await runBoard(
    '/dashboard',
    async ({ page, check, browser, afterwards }) => {
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const fits = () =>
            page.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth,
            );

        // ---- Welcome, as someone with no account sees it ----
        const guest = await browser.newContext({
            viewport: { width: 1280, height: 800 },
        });
        afterwards(() => guest.close());
        const visitor = await guest.newPage();
        await visitor.goto(`${base}/`);
        const groups = visitor.locator('[data-test="welcome-group"]');
        await groups.first().waitFor();
        check('every group of apps is listed', (await groups.count()) === 6);
        for (const app of [
            'Exercises',
            'Designs',
            'Laser CAD',
            'Circuits',
            'Music',
            'Media editor',
            'Inbox',
            'Agents',
            'Knowledge',
            'Browser checks',
            'Lab',
            'Product',
            'Tickets',
            'Prototypes',
            'Parts',
        ]) {
            check(
                `${app} is on it`,
                (await visitor.locator('h4', { hasText: app }).count()) > 0,
            );
        }
        const pictures = visitor.locator('[data-test="welcome-made"] img');
        check('it shows six real screens', (await pictures.count()) === 6);
        for (const src of await pictures.evaluateAll((all) =>
            all.map((one) => one.getAttribute('src')),
        )) {
            const answer = await guest.request.get(`${base}${src}`);
            check(`${src} is there for a visitor`, answer.ok());
        }
        await visitor
            .locator('[data-test="welcome-made"]')
            .scrollIntoViewIfNeeded();
        await walk(visitor);
        await visitor.screenshot({
            path: `${OUT}/welcome-wide.png`,
            fullPage: true,
        });
        await visitor.setViewportSize({ width: 390, height: 844 });
        await walk(visitor);
        check(
            'a phone has no sideways scroll',
            await visitor.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth,
            ),
        );
        await visitor.screenshot({
            path: `${OUT}/welcome-phone.png`,
            fullPage: true,
        });

        // ---- The dashboard ----
        const song = tinker(
            `$u = App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->firstOrFail(); $s = new App\\Models\\Music\\Song(['title' => 'A dashboard song']); $s->user_id = $u->id; $s->content = App\\Support\\Music\\SongContent::clean([]); $s->save(); echo $s->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Music\\Song::where('ref_id', '${song}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/dashboard`);
        const card = page.locator(
            '[data-test="recent-card"][data-kind="song"]',
            {
                hasText: 'A dashboard song',
            },
        );
        await card.waitFor();
        check(
            'a song can be picked up again',
            (await card.getAttribute('href')).endsWith(`/songs/${song}`),
        );
        await test('new-menu').click();
        for (const kind of [
            'note',
            'board',
            'table',
            'exercise',
            'design',
            'drawing',
            'circuit',
            'song',
            'workflow',
        ]) {
            check(
                `New offers a ${kind}`,
                await test(`new-${kind}`).isVisible(),
            );
        }
        await test('new-circuit').click();
        await test('circuit-new-dialog').waitFor();
        check(
            'a circuit asks what it starts with',
            page.url().includes('/circuits'),
        );
        await page.keyboard.press('Escape');

        // ---- What is new, gone once hidden and only then ----
        await open(page, `${base}/dashboard`);
        await page.evaluate(() =>
            localStorage.removeItem('zyrenn.whatsNewHidden'),
        );
        await open(page, `${base}/dashboard`);
        await test('whats-new').waitFor();
        const links = await test('whats-new-item').evaluateAll((all) =>
            all.map((one) => one.getAttribute('href')),
        );
        for (const href of links) {
            const answer = await page.request.get(`${base}${href}`);
            check(`${href} is a page of the guide`, answer.ok());
        }
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${OUT}/dashboard-wide.png` });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(300);
        check('the dashboard fits a phone', await fits());
        await page.screenshot({
            path: `${OUT}/dashboard-phone.png`,
            fullPage: true,
        });
        await page.setViewportSize({ width: 1280, height: 800 });
        await test('whats-new-hide').click();
        await test('whats-new').waitFor({ state: 'detached' });
        await open(page, `${base}/dashboard`);
        check('hidden stays hidden', (await test('whats-new').count()) === 0);
        await page.evaluate(() =>
            localStorage.removeItem('zyrenn.whatsNewHidden'),
        );
    },
    { width: 1280, height: 800, canvas: false },
);
process.exit(failed ? 1 : 0);
