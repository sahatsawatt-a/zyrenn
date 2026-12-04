// A trip's day, easy to follow (#221): each leg says how one goes, when to
// leave and when one is there; its ways stand side by side, with how each sits
// with a booking, and one press chooses -- what was typed in for the others
// kept to go back to. Hours before a booking are free, on a line of their own,
// and one leaves in time for it; one that can't be made says how late. So does
// the airport. The routers are stood in for, so
// the times are always the same.
import { SHOTS, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
// What the routers answer, in minutes, whichever way one goes
const ROAD = { pedestrian: 59, auto: 35, bicycle: 25 };
const METRO = {
    minutes: 47,
    ride_note: 'Line 13, 12 stops; change to Line 12',
};

// Another route, to another station
const OTHER = {
    minutes: 52,
    ride_note: 'Line 13, 9 stops; change to Line 2',
    lines: ['13', '2'],
    out: 'East Nanjing Road',
};
const metroLeg = ({ minutes, ride_note, lines = ['13', '12'], out }) => ({
    minutes,
    ride_note,
    note: ride_note,
    walk_minutes: 240,
    changes: 1,
    steps: [
        ...lines.map((id) => ({
            kind: 'ride',
            line: { id, label: `Line ${id}`, colour: '#0a7d5a' },
            towards: 'East',
            from: { id: 'a', name: 'A', local: null },
            to: { id: 'b', name: out ?? 'Tiantong Road', local: null },
            stops: 3,
            minutes: 20,
            path: [
                [121.36, 31.24],
                [121.5, 31.24],
            ],
        })),
        {
            kind: 'walk',
            minutes: 8,
            metres: 600,
            station: { id: 'b', name: out ?? 'Tiantong Road', local: null },
            exit: '6',
            to_station: false,
            line: [
                [121.5, 31.24],
                [121.5, 31.241],
            ],
        },
    ],
});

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
const content = {
    startDate: '2026-12-09',
    currency: '¥',
    fromHotel: true,
    arrival: { airport: null, at: '', clearMinutes: 60, restMinutes: 0 },
    departure: {
        airport: place('air', 'The airport', 121.8),
        at: '2026-12-10T14:00',
        earlyMinutes: 180,
    },
    stays: [
        {
            id: 'stay',
            place: place('hotel', 'The hostel', 121.36),
            checkIn: '2026-12-08T14:00',
            checkOut: '2026-12-10T12:00',
            cost: 0,
        },
    ],
    days: [
        {
            id: 'd1',
            mode: 'pedestrian',
            start: '09:00',
            stops: [
                place('market', 'Christmas market', 121.5, {
                    at: '18:00',
                    until: '21:30',
                    minutes: 120,
                }),
                place('supper', 'Late supper', 121.47, { at: '20:30' }),
            ],
            legs: {
                'hotel>market': {
                    mode: 'taxi',
                    minutes: 55,
                    cost: 90,
                    note: 'DiDi from the door',
                },
            },
        },
        {
            id: 'd2',
            mode: 'pedestrian',
            start: '09:00',
            stops: [],
            legs: {},
        },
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
                        jobs.map(({ key, costing, stops }) => {
                            const legs = stops.slice(1).map((_, at) => ({
                                km: 5,
                                seconds: ROAD[costing] * 60,
                                start: at,
                            }));

                            return [
                                key,
                                {
                                    km: 5 * legs.length,
                                    seconds: ROAD[costing] * 60 * legs.length,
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
        await page.route('**/map-services/metro/route', (route) =>
            route.fulfill({
                json: {
                    state: 'ready',
                    minutes: METRO.minutes,
                    walk_minutes: 240,
                    legs: [metroLeg(METRO)],
                    // Asked for when ways are compared, not for the map
                    ...(route.request().postDataJSON().choices
                        ? { choices: [metroLeg(METRO), metroLeg(OTHER)] }
                        : {}),
                },
            }),
        );

        const ref = tinker(
            `$t = App\\Models\\User::where('email', '${WHO}')->first()->trips()->make(['title' => 'Ways ${RUN}']); $t->content = App\\Support\\Maps\\TripDocument::normalize(json_decode(base64_decode('${Buffer.from(JSON.stringify(content)).toString('base64')}'), true)); $t->save(); echo $t->ref_id;`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Map\\Trip::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );
        const kept = (what) =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Map\\Trip::where('ref_id', '${ref}')->first()->content${what});`,
                ),
            );
        const said = async (locator) =>
            (await locator.innerText()).replace(/\s+/g, ' ').trim();

        await open(page, `${base}/trips/${ref}`);
        const leg = byTest('leg').first();
        const market = byTest('stop').first();
        const supper = byTest('stop').nth(1);
        await supper.locator('[data-test="gap-by"]').waitFor();

        // ------------------------------------------------ How, when, and the gap
        check(
            'a leg says how one goes, when to leave and when one is there',
            (await said(leg.locator('[data-test="leg-way"]'))) ===
                'Taxi 55 min ¥90' &&
                (await said(leg.locator('[data-test="leg-times"]'))) ===
                    'leave 17:05 → there 18:00',
            await said(leg),
        );
        check(
            'the hours before a booking are free, and one leaves in time for it',
            (await said(byTest('free-row'))) ===
                '09:00 17:05 8 h 5 min free then go to Christmas market' &&
                (await said(market.locator('[data-test="gap"]'))) ===
                    'On time Booked 18:00–21:30 · there at 18:00',
            `${await said(byTest('free-row'))} | ${await said(market.locator('[data-test="gap"]'))}`,
        );
        await page.screenshot({ path: `${SHOTS}/trip-free.png` });
        check(
            'one that can’t be made says how late',
            (await said(supper.locator('[data-test="gap"]'))) ===
                '29 min late Booked for 20:30 · there at 20:59 Leave by 19:31 to be on time',
            await said(supper.locator('[data-test="gap"]')),
        );

        // ------------------------------------------------ Side by side
        await byTest('leg-ways').nth(1).click();
        await byTest('way-metro').first().waitFor();
        const ways = () =>
            byTest('leg-ways-list')
                .getByRole('radio')
                .evaluateAll((all) =>
                    all.map((one) => one.innerText.replace(/\s+/g, ' ').trim()),
                );
        check(
            'its ways stand side by side, the quickest first, each with when it is there',
            JSON.stringify((await ways()).map((way) => way.slice(0, 24))) ===
                JSON.stringify(
                    [
                        'Taxi 40 min there 20:40 Quickest',
                        'Metro 47 min there 20:47 8 min on foot',
                        'Metro 52 min there 20:52 8 min on foot',
                        'Walk 59 min there 20:59 5',
                    ].map((way) => way.slice(0, 24)),
                ),
            JSON.stringify(await ways()),
        );
        check(
            'and how late each would be for the booking',
            /10 min late/.test((await ways())[0]) &&
                /17 min late/.test((await ways())[1]),
            JSON.stringify(await ways()),
        );
        check(
            'the one the day goes by is marked',
            (await byTest('way-walk').getAttribute('aria-checked')) === 'true',
        );

        // ------------------------------------------------ One press chooses
        await byTest('way-taxi').click();
        await soon(
            'one press and the day goes by it, the times after it too',
            async () =>
                (await said(byTest('leg-way').nth(1))).startsWith(
                    'Taxi 40 min',
                ) &&
                (await said(supper.locator('[data-test="gap-by"]'))) ===
                    '10 min late',
            () => said(supper),
        );
        await byTest('way-walk').click();
        await soon('the day’s own way again leaves nothing typed in', () => {
            const legs = kept("['days'][0]['legs']");

            return !('market>supper' in legs) && 'hotel>market' in legs;
        });
        await byTest('leg-ways').nth(1).click();

        // ------------------------------------------------ What was typed in stays
        await byTest('leg-ways').first().click();
        await byTest('way-metro').first().waitFor();
        check(
            'for a booking hours on, each way says when to leave by it',
            (await ways())[0].startsWith('Metro 47 min leave 17:13 ') &&
                (await ways()).some((way) =>
                    way.startsWith('Taxi 55 min leave 17:05 '),
                ),
            JSON.stringify(await ways()),
        );
        const metros = () =>
            byTest('way-lines').evaluateAll((all) =>
                all.map((one) => one.innerText.replace(/\s+/g, ' ').trim()),
            );
        check(
            'each metro route is there, with its lines and where one gets out',
            JSON.stringify(await metros()) ===
                JSON.stringify([
                    '13 12 to Tiantong Road, exit 6',
                    '13 2 to East Nanjing Road, exit 6',
                ]),
            JSON.stringify(await metros()),
        );
        await byTest('way-metro').nth(1).click();
        await soon(
            'the other route chosen, the leg goes by it',
            async () =>
                (await said(byTest('leg-way').first())) === 'Metro 52 min' &&
                (await byTest('way-metro')
                    .nth(1)
                    .getAttribute('aria-checked')) === 'true' &&
                (await byTest('way-metro')
                    .first()
                    .getAttribute('aria-checked')) === 'false',
            () => said(leg),
        );
        await byTest('way-metro').first().click();
        await soon(
            'another way chosen, the fare and note of the first are kept',
            () => {
                const way = kept("['days'][0]['legs']")['hotel>market'];

                return (
                    way.mode === 'metro' &&
                    way.note === METRO.ride_note &&
                    // The route before it too, and the taxi typed in
                    way.others?.[0]?.note === OTHER.ride_note &&
                    way.others[1]?.cost === 90 &&
                    way.others[1].note === 'DiDi from the door'
                );
            },
            () => JSON.stringify(kept("['days'][0]['legs']")),
            { timeout: 15000 },
        );
        await page.screenshot({ path: `${SHOTS}/trip-ways.png` });
        await byTest('way-taxi').click();
        await soon(
            'to go back to with one press',
            async () =>
                (await said(byTest('leg-way').first())) === 'Taxi 55 min ¥90',
            () => said(leg),
        );
        await byTest('leg-ways').first().click();

        // ------------------------------------------------ A booking that is a while
        await supper.locator('[data-test="stop-edit"]').click();
        await byTest('stop-until').fill('22:00');
        await byTest('stop-until').dispatchEvent('change');
        await byTest('stop-done').click();
        await soon(
            'given an end, a booking come to before it is in time',
            async () =>
                (await said(supper.locator('[data-test="gap"]'))) ===
                'In time, 1 h 1 min left Booked 20:30–22:00 · there at 20:59',
            () => said(supper.locator('[data-test="gap"]')),
        );

        // ------------------------------------------------ The airport
        await byTest('day-2').click();
        const airport = byTest('airport-row');
        await airport.locator('[data-test="gap-by"]').waitFor();
        check(
            'before a flight too: free until it is time to leave for it',
            (await said(airport.locator('[data-test="gap"]'))) ===
                'On time Be there by 11:00 · there at 11:00 Leave by 10:20 at the latest' &&
                (await said(byTest('free-row'))) ===
                    '09:00 10:20 1 h 20 min free then go to The airport',
            `${await said(byTest('free-row'))} | ${await said(airport.locator('[data-test="gap"]'))}`,
        );

        // ------------------------------------------------ On a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await byTest('day-1').click();
        await byTest('free-row').waitFor();
        await byTest('free-row').evaluate((row) =>
            row.scrollIntoView({ block: 'center' }),
        );
        await page.screenshot({ path: `${SHOTS}/trip-free-phone.png` });
        await byTest('leg-ways').first().click();
        await byTest('way-metro').first().waitFor();
        const fits = () =>
            byTest('leg-ways-list').evaluate((list) => {
                const box = list.getBoundingClientRect();

                return (
                    box.left >= 0 &&
                    box.right <= innerWidth &&
                    list.scrollWidth <= list.clientWidth &&
                    // Easy to press: as tall as a thumb
                    [...list.querySelectorAll('[role="radio"]')].every(
                        (way) => way.getBoundingClientRect().height >= 40,
                    )
                );
            });
        await until(fits).catch(() => {});
        check('on a phone the ways fit, each easy to press', await fits());
        await byTest('leg-ways-list').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/trip-ways-phone.png` });
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
