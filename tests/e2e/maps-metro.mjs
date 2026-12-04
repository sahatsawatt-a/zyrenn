// The metro on the map and in Directions, over a made-up city kept for this
// run (no OpenStreetMap asked): Line 1 runs east from Alpha through Beta to
// Cross, Line 2 north from Cross through Delta to Echo. The Metro switch draws
// both lines, their stations, names and exits; a station clicked is a place
// to go to; Directions by Metro rides Line 1, changes at Cross and rides
// Line 2 out by exit 4; a trip's leg takes that route as its own. The city is
// put in the sea in a patch of its own each run, and taken away again.
import { open, removeAt, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
// A patch of the map a quarter of a degree square, the run's own
const LAT = -40 + (Number(RUN) % 40) * 0.25 + 0.05;
const LNG = -19.95;
const CELL = `${Math.floor(LAT / 0.25)}:${Math.floor(LNG / 0.25)}`;
const ID = `e2e0${RUN}00`;

const at = (north, east) => ({ lat: LAT + north, lng: LNG + east });
const place = {
    a: at(0, 0),
    b: at(0, 0.01),
    c: at(0, 0.02),
    d: at(0.015, 0.02),
    e: at(0.03, 0.02),
};
const station = (id, name, local, lines) => ({
    id,
    name,
    local,
    ...place[id],
    lines,
});
const network = {
    key: `network:E2E ${RUN}`,
    name: `E2E Metro ${RUN}`,
    fetched_at: new Date().toISOString(),
    bbox: [LNG, LAT, LNG + 0.02, LAT + 0.03],
    lines: [
        {
            id: '1',
            label: 'Line 1',
            colour: '#e3002b',
            routes: [
                { towards: 'Cross', stops: ['a', 'b', 'c'], minutes: 4 },
                { towards: 'Alpha', stops: ['c', 'b', 'a'], minutes: 4 },
            ],
            shape: [
                [
                    [LNG, LAT],
                    [LNG + 0.02, LAT],
                ],
            ],
        },
        {
            id: '2',
            label: 'Line 2',
            colour: '#008c45',
            routes: [
                { towards: 'Echo', stops: ['c', 'd', 'e'] },
                { towards: 'Cross', stops: ['e', 'd', 'c'] },
            ],
            // No track in the data: drawn stop to stop
            shape: [],
        },
    ],
    stations: [
        station('a', 'Alpha', 'อัลฟา', ['1']),
        station('b', 'Beta', null, ['1']),
        {
            ...station('c', 'Cross', 'ครอส', ['1', '2']),
            // Each line stops on its own track, a little apart
            platforms: [
                ['1', LNG + 0.02, LAT],
                ['2', LNG + 0.0204, LAT + 0.0006],
            ],
        },
        station('d', 'Delta', null, ['2']),
        station('e', 'Echo', null, ['2']),
    ],
    exits: [
        { station: 'a', ref: 'A', ...at(0, -0.001) },
        { station: 'e', ref: '4', ...at(0.031, 0.0205) },
    ],
};
const cell = {
    networks: [
        {
            id: ID,
            key: network.key,
            name: network.name,
            by: 'network',
            value: `E2E ${RUN}`,
        },
    ],
    fetched_at: network.fetched_at,
};
const put = (path, data) =>
    tinker(
        `Illuminate\\Support\\Facades\\Storage::disk('local')->put('maps/metro/${path}', base64_decode('${Buffer.from(JSON.stringify(data)).toString('base64')}')); echo 'ok';`,
    );

await runBoard(
    '/maps',
    async ({ page, check, soon, afterwards }) => {
        put(`networks/${ID}.json`, network);
        put(`cells/${CELL}.json`, cell);
        afterwards(() =>
            tinker(
                `Illuminate\\Support\\Facades\\Storage::disk('local')->delete(['maps/metro/networks/${ID}.json', 'maps/metro/cells/${CELL}.json']); echo 'ok';`,
            ),
        );

        const base = new URL(page.url()).origin;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        // Switched off from any run before, so the switch is what turns it on;
        // an address of its own, so the page loads afresh and reads that
        await page.evaluate(() => localStorage.removeItem('maps.metro'));
        await open(
            page,
            `${base}/maps?metro-suite=${RUN}#map=13.6/${LAT + 0.015}/${LNG + 0.01}`,
        );
        await page.waitForFunction(() => window.__maps?.map()?.loaded(), null, {
            timeout: 30000,
        });

        /** What a layer has drawn, by one property. */
        const drawn = (layer, property) =>
            page.evaluate(
                ({ layer, property }) =>
                    window.__maps
                        .map()
                        .queryRenderedFeatures({ layers: [layer] })
                        .map((feature) => feature.properties[property]),
                { layer, property },
            );
        /** Where a point is on the page, to click it. */
        const pixel = async ({ lat, lng }) => {
            const box = await byTest('maps-map').boundingBox();
            const { x, y } = await page.evaluate(
                ([lng, lat]) => window.__maps.map().project([lng, lat]),
                [lng, lat],
            );

            return { x: box.x + x, y: box.y + y };
        };
        const still = () =>
            page.waitForFunction(() => {
                const map = window.__maps.map();

                return !map.isMoving() && map.loaded();
            });

        // ------------------------------------------------------------- the layer
        await byTest('metro-toggle').click();
        await soon(
            'switched on, the metro’s two lines are drawn in their own colours',
            async () => {
                const colours = new Set(await drawn('metro-lines', 'colour'));

                return colours.has('#e3002b') && colours.has('#008c45');
            },
            async () => JSON.stringify(await drawn('metro-lines', 'colour')),
            { timeout: 15000 },
        );
        check(
            'and the switch says it is ready',
            (await byTest('metro-toggle').getAttribute('data-state')) ===
                'ready',
        );
        await soon(
            'its five stations, each named, Cross with both its names',
            async () => {
                const names = new Set(await drawn('metro-stations', 'name'));
                const locals = await drawn('metro-station-labels', 'local');

                return names.size === 5 && locals.includes('ครอส');
            },
            async () => JSON.stringify(await drawn('metro-stations', 'name')),
        );
        await soon(
            'each line has its number along it',
            async () => {
                const badges = new Set(
                    await drawn('metro-line-badges', 'badge'),
                );

                return badges.has('1') && badges.has('2');
            },
            async () =>
                JSON.stringify(await drawn('metro-line-badges', 'badge')),
        );
        check(
            'Cross has a dot on each line’s platform, joined by the walk between',
            (await drawn('metro-stations', 'name')).filter(
                (name) => name === 'Cross',
            ).length === 2 && (await drawn('metro-links', 'x')).length === 1,
        );

        await page.evaluate(
            ([lng, lat]) =>
                window.__maps.map().jumpTo({ center: [lng, lat], zoom: 16.6 }),
            [LNG, LAT],
        );
        await still();
        await soon(
            'close in, Alpha’s exit shows its letter',
            async () => (await drawn('metro-exit-labels', 'ref')).includes('A'),
            async () => JSON.stringify(await drawn('metro-exit-labels', 'ref')),
        );

        // ------------------------------------------------------ by metro, Alpha to Echo
        await page.evaluate(
            ([lng, lat]) =>
                window.__maps.map().jumpTo({ center: [lng, lat], zoom: 13 }),
            [LNG + 0.005, LAT + 0.015],
        );
        await still();
        // Clicked once the station is drawn where it now is
        const drawnAt = (point) =>
            page.evaluate(
                ([lng, lat]) => {
                    const map = window.__maps.map();
                    const { x, y } = map.project([lng, lat]);

                    return map.queryRenderedFeatures([x, y], {
                        layers: ['metro-stations'],
                    }).length;
                },
                [point.lng, point.lat],
            );
        await until(() => drawnAt(place.e));
        const echo = await pixel(place.e);
        await page.mouse.click(echo.x, echo.y);
        await soon(
            'a station clicked opens as a place',
            async () => (await page.getByText('Echo station').count()) > 0,
        );
        await byTest('directions-to').click();
        await byTest('directions').waitFor();
        // The card flew the map to the station: back over the whole city,
        // every station in view and clear of the panel
        await page.evaluate(
            ([lng, lat]) =>
                window.__maps.map().jumpTo({ center: [lng, lat], zoom: 13 }),
            [LNG + 0.005, LAT + 0.015],
        );
        await still();
        const west = await pixel(at(0, -0.002));
        await page.mouse.click(west.x, west.y);
        await soon(
            'clicked on the map, the start is set',
            async () =>
                (await byTest('from').locator('input').inputValue()) !== '',
        );
        await byTest('mode-metro').click();
        const steps = byTest('metro-steps');
        await steps.waitFor({ timeout: 15000 });
        const said = (await steps.innerText()).replace(/\s+/g, ' ');
        check(
            'by Metro: in at entrance A, Line 1 towards Cross, change at Cross, Line 2 towards Echo, out by exit 4',
            /entrance A/.test(said) &&
                /Line 1 towards Cross/.test(said) &&
                /Change at Cross/.test(said) &&
                /Line 2 towards Echo/.test(said) &&
                /exit 4/.test(said),
            said,
        );
        check(
            'each ride says its stops',
            (await byTest('metro-step-ride').allInnerTexts()).every((text) =>
                /2 stops/.test(text),
            ),
        );
        check(
            'one change, said above the steps',
            /1 change/.test(await byTest('metro-summary').innerText()),
        );
        await soon(
            'the route is drawn a line’s colour a ride, the walks dashed',
            async () => {
                const colours = await drawn('route-line', 'color');

                return (
                    colours.includes('#e3002b') &&
                    colours.includes('#008c45') &&
                    (await drawn('route-walk', 'walk')).length > 0
                );
            },
            async () => JSON.stringify(await drawn('route-line', 'color')),
        );
        check(
            'where to get on, change and get off are marked, and entrance A by its letter',
            JSON.stringify(
                (await drawn('route-mark-labels', 'text')).sort(),
            ) ===
                JSON.stringify([
                    '4',
                    'A',
                    'Change to Line 2\nCross',
                    'Get off\nEcho',
                    'Line 1\nAlpha',
                ]),
            JSON.stringify(await drawn('route-mark-labels', 'text')),
        );
        // One ride picked: drawn alone, the rest faint
        await byTest('metro-step-ride').first().click();
        await soon(
            'a ride picked in the steps is drawn alone, the rest faint',
            async () => {
                const dims = await page.evaluate(() =>
                    window.__maps
                        .map()
                        .querySourceFeatures('route')
                        .map((feature) => [
                            feature.properties.badge ?? '',
                            feature.properties.dim,
                        ]),
                );

                return (
                    dims.some(([badge, dim]) => badge === '1' && !dim) &&
                    dims.some(([badge, dim]) => badge === '2' && dim)
                );
            },
        );
        await byTest('metro-step-ride').first().click();
        await soon('picked again, the whole route', async () =>
            page.evaluate(() =>
                window.__maps
                    .map()
                    .querySourceFeatures('route')
                    .every((feature) => !feature.properties.dim),
            ),
        );

        await byTest('metro-toggle').click();
        check(
            'switched off, the metro is hidden',
            await page.evaluate(
                () =>
                    window.__maps
                        .map()
                        .getLayoutProperty('metro-lines', 'visibility') ===
                    'none',
            ),
        );

        // ------------------------------------------------------ a trip's leg by metro
        const made = await page.evaluate(
            async (content) => {
                const token = decodeURIComponent(
                    document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
                );
                const response = await fetch('/trips', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-XSRF-TOKEN': token,
                    },
                    body: JSON.stringify(content),
                });

                return response.url;
            },
            {
                title: `Metro trip ${RUN}`,
                content: {
                    startDate: '2026-12-08',
                    currency: '¥',
                    days: [
                        {
                            id: 'd1',
                            mode: 'pedestrian',
                            start: '09:30',
                            stops: [
                                {
                                    id: 'from',
                                    name: 'By Alpha',
                                    address: '',
                                    kind: 'place',
                                    ...at(0, -0.002),
                                    minutes: 30,
                                    cost: 0,
                                    note: '',
                                },
                                {
                                    id: 'to',
                                    name: 'By Echo',
                                    address: '',
                                    kind: 'place',
                                    ...at(0.032, 0.021),
                                    minutes: 30,
                                    cost: 0,
                                    note: '',
                                },
                                // And back by Metro too: a second leg to fade
                                {
                                    id: 'back',
                                    name: 'By Beta',
                                    address: '',
                                    kind: 'place',
                                    ...at(0.001, 0.01),
                                    minutes: 30,
                                    cost: 0,
                                    note: '',
                                },
                            ],
                            legs: {
                                'to>back': {
                                    mode: 'metro',
                                    minutes: 20,
                                    cost: 0,
                                    note: '',
                                },
                            },
                        },
                    ],
                },
            },
        );
        const tripPath = new URL(made).pathname;
        afterwards(() => removeAt(page, tripPath));

        await open(page, `${base}${tripPath}`);
        await byTest('leg').first().waitFor({ timeout: 20000 });
        await byTest('leg-ways').first().click();
        await byTest('transit-metro').click();
        const dialog = byTest('metro-leg');
        await dialog.getByText('Line 2').first().waitFor({ timeout: 15000 });
        await byTest('metro-use').click();
        const legOf = () =>
            tinker(
                `echo json_encode(App\\Models\\Map\\Trip::where('title', 'Metro trip ${RUN}')->first()?->content['days'][0]['legs'] ?? null);`,
            );
        await soon(
            'used for the leg, it is kept as Metro with the route as its note',
            async () => {
                const leg = JSON.parse(legOf())?.['from>to'];

                return (
                    leg?.mode === 'metro' &&
                    leg.note.startsWith(
                        'Line 1 from Alpha towards Cross, 2 stops; change at Cross to Line 2',
                    ) &&
                    leg.minutes > 0
                );
            },
            legOf,
            { timeout: 15000 },
        );

        // On the trip's map that leg goes along the metro, its lines' numbers on it
        const tripLines = () =>
            page.evaluate(() =>
                window.__trip
                    .map()
                    .querySourceFeatures('trip-lines')
                    .map((feature) => ({
                        badge: feature.properties.badge ?? '',
                        dim: feature.properties.dim === true,
                    })),
            );
        await soon(
            'by Metro, the leg is drawn along Line 1 and Line 2',
            async () => {
                const badges = new Set(
                    (await tripLines()).map((one) => one.badge),
                );

                return badges.has('1') && badges.has('2');
            },
            async () => JSON.stringify(await tripLines()),
            { timeout: 15000 },
        );
        // Where one comes out is marked, and what is inside a station is drawn apart
        const exitsAndWalks = () =>
            page.evaluate(async () => {
                const map = window.__trip.map();
                const of = async (source) =>
                    (await map.getSource(source).getData()).features.map(
                        ({ properties }) => properties,
                    );

                return {
                    exits: (await of('trip-exits')).map(({ text }) => text),
                    inside: (await of('trip-lines')).filter((one) => one.inside)
                        .length,
                    streets: (await of('trip-lines')).filter(
                        (one) => one.walk && !one.inside,
                    ).length,
                };
            });
        await soon(
            'its exits are marked by number, and its way inside the stations drawn apart from the streets',
            async () => {
                const { exits, inside, streets } = await exitsAndWalks();

                return exits.includes('Exit 4') && inside > 0 && streets > 0;
            },
            async () => JSON.stringify(await exitsAndWalks()),
        );
        await byTest('leg-focus').first().click();
        check(
            'pressed in the day, a leg is marked as the one shown',
            (await byTest('leg-focus').first().getAttribute('aria-pressed')) ===
                'true',
        );
        await soon(
            'and on the map it is drawn alone, the way back faint',
            async () => {
                const all = await tripLines();

                // The first leg's rides as they are, the way back's faint
                return (
                    all.some((one) => one.badge && !one.dim) &&
                    all.some((one) => one.badge && one.dim)
                );
            },
            async () => JSON.stringify(await tripLines()),
        );
        await byTest('leg-focus').first().click();
        await soon('pressed again, the whole day as it was', async () =>
            (await tripLines()).every((one) => !one.dim),
        );
    },
    { canvas: false },
);
