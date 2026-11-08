// A right-click on a chat message opens the app's own menu, not the
// browser's: Copy (the words selected in it, or all of them) and a link to
// the message. Makes a room of E2E_EMAIL's with two messages, and takes it
// away again.
import { open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const SAID = `The kettle is on the left shelf ${RUN}.`;

await runBoard(
    '/chats',
    async ({ page, check, soon, afterwards }) => {
        const room = tinker(
            `$u = ${user}; $r = new App\\Models\\Chat\\ChatRoom; $r->user_id = $u->id; $r->title = 'Right click ${RUN}'; $r->ai_connection_id = null; $r->save(); $r->messages()->create(['role' => 'user', 'user_id' => $u->id, 'content' => '${SAID}']); echo $r->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Chat\\ChatRoom::where('ref_id', '${room}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const base = new URL(page.url()).origin;
        await page
            .context()
            .grantPermissions(['clipboard-read', 'clipboard-write'], {
                origin: base,
            });
        await open(page, `${base}/chats/${room}`);

        const menu = page.locator('[data-test="right-click-menu"]');
        const items = () =>
            menu
                .getByRole('menuitem')
                .evaluateAll((all) => all.map((one) => one.innerText.trim()));
        const pasted = () =>
            page.evaluate(() => navigator.clipboard.readText());
        await page.evaluate(() => {
            window.__rightClicks = [];
            window.addEventListener('contextmenu', (event) =>
                window.__rightClicks.push(event.defaultPrevented),
            );
        });
        const bubble = page.getByText(SAID);
        await bubble.waitFor();

        // ------------------------------------------- the whole message
        await bubble.click({ button: 'right' });
        await soon(
            'right-clicked, a message opens the app’s menu: Copy, and a link to it',
            async () =>
                JSON.stringify(await items()) ===
                JSON.stringify(['Copy', 'Copy link to this message']),
            async () => JSON.stringify(await items()),
        );
        check(
            'and the browser’s own is kept from showing',
            await page.evaluate(() => window.__rightClicks.at(-1) === true),
        );
        await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
        await soon(
            'Copy gives its words',
            async () => (await pasted()) === SAID,
            pasted,
        );

        // ------------------------------------------- some of its words
        // Selected, and right-clicked on, as a person does
        const spot = await bubble.evaluate((el) => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let node = walker.nextNode();
            while (node && !node.textContent.includes('kettle')) {
                node = walker.nextNode();
            }
            const at = node.textContent.indexOf('kettle');
            const range = document.createRange();
            range.setStart(node, at);
            range.setEnd(node, at + 'kettle'.length);
            const selection = window.getSelection();
            selection.removeAllRanges();
            selection.addRange(range);
            const box = range.getBoundingClientRect();

            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        });
        await page.mouse.click(spot.x, spot.y, { button: 'right' });
        await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
        await soon(
            'with words selected, Copy gives those',
            async () => (await pasted()) === 'kettle',
            pasted,
        );

        // ------------------------------------------------ a link to it
        await bubble.click({ button: 'right' });
        await menu
            .getByRole('menuitem', { name: 'Copy link to this message' })
            .click();
        await soon(
            'and Copy link gives the room’s address, going to the message',
            async () =>
                /\/chats\/[A-Za-z0-9]+\?message=\d+$/.test(await pasted()),
            pasted,
        );
    },
    { canvas: false },
);
