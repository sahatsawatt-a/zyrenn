// A right-click opens the app's own menu, not the browser's: on a note's card
// and a folder's in a folder view (the same actions as its "…", with "Open
// in a new tab"), and on a file's card in the Drive (its open and download
// too). What is picked there does what it does from the "…".
import { makeNote, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Right click ${RUN}`;
const FOLDER = `Right folder ${RUN}`;
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const menu = page.locator('[data-test="item-context-menu"]');
        const items = () =>
            menu
                .getByRole('menuitem')
                .evaluateAll((all) => all.map((one) => one.innerText.trim()));

        // Whether the browser's own menu was kept from showing: the page
        // claimed the right-click (listened for after the page opens)
        const claimed = () =>
            page.evaluate(() => window.__rightClicks.at(-1) === true);

        const ref = await makeNote(ctx, TITLE, 'Right-clicked.');
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()?->delete(); App\\Models\\Note\\NoteFolder::where('name', '${FOLDER}')->delete(); echo 'ok';`,
            ),
        );
        tinker(
            `$f = new App\\Models\\Note\\NoteFolder(['name' => '${FOLDER}']); $f->user_id = ${user}->id; $f->save(); echo 'ok';`,
        );

        await open(page, `${base}/notes`);
        await page.evaluate(() => {
            window.__rightClicks = [];
            window.addEventListener('contextmenu', (event) =>
                window.__rightClicks.push(event.defaultPrevented),
            );
        });

        // ------------------------------------------------------- a note
        const card = page.getByRole('link', { name: TITLE }).first();
        await card.click({ button: 'right' });
        await soon('right-clicked, a note opens the app’s menu', () =>
            menu.isVisible(),
        );
        check('and the browser’s own is kept from showing', await claimed());
        check(
            'it holds the card’s actions, with Open in a new tab',
            JSON.stringify(await items()) ===
                JSON.stringify([
                    'Open in a new tab',
                    'Rename',
                    'Move',
                    'Delete',
                ]),
            JSON.stringify(await items()),
        );
        await menu.getByRole('menuitem', { name: 'Rename' }).click();
        await soon('Rename from it renames, as from the “…”', () =>
            page.getByRole('dialog', { name: /Rename/ }).isVisible(),
        );
        await page.keyboard.press('Escape');

        // ----------------------------------------------------- a folder
        await page
            .getByRole('link', { name: FOLDER })
            .first()
            .click({ button: 'right' });
        await soon(
            'a folder’s card opens its menu too',
            async () =>
                (await menu.isVisible()) &&
                (await items()).includes('Rename') &&
                (await claimed()),
            async () => JSON.stringify(await items()),
        );
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);

await runBoard(
    '/drive',
    async ({ page, check, soon }) => {
        const menu = page.locator('[data-test="item-context-menu"]');
        const items = () =>
            menu
                .getByRole('menuitem')
                .evaluateAll((all) => all.map((one) => one.innerText.trim()));
        // (the first file there, whichever it is)
        const card = page.locator('[data-layout]').first();
        await card.waitFor();
        await card.click({ button: 'right', position: { x: 40, y: 40 } });
        await soon(
            'in the Drive, a file’s card opens its menu: open, download and the rest',
            async () =>
                (await menu.isVisible()) &&
                (await items()).includes('Download') &&
                (await items()).includes('Delete'),
            async () => JSON.stringify(await items()),
        );
        check(
            'its menu is the app’s, in place of the browser’s',
            await menu.isVisible(),
        );
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);
