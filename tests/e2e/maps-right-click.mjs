// A right-click in the Maps' saved places opens the app's own menu, not the
// browser's: on a place, open it, move it to another list or delete it; on a
// list, show or hide it on the map, rename or delete it. Makes two lists of
// E2E_EMAIL's, one with a place, and takes them away again.
import { open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const FROM = `RC from ${RUN}`;
const TO = `RC to ${RUN}`;
const PLACE = `Harbour ${RUN}`;

await runBoard(
    '/maps',
    async ({ page, check, soon, afterwards }) => {
        tinker(
            `$u = ${user}; foreach (['${FROM}', '${TO}'] as $name) { $l = (new App\\Models\\Map\\PlaceList)->ownedBy($u, $u); $l->fill(['name' => $name, 'color' => '#ef4444', 'icon' => 'bookmark', 'sort_order' => 99])->save(); } $p = (new App\\Models\\Map\\Place)->ownedBy($u, $u); $p->list_id = App\\Models\\Map\\PlaceList::where('name', '${FROM}')->value('id'); $p->fill(['name' => '${PLACE}', 'address' => '1 Quay', 'kind' => 'place', 'lat' => 13.70, 'lng' => 100.50])->save(); echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Map\\PlaceList::whereIn('name', ['${FROM}', '${TO}'])->get()->each(function ($l) { $l->places()->delete(); $l->delete(); }); echo 'ok';`,
            ),
        );
        const listOf = () =>
            tinker(
                `echo App\\Models\\Map\\Place::where('name', '${PLACE}')->first()?->list?->name;`,
            );

        await open(page, `${new URL(page.url()).origin}/maps`);
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const menu = byTest('right-click-menu');
        const items = () =>
            menu
                .getByRole('menuitem')
                .evaluateAll((all) => all.map((one) => one.innerText.trim()));
        await page.evaluate(() => {
            window.__rightClicks = [];
            window.addEventListener('contextmenu', (event) =>
                window.__rightClicks.push(event.defaultPrevented),
            );
        });

        // ------------------------------------------------------- a place
        await byTest(`list-${FROM}`).click();
        const place = byTest('place-row').filter({ hasText: PLACE });
        await place.click({ button: 'right' });
        await soon(
            'right-clicked, a place opens the app’s menu: open, move to a list, delete',
            async () => {
                const said = await items();

                return (
                    said[0] === 'Open' &&
                    said.includes(TO) &&
                    said.at(-1) === 'Delete'
                );
            },
            async () => JSON.stringify(await items()),
        );
        check(
            'and the browser’s own is kept from showing',
            await page.evaluate(() => window.__rightClicks.at(-1) === true),
        );
        await menu.getByRole('menuitem', { name: TO }).click();
        await soon(
            'moved from it to another list, the place is kept there',
            async () => listOf() === TO,
            listOf,
            { timeout: 15000 },
        );

        // -------------------------------------------------------- a list
        const row = byTest('place-list-row').filter({ hasText: TO });
        await row.click({ button: 'right', position: { x: 160, y: 10 } });
        await soon(
            'a list’s right-click: hide it on the map, rename, delete',
            async () =>
                JSON.stringify(await items()) ===
                JSON.stringify(['Hide on the map', 'Rename', 'Delete']),
            async () => JSON.stringify(await items()),
        );
        await menu.getByRole('menuitem', { name: 'Hide on the map' }).click();
        await soon('hidden from it, the list is off the map', () =>
            byTest(`toggle-${TO}`)
                .getAttribute('aria-label')
                .then((label) => label === `Show ${TO} on the map`),
        );
    },
    { canvas: false },
);
