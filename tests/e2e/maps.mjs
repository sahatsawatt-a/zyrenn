// Maps (/maps) and Trips (/trips): search, save and find a place again,
// directions, Google's details -- then a trip: the landing day and its ride
// in, a leg typed in, hours typed in, the quickest order, a stop dragged, a
// place added from the map, saving, and someone else's save arriving first --
// and a table with a Location column, seen on a map.
//
// It asks Photon, Valhalla and OpenFreeMap through the app (and SerpAPI when
// SERPAPI_KEY is set), so it needs the internet -- which is why it is not
// part of `npm run test:e2e`.
//
//     node tests/e2e/maps.mjs
import {
    openBoard,
    removeAt,
    SHOTS,
    tinker,
    open,
    reopen,
    saved as pageSaved,
    slash,
    until,
} from './harness.mjs';

const app = await openBoard('/maps', { canvas: false });
const { page, check, afterwards } = app;
const byTest = (id) => page.locator(`[data-test="${id}"]`);

// DEBUG=1: where a page error came from, and when each route came back
if (process.env.DEBUG) {
    const began = Date.now();
    page.on('pageerror', (error) =>
        console.log(
            'pageerror',
            error.stack?.split('\n').slice(0, 10).join('\n'),
        ),
    );
    page.on('response', async (response) => {
        if (/map-services\/(route|quickest)/.test(response.url())) {
            const answer = await response.json().catch(() => null);
            console.log(
                `+${((Date.now() - began) / 1000).toFixed(1)}s ${response.url().split('/').pop()} ${response.status()} ${page.url().split('/').slice(-2).join('/')}`,
                JSON.stringify(
                    Object.fromEntries(
                        Object.entries(answer?.routes ?? {}).map(
                            ([key, route]) => [key, route.error ?? route.km],
                        ),
                    ),
                ),
            );
        }
    });
    page.on('console', (message) => {
        if (message.type() === 'error') {
            console.log('console.error', message.text(), message.args().length);
        }
    });
}
const base = new URL(page.url()).origin;
const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

// Each run starts with no saved places, and leaves none behind
const clearPlaces = () => tinker(`${me}->placeLists()->delete(); echo 'ok';`);
clearPlaces();
afterwards(clearPlaces);

/** Sends a request as the page would: same cookies, its CSRF token. */
const request = (path, method, body) =>
    page.evaluate(
        async ({ path, method, body }) => {
            const token = decodeURIComponent(
                document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
            );
            const response = await fetch(path, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': token,
                },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });

            const json = await response.json().catch(() => null);

            return { status: response.status, url: response.url, json };
        },
        { path, method, body },
    );

try {
    // ---- the map ----

    await open(page, `${base}/maps`);
    const mapReady = () =>
        page.waitForFunction(
            () =>
                window.__maps?.map()?.loaded() &&
                window.__maps.map().getLayer('saved-points'),
            null,
            { timeout: 30000 },
        );
    await mapReady();
    const box = await byTest('maps-map').boundingBox();
    check(
        'the map fills the page',
        box.height > 400,
        `${Math.round(box.width)}×${Math.round(box.height)}`,
    );

    // ---- measuring: two clicks 200 px apart, read against the map's own scale ----
    await byTest('map-measure').click();
    await byTest('map-measure-panel').waitFor();
    // MapLibre's ground resolution at the map's middle, in metres a pixel
    const metresPerPixel = await page.evaluate(() => {
        const made = window.__maps.map();

        return (
            (78271.517 * Math.cos((made.getCenter().lat * Math.PI) / 180)) /
            2 ** made.getZoom()
        );
    });
    const middle = {
        x: box.x + box.width * 0.6,
        y: box.y + box.height * 0.5,
    };
    await page.mouse.click(middle.x - 100, middle.y);
    await page.mouse.click(middle.x + 100, middle.y);
    const measured = async () => {
        const text = await byTest('map-measure-total').innerText();
        const [, number, unit] = /([\d,.]+)\s*(km|mi|ft|m)/.exec(text) ?? [];
        const metres = { km: 1000, mi: 1609.344, ft: 0.3048, m: 1 };

        return Number((number ?? '0').replace(/,/g, '')) * (metres[unit] ?? 1);
    };
    const expected = 200 * metresPerPixel;
    const close = async () =>
        Math.abs((await measured()) - expected) < 0.02 * expected;
    await until(close).catch(() => {});
    check(
        'two clicks 200 px apart measure 200 px of the map’s own scale, within 2%',
        await close(),
        `${await byTest('map-measure-total').innerText()} vs ${expected.toFixed(0)} m`,
    );
    check(
        'and the clicks put points down rather than opening places',
        (await byTest('map-measure-panel').innerText()).includes('2 points'),
    );
    // In miles, the same length
    await byTest('map-measure-mi').click();
    const measuredInMiles = async () =>
        (await byTest('map-measure-total').innerText()).endsWith(' mi') &&
        (await close());
    await until(measuredInMiles).catch(() => {});
    check(
        'in miles, the same length to within 2%',
        await measuredInMiles(),
        `${await byTest('map-measure-total').innerText()} vs ${(expected / 1609.344).toFixed(2)} mi`,
    );
    await page.screenshot({ path: `${SHOTS}/maps-measure-miles.png` });
    await byTest('map-measure-km').click();
    await page.screenshot({ path: `${SHOTS}/maps-measure.png` });

    // A third point makes a shape: its area, a right triangle 200 px a side,
    // read against the same scale (half of 200 × 200 px), then back to a line
    await page.mouse.click(middle.x + 100, middle.y + 200);
    await byTest('map-measure-area').click();
    const squareMetres = async () => {
        const text = await byTest('map-measure-total').innerText();
        const [, number, unit] = /([\d,.]+)\s*(km²|ha|m²)/.exec(text) ?? [];
        const size = { 'km²': 1e6, ha: 1e4, 'm²': 1 };

        return Number((number ?? '0').replace(/,/g, '')) * (size[unit] ?? 0);
    };
    const triangle = 0.5 * (200 * metresPerPixel) ** 2;
    const areaClose = async () =>
        Math.abs((await squareMetres()) - triangle) < 0.03 * triangle;
    await until(areaClose).catch(() => {});
    check(
        'three points go round a shape: its area, to within 3% of the map’s scale',
        await areaClose(),
        `${await byTest('map-measure-total').innerText()} vs ${Math.round(triangle)} m²`,
    );
    check(
        'with the way round it beside',
        /3 points · around/.test(await byTest('map-measure-panel').innerText()),
        await byTest('map-measure-panel').innerText(),
    );
    const panelFits = await byTest('map-measure-panel').evaluate((panel) => {
        const box = panel.getBoundingClientRect();

        return [...panel.querySelectorAll('button')].every((button) => {
            const it = button.getBoundingClientRect();

            return it.right <= box.right + 0.5 && it.left >= box.left - 0.5;
        });
    });
    check('and every button stays inside the ruler’s panel', panelFits);
    await page.screenshot({ path: `${SHOTS}/maps-measure-area.png` });
    await byTest('map-measure-area').click();
    await byTest('map-measure-undo').click();
    await until(close).catch(() => {});
    await byTest('map-measure-undo').click();
    const zero = async () =>
        (await byTest('map-measure-total').innerText()) === '0 m';
    await until(zero).catch(() => {});
    check(
        'a point taken back leaves the first, and nothing measured',
        await zero(),
    );
    await page.keyboard.press('Escape');
    const folded = async () =>
        (await byTest('map-measure').isVisible()) &&
        !(await byTest('map-measure-panel').count());
    await until(folded).catch(() => {});
    check('Esc stops measuring, folded back to its button', await folded());

    // Search through our server, then save -- the first save makes a list
    const search = byTest('map-panel').locator('[data-test="place-search"]');
    await search.fill('Central World Bangkok');
    await byTest('place-suggestions').locator('li').first().waitFor();
    await page.waitForTimeout(500);
    await search.press('Enter');
    await byTest('place-card').waitFor();
    check(
        'a suggestion opens its card',
        /central\s*world/i.test(
            await byTest('place-card').locator('h2').innerText(),
        ),
    );

    // AMap, the map that works in mainland China, on the place's own spot
    const amap = new URL(
        await byTest('place-card')
            .locator('[data-test="place-amap"]')
            .getAttribute('href'),
    );
    check(
        'the card opens the place in AMap, at its spot',
        amap.hostname === 'uri.amap.com' &&
            amap.searchParams.get('coordinate') === 'wgs84' &&
            /^1\d\d\.\d+,\d+\.\d+$/.test(amap.searchParams.get('position')),
        amap.href,
    );

    // Place names in a language chosen once, kept on the device: the map's
    // labels read Thai where a place has it, else English
    const labelOf = () =>
        page.evaluate(() => {
            const map = window.__maps.map();
            const id = map
                .getLayersOrder()
                .find((one) => one.startsWith('poi'));

            return JSON.stringify(map.getLayoutProperty(id, 'text-field'));
        });
    const language = async (id) => {
        await byTest('name-language').click();
        await byTest(`name-language-${id}`).click();
    };
    await language('th');
    check(
        'labels can be read in Thai, else English',
        (await until(async () =>
            /"name:th".*"name:en"/.test(await labelOf()),
        ).catch(() => false)) === true,
        await labelOf(),
    );
    await language('both');
    check(
        '"Both" puts the map’s own labels back',
        (await until(async () => /name:nonlatin/.test(await labelOf())).catch(
            () => false,
        )) === true,
    );

    await byTest('save-place').click();
    await page.getByRole('menuitem', { name: 'Saved' }).click();
    await byTest('saved-in').waitFor({ timeout: 10000 });
    const saved = () =>
        page.evaluate(() =>
            window.__maps.store.places.value.map((place) => place.name),
        );
    check(
        'saving keeps it, in a list made for it',
        (await saved()).length === 1,
        (await saved()).join(),
    );

    // Google's details, kept on the saved place
    if ((await byTest('look-up').count()) === 1) {
        await byTest('look-up').click();
        await page
            .waitForFunction(
                () =>
                    !/Asking Google/.test(
                        document.querySelector('[data-test="place-info"]')
                            ?.innerText ?? '',
                    ),
                null,
                { timeout: 30000 },
            )
            .catch(() => {});
        const info = await byTest('place-info').innerText();

        if (/SERPAPI_KEY is not set/.test(info)) {
            app.results.push('SKIP  Google details: SERPAPI_KEY is not set');
        } else {
            check(
                'Google’s rating and hours show on the card',
                (await byTest('rating').count()) === 1 &&
                    (await byTest('hours').count()) === 1,
            );
        }
    }

    await page.screenshot({ path: `${SHOTS}/maps-explore-card.png` });

    // A click on empty ground: what is there, asked through our server
    await page.locator('[aria-label="Close"]').first().click();
    await page.mouse.click(box.x + box.width * 0.75, box.y + box.height * 0.75);
    await byTest('place-card').waitFor();
    await page
        .waitForFunction(
            () =>
                document
                    .querySelector('[data-test="place-card"]')
                    ?.innerText.includes('Address'),
            null,
            { timeout: 15000 },
        )
        .catch(() => {});
    check(
        'a click on the map looks up what is there',
        /Address/.test(await byTest('place-card').innerText()),
    );

    // Directions to it, from a second click
    await byTest('directions-to').click();
    await byTest('directions').waitFor();
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.4);
    await byTest('route-summary')
        .waitFor({ timeout: 45000 })
        .catch(() => {});
    const summary = (await byTest('route-summary').count())
        ? await byTest('route-summary').innerText()
        : `(no route: ${(await byTest('directions').innerText()).replace(/\n/g, ' | ').slice(0, 240)})`;
    check(
        'a route is found and timed',
        /^\d+ (min|h)/.test(summary),
        summary.replace('\n', ' · '),
    );
    await page.screenshot({ path: `${SHOTS}/maps-explore-route.png` });

    // A person's own way of reading distances
    const inKm = await byTest('distance-unit').innerText();
    await byTest('distance-unit').click();
    await until(async () =>
        /\d (mi|ft)$/.test(await byTest('distance-unit').innerText()),
    );
    const inMiles = await byTest('distance-unit').innerText();
    const asKm = /([\d.]+) (km|m)$/.exec(inKm);
    const asMiles = /([\d.]+) (mi|ft)$/.exec(inMiles);
    const metres = Number(asKm[1]) * (asKm[2] === 'km' ? 1000 : 1);
    const fromMiles =
        Number(asMiles[1]) * (asMiles[2] === 'mi' ? 1609.344 : 0.3048);
    check(
        'and it is the same distance, within rounding',
        Math.abs(metres - fromMiles) <= Math.max(metres * 0.1, 100),
        `${inKm} = ${inMiles}`,
    );
    await byTest('distance-unit').click();
    await until(
        async () => (await byTest('distance-unit').innerText()) === inKm,
    );
    check(
        'and back to kilometres',
        (await byTest('distance-unit').innerText()) === inKm,
    );

    // A stop on the way: asked for through it, in order, and longer for it
    const metresOf = (text) => {
        const shown = /([\d.,]+) (km|m)$/.exec(text.trim());

        return shown
            ? Number(shown[1].replace(/,/g, '')) *
                  (shown[2] === 'km' ? 1000 : 1)
            : 0;
    };
    const direct = metresOf(await byTest('distance-unit').innerText());
    await byTest('add-stop').click();
    const [through] = await Promise.all([
        page.waitForRequest(
            (request) =>
                request.url().endsWith('/map-services/route') &&
                request.method() === 'POST' &&
                request.postDataJSON().stops.length === 3,
            { timeout: 15000 },
        ),
        page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.7),
    ]);
    await until(
        async () =>
            metresOf(await byTest('distance-unit').innerText()) !== direct,
        { timeout: 45000 },
    ).catch(() => {});
    const viaWay = metresOf(await byTest('distance-unit').innerText());
    check(
        'a stop on the way is a third place the way goes through, in the middle',
        through.postDataJSON().stops.length === 3 && viaWay > direct,
        `${direct} m direct, ${viaWay} m through the stop`,
    );
    await page.screenshot({ path: `${SHOTS}/maps-via.png` });
    const [without] = await Promise.all([
        page.waitForRequest(
            (request) =>
                request.url().endsWith('/map-services/route') &&
                request.method() === 'POST',
            { timeout: 15000 },
        ),
        byTest('via-remove-0').click(),
    ]);
    check(
        'taken away, the way goes straight again',
        without.postDataJSON().stops.length === 2,
        String(without.postDataJSON().stops.length),
    );
    await until(
        async () =>
            metresOf(await byTest('distance-unit').innerText()) === direct,
        { timeout: 45000 },
    ).catch(() => {});

    // Kept off tolls: the way is asked again, saying so, and still comes back
    await byTest('avoid').locator('summary').click();
    const [asked] = await Promise.all([
        page.waitForRequest(
            (request) =>
                request.url().endsWith('/map-services/route') &&
                request.method() === 'POST',
            { timeout: 15000 },
        ),
        byTest('avoid-tolls').click(),
    ]);
    check(
        'a way kept off tolls is asked for as such',
        JSON.stringify(asked.postDataJSON().avoid) === '["tolls"]',
        JSON.stringify(asked.postDataJSON().avoid),
    );
    await until(async () =>
        /^\d+ (min|h)/.test(
            (await byTest('route-summary').count())
                ? await byTest('route-summary').innerText()
                : '',
        ),
    );
    check(
        'and a way comes back',
        /^\d+ (min|h)/.test(await byTest('route-summary').innerText()),
        (await byTest('route-summary').innerText()).replace('\n', ' · '),
    );
    await byTest('avoid-tolls').click();
    await page.evaluate(() => localStorage.removeItem('zyrenn.maps.avoid'));
    await page.locator('[aria-label="Close directions"]').click();
    await page
        .locator('[aria-label="Close"]')
        .first()
        .click()
        .catch(() => {});

    // A hidden list is off the map
    const drawn = () =>
        page.evaluate(
            async () =>
                (await window.__maps.map().getSource('saved').getData())
                    .features.length,
        );
    await byTest('toggle-Saved').click();
    await page.waitForTimeout(300);
    check('hiding a list takes its places off the map', (await drawn()) === 0);
    await byTest('toggle-Saved').click();

    // A list's icon and colour, chosen from the shared picker
    await byTest('places').locator('[data-test="icon-picker"]').first().click();
    await byTest('color-#f97316').click();
    await byTest('icon-coffee').click();
    await page.waitForTimeout(500);
    const listStyle = () =>
        page.evaluate(() => {
            const [list] = window.__maps.store.lists.value;

            return `${list.icon} ${list.color}`;
        });
    const dotColour = () =>
        page.evaluate(
            async () =>
                (await window.__maps.map().getSource('saved').getData())
                    .features[0]?.properties.color,
        );
    check(
        'a list takes the icon and colour picked, and its dots follow',
        (await listStyle()) === 'coffee #f97316' &&
            (await dotColour()) === '#f97316',
        `${await listStyle()}, dot ${await dotColour()}`,
    );
    await page.screenshot({ path: `${SHOTS}/maps-list-icon.png` });

    // And it is all still there after a reload -- the street map first, even
    // in dark mode
    const appearance = (value) =>
        page.evaluate((value) => {
            localStorage.setItem('appearance', value);
            document.cookie = `appearance=${value};path=/`;
        }, value);
    await appearance('dark');
    afterwards(() => appearance('system').catch(() => {}));
    await reopen(page);
    await mapReady();
    check(
        'saved places come back from the server',
        (await saved()).length === 1 && (await drawn()) === 1,
    );
    check(
        'a list’s icon and colour are kept',
        (await listStyle()) === 'coffee #f97316',
    );
    check(
        'the map starts on the street map',
        (
            await byTest('basemaps')
                .getByRole('button', { name: 'Map', exact: true })
                .getAttribute('class')
        ).includes('bg-primary'),
    );

    // ---- a trip ----

    const day = (n, mode, start, stops) => ({
        id: `d${n}`,
        mode,
        start,
        stops,
        legs: {},
    });
    const stop = (id, name, lat, lng, minutes, cost = 0) => ({
        id,
        name,
        address: '',
        kind: 'tourism/attraction',
        lat,
        lng,
        minutes,
        cost,
        note: '',
    });
    const pvg = {
        ...stop(
            'pvg',
            'Shanghai Pudong International Airport',
            31.1434,
            121.8052,
            0,
        ),
        kind: 'aeroway/aerodrome',
    };
    const created = await request('/trips', 'POST', {
        title: 'Shanghai',
        content: {
            startDate: '2026-11-13',
            currency: '¥',
            fromHotel: true,
            arrival: {
                airport: pvg,
                at: '2026-11-13T08:30',
                clearMinutes: 60,
                restMinutes: 120,
            },
            departure: {
                airport: { ...pvg, id: 'pvg2' },
                at: '2026-11-15T21:30',
                earlyMinutes: 180,
            },
            stays: [
                {
                    id: 'h1',
                    place: {
                        ...stop(
                            'hotel',
                            "Hotel near People's Square",
                            31.2323,
                            121.4737,
                            0,
                        ),
                        kind: 'tourism/hotel',
                    },
                    checkIn: '2026-11-13T14:00',
                    checkOut: '2026-11-15T12:00',
                },
            ],
            days: [
                day(1, 'pedestrian', '09:30', [
                    stop('bund', 'The Bund', 31.239, 121.4876, 90),
                    stop('yu', 'Yu Garden', 31.2272, 121.4921, 120, 40),
                    stop(
                        'nanjing',
                        'Nanjing Road Pedestrian Street',
                        31.2349,
                        121.4747,
                        90,
                    ),
                ]),
                day(2, 'auto', '08:00', [
                    stop(
                        'disney',
                        'Shanghai Disneyland',
                        31.144,
                        121.657,
                        600,
                        599,
                    ),
                ]),
                day(3, 'pedestrian', '10:00', [
                    stop(
                        'pearl',
                        'Oriental Pearl Tower',
                        31.2397,
                        121.4998,
                        90,
                        199,
                    ),
                    stop('tianzifang', 'Tianzifang', 31.2083, 121.4687, 90),
                    stop('tower', 'Shanghai Tower', 31.2335, 121.5055, 90, 180),
                    stop('jingan', "Jing'an Temple", 31.2236, 121.4456, 60, 50),
                ]),
            ],
        },
    });
    const tripPath = new URL(created.url).pathname;
    check(
        'a trip can be started with a plan',
        /^\/trips\/\w+$/.test(tripPath),
        tripPath,
    );
    afterwards(() => removeAt(page, tripPath));

    await open(page, `${base}${tripPath}`);
    // The trip's own lines and stops drawn: not every street tile under them,
    // which comes from OpenFreeMap and can take a while for a dense city
    // (a 234 KB tile of central Shanghai hung 14 s once), the suite's
    // business being the trip, not the base map
    const tripReady = () =>
        page.waitForFunction(
            () => {
                const made = window.__trip?.map();

                return (
                    !!made?.getSource('trip-stops') &&
                    !!made.getSource('trip-lines') &&
                    made.isSourceLoaded('trip-stops') &&
                    made.isSourceLoaded('trip-lines')
                );
            },
            null,
            { timeout: 30000 },
        );
    await tripReady();
    const timed = () =>
        page
            .waitForFunction(
                () => {
                    const legs = [
                        ...document.querySelectorAll('[data-test="leg"]'),
                    ];

                    return (
                        legs.length &&
                        legs.every((leg) => /min|h /.test(leg.innerText))
                    );
                },
                null,
                { timeout: 40000 },
            )
            .catch(() => {});

    await byTest('day-1').click();
    await timed();
    // The day's routes are in -- the car ride from the airport among them
    await page
        .waitForFunction(
            async () =>
                /Taxi/.test(
                    document.querySelector('[data-test="timeline"]')
                        ?.innerText ?? '',
                ) &&
                (await window.__trip.map().getSource('trip-lines').getData())
                    .features.length >= 5,
            null,
            { timeout: 60000, polling: 500 },
        )
        .catch(() => {});
    const landing = await byTest('timeline').innerText();
    check(
        'day 1 lands, rides in by car, checks in and rests',
        /Land at Shanghai Pudong/.test(landing) &&
            /Taxi/.test(landing) &&
            /Check in at Hotel near People's Square/.test(landing) &&
            /Rest after the flight/.test(landing),
    );
    check(
        'getting there before check-in is flagged',
        /leave the bags/.test(
            await byTest('warnings')
                .innerText()
                .catch(() => ''),
        ),
    );
    const onMap = await page.evaluate(async () => {
        const map = window.__trip.map();

        return {
            stops: (await map.getSource('trip-stops').getData()).features
                .length,
            lines: (
                await map.getSource('trip-lines').getData()
            ).features.filter((line) => !line.properties.inside).length,
            // Each leg is drawn on its own
            legs: window.__trip.plan.trip.days.flatMap((day) =>
                window.__trip.plan
                    .timelineOf(day.id)
                    .rows.filter((row) => row.kind === 'leg'),
            ).length,
        };
    });
    check(
        'the map numbers every stop and draws each day’s way and the airport rides',
        onMap.stops === 8 && onMap.lines === onMap.legs,
        JSON.stringify(onMap),
    );
    await page.screenshot({ path: `${SHOTS}/trip-day1.png` });

    // A leg typed in: Metro, 20 minutes, ¥4
    const costNow = async () =>
        Number(
            (await byTest('trip-cost').innerText()).replace(/[^\d.]/g, ''),
        ) || 0;
    const before = await costNow();
    const leg = byTest('leg').nth(1);
    await leg.hover();
    await leg.locator('[data-test="leg-edit"]').click();
    await byTest('leg-mode-metro').click();
    await byTest('leg-minutes').fill('20');
    await byTest('leg-cost').fill('4');
    await byTest('leg-note').fill('Line 2');
    await byTest('leg-save').click();
    const typed = (await leg.innerText().catch(() => '')).replace(/\s+/g, ' ');
    check(
        'a leg can be typed in -- Metro, minutes, fare and line',
        /Metro 20 min ¥4 .*Line 2/.test(typed),
        typed,
    );
    check(
        'its fare counts toward the trip',
        (await costNow()) - before === 4,
        `${before} → ${await costNow()}`,
    );

    // Hours typed in, used like Google's: the first sight shut that Friday
    await byTest('stop').first().locator('[data-test="stop-edit"]').click();
    await byTest('hours-input').fill('Closed');
    await byTest('stop-done').click();
    check(
        'hours typed in raise a warning',
        /closed on Fridays/.test(
            await byTest('warnings')
                .innerText()
                .catch(() => ''),
        ),
    );

    // Dragging the last sight to the top
    const names = () =>
        byTest('stop').locator('button.font-medium').allInnerTexts();
    const order = await names();
    // Held by its times, as a person would: the middle of the row is the
    // button that opens the stop's settings
    await byTest('stop')
        .nth(2)
        .dragTo(byTest('stop').nth(0), {
            sourcePosition: { x: 12, y: 10 },
            targetPosition: { x: 12, y: 10 },
        });
    await page.waitForTimeout(300);
    check(
        'dragging a stop reorders the day',
        (await names())[0] === order[2],
        (await names()).join(' → '),
    );

    // A stop set for a time: the day waits for it, or says it is late
    const third = byTest('stop').nth(2);
    const arriveOf = async () =>
        (await third.locator('span.w-11').innerText()).split('\n')[0].trim();
    const lineOf = async () =>
        (await third.locator('[data-test="gap"]').count())
            ? await third.locator('[data-test="gap"]').innerText()
            : '';
    const setFor = async (time) => {
        await third.locator('[data-test="stop-edit"]').click();
        await byTest('stop-at').fill(time);
        await byTest('stop-at').dispatchEvent('change');
        await byTest('stop-done').click();
    };
    const waitsFor = async (name, holds) => {
        await until(holds, { timeout: 10000 }).catch(() => {});
        check(
            name,
            await holds(),
            `${await arriveOf()} | ${await lineOf()} (was ${usual}, ${JSON.stringify(await names())})`,
        );
    };
    // Its time read once the day's ways have come back from the router
    let routing = 0;
    let lastRoute = Date.now();
    const isRoute = (request) => request.url().includes('/map-services/route');
    page.on('request', (request) => {
        if (isRoute(request)) {
            routing++;
            lastRoute = Date.now();
        }
    });
    for (const done of ['requestfinished', 'requestfailed']) {
        page.on(done, (request) => {
            if (isRoute(request)) {
                routing = Math.max(0, routing - 1);
                lastRoute = Date.now();
            }
        });
    }
    // (the drag above asked for its routes before they were listened for)
    const wayBack = () =>
        until(
            async () =>
                routing === 0 &&
                Date.now() - lastRoute > 1500 &&
                (await page.evaluate(() =>
                    Object.values(window.__trip.plan.routes).every(
                        (route) => !route.loading,
                    ),
                )),
            { timeout: 30000 },
        ).catch(() => {});
    await wayBack();
    const usual = await arriveOf();
    await setFor('23:00');
    await waitsFor(
        'a stop set for a time starts then, the hours before it free',
        async () =>
            (await arriveOf()) === '23:00' &&
            /On time\s+Booked for 23:00/.test(await lineOf()) &&
            (await byTest('free-row').count()) === 1,
    );
    await setFor('00:30');
    await waitsFor(
        'set for a time it can’t be reached by, it says so',
        async () => /late\s+Booked for 00:30/.test(await lineOf()),
    );
    await setFor('');
    await wayBack();
    await waitsFor(
        'and taken off, the day runs as before',
        async () => (await arriveOf()) === usual,
    );

    // Day 3 zig-zags across the river: the quickest order walks less
    await byTest('day-3').click();
    await timed();
    const routed = (n) =>
        page.evaluate(
            (n) =>
                window.__trip.plan.routes[
                    window.__trip.plan.trip.days[n - 1].id
                ]?.route?.seconds ?? 0,
            n,
        );
    const zigzag = await routed(3);
    await byTest('quickest').click();
    await page
        .waitForFunction(
            (before) => {
                const plan = window.__trip.plan;
                const seconds =
                    plan.routes[plan.trip.days[2].id]?.route?.seconds;

                return seconds && seconds !== before;
            },
            zigzag,
            { timeout: 40000 },
        )
        .catch(() => {});
    check(
        'the quickest order walks less',
        (await routed(3)) < zigzag,
        `${Math.round(zigzag / 60)} → ${Math.round((await routed(3)) / 60)} min`,
    );
    check(
        'the last day ends at the airport for the flight',
        /flight 21:30 -- be there by 18:30/.test(
            await byTest('timeline').innerText(),
        ),
    );

    // A place clicked on the map goes into the day
    const tripBox = await byTest('trip-map').boundingBox();
    const stopsOnDay3 = await page.evaluate(
        () => window.__trip.plan.trip.days[2].stops.length,
    );
    await page.mouse.click(
        tripBox.x + tripBox.width * 0.85,
        tripBox.y + tripBox.height * 0.15,
    );
    await byTest('trip-place-card').waitFor();
    await byTest('add-to-day').click();
    check(
        'a place on the map can be added to the day',
        (await page.evaluate(
            () => window.__trip.plan.trip.days[2].stops.length,
        )) ===
            stopsOnDay3 + 1,
    );
    await byTest('trip-place-card').locator('[aria-label="Close"]').click();

    // The hotels are a click away
    await byTest('open-hotels').click();
    check(
        'the hotels dialog shows the booking and its nights',
        /2 nights/.test(await byTest('hotels-dialog').innerText()),
    );
    const beforeHotel = await costNow();
    await byTest('stay-cost').first().fill('1000');
    check(
        'what the hotel costs counts toward the trip, once',
        (await costNow()) - beforeHotel === 1000,
        `${beforeHotel} → ${await costNow()}`,
    );
    await page.keyboard.press('Escape');

    // Saved by itself, and all there after a reload
    await page
        .waitForFunction(
            () =>
                document.querySelector('[data-test="save-status"]')?.dataset
                    .status === 'saved',
            null,
            { timeout: 15000 },
        )
        .catch(() => {});
    check(
        'it saves itself',
        (await byTest('save-status').getAttribute('data-status')) === 'saved',
    );
    await reopen(page);
    await tripReady();
    const kept = await page.evaluate(() => {
        const days = window.__trip.plan.trip.days;

        return {
            legs: Object.keys(days[0].legs).length,
            closed: days[0].stops.some(
                (stop) => stop.hours?.friday === 'Closed',
            ),
            added: days[2].stops.length,
        };
    });
    check(
        'the typed leg, the hours and the added place survive a reload',
        kept.legs === 1 && kept.closed && kept.added === stopsOnDay3 + 1,
        JSON.stringify(kept),
    );

    // Someone else saves while nothing is unsaved here: it just shows up --
    // once the page is in the trip's channel, as it is moments after opening
    const tripChannel = `trips.${tripPath.split('/').pop()}`;
    await page.waitForFunction(
        (channel) => window.__joined?.has(channel),
        tripChannel,
        { timeout: 15000 },
    );
    await request(tripPath, 'PATCH', { title: 'Shanghai (from elsewhere)' });
    await page
        .waitForFunction(
            () =>
                document.querySelector('[data-test="trip-title"]')?.value ===
                'Shanghai (from elsewhere)',
            null,
            { timeout: 15000 },
        )
        .catch(() => {});
    check(
        'a save from elsewhere shows up by itself, without asking',
        (await byTest('trip-title').inputValue()) ===
            'Shanghai (from elsewhere)' &&
            !(await byTest('trip-conflict').isVisible()),
        await byTest('trip-title').inputValue(),
    );

    // With a change of its own on the way, the page asks instead. Its save
    // (the one sent with X-Requested-With) is held back until the other has
    // landed, so the order is the same every run
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route(`**${tripPath}`, async (route) => {
        if (route.request().headers()['x-requested-with']) {
            await held;
        }

        await route.continue();
    });
    await byTest('trip-title').fill('Shanghai, mine');
    await page.waitForFunction(
        () =>
            document.querySelector('[data-test="save-status"]')?.dataset
                .status === 'saving',
        null,
        { timeout: 5000 },
    );
    await request(tripPath, 'PATCH', { title: 'Shanghai (again)' });
    release();
    await byTest('trip-conflict').waitFor({ timeout: 15000 });
    await page.unroute(`**${tripPath}`);
    check('a save over someone else’s newer one asks first', true);
    await byTest('take-theirs').click();
    // The turned-away save is a 409 the browser logs as an error: expected here
    app.problems.splice(
        0,
        app.problems.length,
        ...app.problems.filter((problem) => !/status of 409/.test(problem)),
    );
    check(
        'taking theirs shows their version',
        (await byTest('trip-title').inputValue()) === 'Shanghai (again)',
    );
    await page.screenshot({ path: `${SHOTS}/trip-after.png` });

    // ---- the trip shown in a note ----

    const tripRef = tripPath.split('/').pop();
    await open(page, `${base}/notes`);
    await page.getByRole('button', { name: /new note/i }).click();
    await page.waitForURL(/notes\/\w+/);
    const notePath = new URL(page.url()).pathname;
    afterwards(() => removeAt(page, notePath));
    await page.waitForSelector('.tiptap');
    await pageSaved(page);
    await page.locator('.tiptap').click();
    await slash(page, 'trip');
    await byTest('trip-block')
        .waitFor({ timeout: 5000 })
        .catch(() => {});
    check(
        'the slash menu puts a trip in a note',
        (await byTest('trip-block').count()) === 1,
    );

    await byTest('trip-choose').click();
    await page.locator(`[role="option"][data-pick="${tripRef}"]`).click();
    await byTest('trip-embed-days')
        .waitFor({ timeout: 10000 })
        .catch(() => {});
    check(
        'the whole trip shows, day by day, with what it comes to',
        (await byTest('trip-embed-days').locator('li').count()) >= 3 &&
            /\d/.test(
                await byTest('trip-embed-total')
                    .innerText()
                    .catch(() => ''),
            ),
        await byTest('trip-embed-total')
            .innerText()
            .catch(() => 'no total'),
    );

    await byTest('day-choose').click();
    await page.getByRole('option').nth(1).click();
    await page
        .waitForFunction(
            () =>
                /\d\d:\d\d/.test(
                    document.querySelector(
                        '[data-test="trip-block"] [data-test="timeline"]',
                    )?.textContent ?? '',
                ),
            null,
            { timeout: 30000 },
        )
        .catch(() => {});
    check(
        'one day shows as its timeline, times and all',
        /\d\d:\d\d/.test(
            await byTest('trip-block')
                .locator('[data-test="timeline"]')
                .innerText()
                .catch(() => ''),
        ),
    );
    await page
        .waitForFunction(
            () =>
                !/Working out the way/.test(
                    document.querySelector('[data-test="trip-block"]')
                        ?.textContent ?? 'Working out the way',
                ),
            null,
            { timeout: 40000 },
        )
        .catch(() => {});
    check(
        'and the routes between its places come in, as on the trip’s page',
        /(Walk|Taxi)\s+(\d+ h )?\d+ min/.test(
            await byTest('trip-block').innerText(),
        ) &&
            !/Working out the way/.test(await byTest('trip-block').innerText()),
    );
    await page.screenshot({ path: `${SHOTS}/trip-in-note.png` });

    // Kept as two lines in the note, so it is there after a reload
    const chosenDay = await byTest('day-choose').getAttribute('data-value');
    await pageSaved(page);
    await open(page, `${base}${notePath}`);
    await byTest('trip-block')
        .waitFor({ timeout: 10000 })
        .catch(() => {});
    // (the block reads its trip, then says which day it was left on)
    await until(
        async () =>
            (await byTest('trip-choose').getAttribute('data-value')) ===
                tripRef &&
            (await byTest('day-choose').getAttribute('data-value')) ===
                chosenDay,
    );
    check(
        'it comes back after a reload, on the same trip and day',
        (await byTest('trip-choose').getAttribute('data-value')) === tripRef &&
            (await byTest('day-choose').getAttribute('data-value')) ===
                chosenDay,
    );

    // ---- a saved place, kept in step wherever it is used ----

    const savedList = (
        await request('/place-lists', 'POST', { name: 'E2E linked' })
    ).json.list;
    const linked = (
        await request('/places', 'POST', {
            list: savedList.ref_id,
            name: 'Xintiandi',
            address: 'Huangpu',
            kind: 'tourism/attraction',
            lat: 31.2196,
            lng: 121.4747,
        })
    ).json.place;

    await open(page, `${base}${tripPath}`);
    await tripReady();
    await byTest('day-3').click();
    const addSearch = page.locator('[data-test="place-search"]').first();
    await addSearch.fill('Xintiandi');
    const firstSuggestion = byTest('place-suggestions').locator('li').first();
    await firstSuggestion.waitFor({ timeout: 15000 }).catch(() => {});
    check(
        'a saved place is offered first when adding to a trip',
        /Xintiandi/.test(await firstSuggestion.innerText().catch(() => '')) &&
            /E2E linked/.test(
                await firstSuggestion.innerText().catch(() => ''),
            ),
        (await firstSuggestion.innerText().catch(() => '')).replace(/\n/g, ' '),
    );
    await firstSuggestion.click();
    await page.waitForTimeout(500);
    check(
        'and the stop it makes is that saved place, and says so',
        (await page.evaluate(
            (ref) =>
                window.__trip.plan.trip.days[2].stops.some(
                    (stop) => stop.placeRef === ref,
                ),
            linked.ref_id,
        )) && (await byTest('stop-saved').count()) > 0,
    );
    await page
        .waitForFunction(
            () =>
                document.querySelector('[data-test="save-status"]')?.dataset
                    .status === 'saved',
            null,
            { timeout: 15000 },
        )
        .catch(() => {});

    // Renamed on the map, the trip says so next time it is opened
    await request(`/places/${linked.ref_id}`, 'PATCH', {
        name: 'Xintiandi (renamed)',
    });
    await reopen(page);
    await tripReady();
    check(
        'renamed on the map, the trip follows',
        await page.evaluate(() =>
            window.__trip.plan.trip.days[2].stops.some(
                (stop) => stop.name === 'Xintiandi (renamed)',
            ),
        ),
    );

    // ---- a table with places in it ----

    const table = await request('/tables', 'POST', { title: 'Sites' });
    const tablePath = new URL(table.url).pathname;
    afterwards(() => removeAt(page, tablePath));
    const tableRef = tablePath.split('/').pop();
    const column = (label, type, extra = {}) =>
        request(`/tables/${tableRef}/columns`, 'POST', {
            label,
            type,
            ...extra,
        });
    await column('Name', 'varchar');
    await column('Status', 'select', {
        options: [
            { id: 'a', value: 'Active', color: 'emerald' },
            { id: 'l', value: 'Lead', color: 'sky' },
        ],
    });
    await column('Where', 'location');

    const rowsMade = [
        [
            'Siam Paragon',
            'Active',
            { lat: 13.7462, lng: 100.5347, label: 'Siam Paragon' },
        ],
        [
            'Yu Garden',
            'Lead',
            { lat: 31.2272, lng: 121.4921, label: 'Yu Garden' },
        ],
        ['The Bund', 'Active', null],
    ];

    for (const [name, status, where] of rowsMade) {
        const row = (await request(`/tables/${tableRef}/rows`, 'POST')).json
            .row;

        for (const [key, value] of [
            ['name', name],
            ['status', status],
            ['where', where],
        ]) {
            await request(`/tables/${tableRef}/rows/${row.id}`, 'PATCH', {
                column: key,
                value,
            });
        }
    }

    await open(page, `${base}${tablePath}`);
    check(
        'a table with a place in it offers a map',
        (await byTest('table-view').count()) === 1,
    );

    // The Bund's place, chosen in its cell by searching
    const cells = byTest('cell-location');
    check(
        'a location cell shows its place',
        /Siam Paragon/.test(await cells.first().innerText()),
    );
    await cells.nth(2).click();
    const cellSearch = page.locator('[data-test="place-search"]').last();
    await cellSearch.fill('The Bund Shanghai');
    await byTest('place-suggestions')
        .locator('li')
        .first()
        .waitFor({ timeout: 15000 });
    await page.waitForTimeout(500);
    // Photon puts a restaurant in Canada called "The Bund Shanghai" first: a
    // person picks the one in Shanghai's Huangpu district, and so does this
    await byTest('place-suggestions')
        .locator('li', { hasText: '黄浦区' })
        .first()
        .click();
    await until(async () => /黄浦区/.test(await cells.nth(2).innerText()));
    check(
        'a place chosen in the cell is kept',
        /外滩|Bund/.test(await cells.nth(2).innerText()) &&
            /黄浦区/.test(await cells.nth(2).innerText()),
        (await cells.nth(2).innerText()).trim(),
    );

    // A saved place chosen in a cell is that place, not a copy of it
    await cells.nth(2).click();
    await page.locator('[data-test="place-search"]').last().fill('Xintiandi');
    const savedOption = byTest('place-suggestions').locator('li').first();
    await savedOption.waitFor({ timeout: 15000 }).catch(() => {});
    await savedOption.click();
    // (once the table has saved the cell)
    let cellRows;
    await until(() =>
        String(
            (cellRows = tinker(
                `echo json_encode(App\\Support\\Table\\TableStorage::rows(App\\Models\\Table\\Table::where('ref_id', '${tableRef}')->first()));`,
            )),
        ).includes(`"place":"${linked.ref_id}"`),
    );
    check(
        'a saved place chosen in a cell keeps which place it is',
        String(cellRows).includes(`"place":"${linked.ref_id}"`),
        /Xintiandi/.test(await cells.nth(2).innerText())
            ? 'shows Xintiandi'
            : (await cells.nth(2).innerText()).trim(),
    );

    // The rows on a map, coloured by status
    await byTest('tab-map').click();
    // Its rows drawn, as for a trip: not every street tile under them
    const rowsDrawn = () =>
        page.waitForFunction(
            () => {
                const made = window.__tableMap?.map();

                return !!made?.getSource('rows') && made.isSourceLoaded('rows');
            },
            null,
            { timeout: 30000 },
        );
    await rowsDrawn();
    check(
        'the map shows every row with a place',
        /3 of 3 rows placed/.test(await byTest('map-count').innerText()),
        await byTest('map-count').innerText(),
    );
    check(
        'and colours them by a choice column, with a legend',
        /Active\s*2/.test(await byTest('map-legend').innerText()) &&
            /Lead\s*1/.test(await byTest('map-legend').innerText()),
        (await byTest('map-legend').innerText()).replace(/\n/g, ' '),
    );
    await page.screenshot({ path: `${SHOTS}/table-map.png` });

    // A row picked on the map, then found in the grid
    await rowsDrawn().catch(() => {});
    await page.evaluate(() =>
        window.__tableMap
            .map()
            .jumpTo({ center: [100.5347, 13.7462], zoom: 14 }),
    );
    // Its dot drawn where the map now centres, not a set time
    await page.waitForFunction(
        () => {
            const map = window.__tableMap.map();
            const at = map.project([100.5347, 13.7462]);

            return (
                map.queryRenderedFeatures([at.x, at.y], {
                    layers: ['row-points'],
                }).length > 0
            );
        },
        null,
        { timeout: 15000 },
    );
    const mapBox = await byTest('table-map').boundingBox();
    await page.mouse.click(
        mapBox.x + mapBox.width / 2,
        mapBox.y + mapBox.height / 2,
    );
    await byTest('map-row-card').waitFor({ timeout: 10000 });
    check(
        'a dot opens its row',
        /Siam Paragon/.test(await byTest('map-row-card').innerText()),
    );
    await byTest('map-row-card')
        .getByRole('button', { name: /show in the grid/i })
        .click();
    check(
        'and leads back to it in the grid',
        (await byTest('tab-grid').getAttribute('aria-selected')) === 'true' &&
            (await page.evaluate(
                () =>
                    document.querySelectorAll('[data-test="cell-location"]')
                        .length,
            )) === 3,
    );
} catch (error) {
    app.problems.push(`threw: ${error.message.split('\n')[0].slice(0, 200)}`);
}

// A trip page joins its live channel as it opens; reloading or leaving it
// moments later, as this suite does, closes the socket mid-handshake
app.problems.splice(
    0,
    app.problems.length,
    ...app.problems.filter(
        // Cut short by the harness: "...failed: WebSocket is closed be"
        (problem) => !/failed: WebSocket is closed/.test(problem),
    ),
);

process.exitCode = (await app.done()) ? 1 : 0;
