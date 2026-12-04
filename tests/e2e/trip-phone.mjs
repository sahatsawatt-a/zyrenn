// A trip on a phone: the panel is a sheet pulled between three heights, its
// header the day and what is next in it over the days as tiles. It opens at
// today, with when to leave and for what. What belongs to the whole trip is
// behind one button, the map's choices behind another, and all that a mouse
// does by pointing or dragging has a button to press. The routers are stood in
// for, and the clock: it is 15:00 on the trip's second day.
import { SHOTS, open, runBoard, steady, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const LONG =
    'Tickets at gate 2. The queue is short before 18:00 and long after it, so come early and eat later. Bring the passport: the name on the ticket is checked at the gate. No big bags. The last entry is at 21:30 and the lights go out at 22:00.';

const place = (id, name, lng, more = {}) => ({
    id,
    name,
    address: '',
    kind: 'place',
    lat: 31.24,
    lng,
    minutes: 60,
    cost: 0,
    note: '',
    hours: null,
    ...more,
});
const day = (id, stops = []) => ({
    id,
    mode: 'pedestrian',
    start: '09:00',
    stops,
    legs: {},
});
const content = {
    startDate: '2026-12-08',
    currency: '¥',
    fromHotel: true,
    arrival: { airport: null, at: '', clearMinutes: 60, restMinutes: 0 },
    departure: { airport: null, at: '', earlyMinutes: 180 },
    stays: [
        {
            id: 'stay',
            place: place(
                'hotel',
                'A hostel with quite a long name, as they have (near the metro)',
                121.36,
            ),
            checkIn: '2026-12-08T14:00',
            checkOut: '2026-12-16T12:00',
            cost: 0,
        },
    ],
    days: [
        day('d1'),
        day('d2', [
            place('market', 'Christmas market', 121.5, {
                at: '18:00',
                until: '21:30',
                note: LONG,
            }),
            place('supper', 'Late supper', 121.47),
        ]),
        ...[3, 4, 5, 6, 7, 8].map((n) => day(`d${n}`)),
    ],
};

const failed = await runBoard(
    '/trips',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const byTest = (name) => page.locator(`[data-test="${name}"]`);

        await page.route('**/map-services/routes', (route) => {
            const { jobs } = route.request().postDataJSON();

            return route.fulfill({
                json: {
                    routes: Object.fromEntries(
                        jobs.map(({ key, stops }) => {
                            const legs = stops.slice(1).map((_, at) => ({
                                km: 4,
                                seconds: 40 * 60,
                                start: at,
                            }));

                            return [
                                key,
                                {
                                    km: 4 * legs.length,
                                    seconds: 2400 * legs.length,
                                    legs,
                                    line: stops.map(({ lat, lng }) => [
                                        lng,
                                        lat,
                                    ]),
                                    steps: [],
                                },
                            ];
                        }),
                    ),
                },
            });
        });

        const ref = tinker(
            `$t = App\\Models\\User::where('email', '${WHO}')->first()->trips()->make(['title' => 'Phone ${RUN}']); $t->content = App\\Support\\Maps\\TripDocument::normalize(json_decode(base64_decode('${Buffer.from(JSON.stringify(content)).toString('base64')}'), true)); $t->save(); echo $t->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Map\\Trip::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const stopsOf = (n) =>
            JSON.parse(
                tinker(
                    `echo json_encode(array_column(App\\Models\\Map\\Trip::where('ref_id', '${ref}')->first()->content['days'][${n - 1}]['stops'], 'id'));`,
                ),
            );
        const said = async (locator) =>
            (await locator.innerText()).replace(/\s+/g, ' ').trim();

        // Running, not fixed: Vue drops a press whose time is that of its handler
        await page.clock.install({ time: new Date('2026-12-09T15:00:01') });
        await page.setViewportSize({ width: 390, height: 780 });
        await open(page, `${base}/trips/${ref}`);

        const panel = byTest('map-panel');
        const rest = () => panel.getAttribute('data-rest');
        const tall = async () => (await panel.boundingBox()).height;
        const settled = () => steady(tall);

        /** Pulled by its top, as far as a finger would, and let go there. */
        const pull = async (up) => {
            await settled();
            const grip = await byTest('panel-grip').boundingBox();
            const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x, y - up / 2, { steps: 5 });
            await page.mouse.move(x, y - up, { steps: 5 });
            // Held still, so it is where it is let go that counts
            await page.waitForTimeout(120);
            await page.mouse.up();
        };

        // ------------------------------------------------ It opens at today
        await soon(
            'it opens at today, with when to leave and for what',
            async () =>
                (await said(byTest('sheet-day'))).endsWith(
                    'Today Leave 17:20 for Christmas market Walk 40 min · in 2 h 20 min',
                ) &&
                (await byTest('day-2').getAttribute('aria-pressed')) === 'true',
            () => said(byTest('sheet-day')),
        );
        await page.screenshot({ path: `${SHOTS}/trip-phone.png` });

        // ------------------------------------------------ Three heights
        const half = await settled();
        check(
            'half the page at first, the day in it and the map over it',
            (await rest()) === 'half' && half > 350 && half < 420,
            `${await rest()} ${half}`,
        );
        await pull(300);
        await soon('pulled up, nearly all of it', async () => {
            const now = await settled();

            return (await rest()) === 'full' && now > half + 80;
        });
        await page.screenshot({ path: `${SHOTS}/trip-phone-full.png` });
        await byTest('leg-focus').first().click();
        await soon(
            'a way pressed there makes room for the map it is shown on',
            async () => (await rest()) === 'half',
            rest,
        );
        await pull(-300);
        await soon(
            'pulled down, the day and what is next stay, and the days',
            async () =>
                (await rest()) === 'peek' &&
                (await settled()) < 170 &&
                (await byTest('sheet-line').isVisible()) &&
                (await byTest('day-2').isVisible()),
            async () => `${await rest()} ${await tall()}`,
        );
        await page.screenshot({ path: `${SHOTS}/trip-phone-peek.png` });
        await byTest('panel-grip').click();
        await soon(
            'a press on its bar opens it again',
            async () => (await rest()) === 'half',
            rest,
        );

        // ------------------------------------------------ By touch, on the days
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, ...at) =>
            cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: at.length ? [{ x: at[0], y: at[1] }] : [],
            });
        const swipe = async (dx, dy) => {
            await settled();
            const row = await byTest('days').boundingBox();
            const [x, y] = [row.x + row.width / 2, row.y + row.height / 2];
            await touch('touchStart', x, y);

            for (let part = 1; part <= 8; part++) {
                await touch(
                    'touchMove',
                    x + (dx * part) / 8,
                    y + (dy * part) / 8,
                );
            }

            await touch('touchEnd');
        };
        const slid = () => byTest('days').evaluate((row) => row.scrollLeft);
        await swipe(0, -250);
        await soon(
            'a finger on the days pulls the sheet up',
            async () => (await rest()) === 'full',
            rest,
        );
        await swipe(0, 250);
        await soon(
            'and down again',
            async () => (await rest()) === 'half',
            rest,
        );
        const was = await slid();
        await swipe(-150, 0);
        await soon(
            'sideways, it slides them',
            async () => (await slid()) > was + 50 && (await rest()) === 'half',
            async () => `${was} -> ${await slid()}, ${await rest()}`,
        );

        // ------------------------------------------------ Nothing is cut off
        const inside = (locator) =>
            locator.evaluateAll((all) =>
                all.every((one) => {
                    const box = one.getBoundingClientRect();

                    return (
                        box.left >= 0 && box.right <= innerWidth && box.top >= 0
                    );
                }),
            );
        check(
            'the map’s buttons are all on the page',
            (await inside(byTest('basemaps').locator('button'))) &&
                (await byTest('basemaps').locator('button').count()) === 2,
        );
        await byTest('map-options').click();
        await page.getByRole('radio', { name: 'Satellite' }).click();
        await soon(
            'the background maps and the names are behind one',
            async () =>
                (await page
                    .getByRole('radio', { name: 'Satellite' })
                    .getAttribute('aria-checked')) === 'true' &&
                (await byTest('name-language-en').isVisible()),
        );
        await page.getByRole('radio', { name: 'Map', exact: true }).click();
        await page.keyboard.press('Escape');
        await byTest('name-language-en').waitFor({ state: 'detached' });

        const note = byTest('stop').first().locator('[data-test="long-text"]');
        await note.scrollIntoViewIfNeeded();
        const noteTall = async () =>
            (await byTest('stop').first().boundingBox()).height;
        const before = await noteTall();
        await note.click();
        await soon(
            'a long note is its first lines, and the rest when pressed',
            async () => (await noteTall()) > before + 40,
        );

        // ------------------------------------------------ What a mouse would drag
        const more = byTest('stop-more');
        await more.first().scrollIntoViewIfNeeded();
        await more.first().click();
        await byTest('stop-later').click();
        await soon(
            'a stop is moved along its day from its menu',
            () => stopsOf(2).join() === 'supper,market',
        );
        await byTest('stop-later').waitFor({ state: 'detached' });
        await more.first().click();
        await byTest('stop-to-day').click();
        await page.getByRole('menuitem', { name: /10/ }).click();
        await soon(
            'or to another day',
            () =>
                stopsOf(2).join() === 'market' &&
                stopsOf(3).join() === 'supper',
            () => `${stopsOf(2)} | ${stopsOf(3)}`,
        );

        await byTest('stop-to-day').waitFor({ state: 'detached' });
        await byTest('stop-edit').first().click();
        const editor = page.getByRole('dialog');
        await editor.waitFor();
        await steady(async () => JSON.stringify(await editor.boundingBox()));
        const form = await editor.boundingBox();
        check(
            'a stop is changed in a form up from the bottom, no keyboard over it',
            form.x === 0 &&
                form.width === 390 &&
                Math.abs(form.y + form.height - 780) < 2 &&
                (await page.evaluate(
                    () => document.activeElement?.tagName !== 'INPUT',
                )),
            JSON.stringify(form),
        );
        await page.screenshot({ path: `${SHOTS}/trip-phone-stop.png` });
        await byTest('stop-done').click();
        await editor.waitFor({ state: 'detached' });

        // ------------------------------------------------ A place on the map
        await page.mouse.click(120, 330);
        await byTest('trip-place-card').waitFor();
        await soon(
            'a place pressed on the map has its card on the sheet, folded',
            async () => {
                await settled();
                const card = await byTest('trip-place-card').boundingBox();
                const under = await panel.boundingBox();

                return (
                    (await rest()) === 'peek' &&
                    card.y + card.height <= under.y &&
                    under.y - card.y - card.height < 20
                );
            },
            rest,
        );
        await page.screenshot({ path: `${SHOTS}/trip-phone-place.png` });
        await byTest('trip-place-card').getByLabel('Close').click();
        await byTest('panel-grip').click();

        // ------------------------------------------------ The whole trip
        await byTest('trip-details').click();
        await byTest('trip-title').waitFor();
        await soon(
            'its name, flights, hotels and settings are behind one button',
            async () =>
                (await byTest('trip-title').inputValue()) === `Phone ${RUN}` &&
                (await byTest('open-flights').isVisible()) &&
                (await byTest('open-hotels').isVisible()) &&
                (await byTest('open-settings').isVisible()) &&
                (await inside(byTest('trip-details-sheet'))),
        );
        await steady(async () =>
            JSON.stringify(await byTest('trip-details-sheet').boundingBox()),
        );
        await page.screenshot({ path: `${SHOTS}/trip-phone-details.png` });
        await byTest('open-settings').click();
        await byTest('start-date').waitFor();
        await page.keyboard.press('Escape');
        await byTest('start-date').waitFor({ state: 'detached' });
        await page.keyboard.press('Escape');
        await byTest('trip-title').waitFor({ state: 'detached' });

        // ------------------------------------------------ Another day
        await byTest('day-8').click();
        await soon(
            'a day further on is brought into the row, and is empty',
            async () =>
                /Nothing planned yet/.test(await said(byTest('sheet-line'))) &&
                (await inside(byTest('day-8'))),
            () => said(byTest('sheet-line')),
        );
        await byTest('day-all').click();
        await byTest('all-days').waitFor();
        await page.screenshot({ path: `${SHOTS}/trip-phone-all.png` });

        // ------------------------------------------------ On a wide screen
        await page.setViewportSize({ width: 1280, height: 800 });
        await soon(
            'on a wide screen it is the panel it was',
            async () =>
                (await byTest('trip-sheet-header').count()) === 0 &&
                (await byTest('open-settings').isVisible()) &&
                (await panel.boundingBox()).width === 400,
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
