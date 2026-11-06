// Apps on one engine are one entry in the sidebar that unfolds, each going where
// it always went: closed at first, open by itself on one of its pages, the choice
// remembered, and as plain icons when the sidebar is drawn as icons or on a phone.
import { open, reopen, runBoard, SHOTS, steady } from './harness.mjs';

const PHONE = { width: 390, height: 844 };

await runBoard(
    '/notes',
    async ({ page, check, soon }) => {
        const base = new URL(page.url()).origin;
        const family = (key) => page.locator(`[data-family="${key}"]`);
        const toggle = (key) =>
            family(key).locator('[data-test="sidebar-family"]');
        const app = (key) =>
            page.locator(`[data-sidebar="content"] [data-app="${key}"]`);
        const shows = (key) => app(key).isVisible();

        await page.evaluate(() => localStorage.removeItem('sidebar.families'));
        await reopen(page);
        await family('boards').waitFor();

        check(
            'kinds of board are one entry, closed at first',
            (await family('boards').innerText()).includes('Boards') &&
                !(await shows('circuits')) &&
                !(await shows('cad')),
        );
        check(
            'other apps are as they were',
            (await shows('notes')) && (await shows('tables')),
        );

        await toggle('boards').click();
        await soon('it unfolds to its kinds', () => shows('circuits'));
        check(
            'the general kind is called whiteboards here',
            (await app('boards').innerText()).includes('Whiteboards'),
        );
        await steady(() => app('cad').boundingBox());
        await page.screenshot({ path: `${SHOTS}/sidebar-families.png` });

        await app('circuits').locator('a').click();
        await page.waitForURL(/\/circuits$/);
        check(
            'each goes where it always went',
            page.url().endsWith('/circuits'),
        );
        await reopen(page);
        await soon('left open, it stays open', () => shows('circuits'));

        await page.evaluate(() => localStorage.removeItem('sidebar.families'));
        await open(page, `${base}/cad`);
        await soon('on a page of one of them, it opens by itself', () =>
            shows('cad'),
        );
        await toggle('boards').click();
        await soon(
            'and can still be closed there',
            async () => !(await shows('cad')),
        );

        // Designs is alone in 3D for now, and Parts is reference, in Help
        await open(page, `${base}/designs`);
        check(
            'Designs is a plain entry while it is alone',
            (await shows('designs')) && (await family('3d').count()) === 0,
        );
        check(
            'Parts is not among the apps',
            (await app('parts').count()) === 0,
        );
        await page.locator('[data-test="sidebar-help"]').click();
        await page.getByRole('menuitem', { name: 'Parts' }).click();
        await page.waitForURL(/\/parts$/);
        check('Parts is in the Help menu', page.url().endsWith('/parts'));

        // Drawn as icons: every one is one click away, and no entry between
        await page.keyboard.press('Control+b');
        await soon(
            'as icons, the entry itself goes',
            async () => !(await family('boards').isVisible()),
        );
        check(
            'and each kind is its own icon, closed or not',
            (await shows('boards')) &&
                (await shows('circuits')) &&
                (await shows('cad')) &&
                (await shows('designs')),
        );
        await steady(() => app('cad').boundingBox());
        await page.screenshot({ path: `${SHOTS}/sidebar-families-icons.png` });
        await page.keyboard.press('Control+b');
        await soon('back to words', () => family('boards').isVisible());

        // On a phone
        await page.setViewportSize(PHONE);
        await open(page, `${base}/notes`);
        await page.locator('[data-sidebar="trigger"]').first().click();
        await family('boards').waitFor();
        await toggle('boards').click();
        await soon('on a phone it unfolds too', () => shows('circuits'));
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing goes off the side', wide <= PHONE.width, String(wide));
        await steady(() => app('cad').boundingBox());
        await page.screenshot({ path: `${SHOTS}/sidebar-families-phone.png` });
        await app('cad').locator('a').click();
        await page.waitForURL(/\/cad$/);
        check('and goes where it should', page.url().endsWith('/cad'));
    },
    { canvas: false, width: 1400, height: 900 },
);
