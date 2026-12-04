// A trip's calendar file (.ics), from Trip settings: a two-day trip with a
// flight in and out, a hotel stay and a rest in the day comes down as one
// event for the landing, one for the stay, one per sight at the times the
// page shows, and one for the flight home -- and none for the rest. The
// file's bytes are then read from outside, in Python: CRLF line ends, no
// line over 75 octets, and folding that unfolds back to the text put in.
//
// It routes through the app to Valhalla, as maps.mjs does, so it needs the
// internet.
//
//     node tests/e2e/trip-calendar.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import {
    tinker,
    openBoard,
    open,
    removeAt,
    reopen,
    SHOTS,
    steady,
    until,
} from './harness.mjs';

const app = await openBoard('/trips', { canvas: false });
const { page, check, soon, afterwards } = app;
const byTest = (id) => page.locator(`[data-test="${id}"]`);
const base = new URL(page.url()).origin;
const dir = `${SHOTS}/trip-calendar`;

mkdirSync(dir, { recursive: true });

/** Posts as the page would: same cookies, its CSRF token. */
const post = (path, body) =>
    page.evaluate(
        async ({ path, body }) => {
            const token = decodeURIComponent(
                document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
            );
            const response = await fetch(path, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': token,
                },
                body: JSON.stringify(body),
            });

            return { status: response.status, url: response.url };
        },
        { path, body },
    );

const stop = (id, name, lat, lng, minutes, note = '') => ({
    id,
    name,
    address: '',
    kind: 'tourism/attraction',
    lat,
    lng,
    minutes,
    cost: 0,
    note,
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
// Long, with a comma, a semicolon and Thai (three bytes a letter): it has to
// be escaped and folded, and come back whole
const longNote =
    'Tickets at gate 2; closes early on Sundays, so go before 16:00. ตั๋วที่ประตูสอง ปิดเร็ววันอาทิตย์ cash only';
const sights = {
    bund: stop('bund', 'The Bund', 31.239, 121.4876, 90, longNote),
    yu: stop('yu', 'Yu Garden', 31.2272, 121.4921, 60),
    pearl: stop('pearl', 'Oriental Pearl Tower', 31.2397, 121.4998, 90),
    tower: stop('tower', 'Shanghai Tower', 31.2335, 121.5055, 60),
};
const rest = {
    ...stop('nap', 'Rest', 0, 0, 30),
    kind: 'rest',
    rest: 'here',
};
const title = `Calendar check ${Date.now()}`;

/** Trip settings open, done fading and sliding in: to be looked at. */
const popoverStill = () =>
    page.evaluate(() => {
        const button = document.querySelector('[data-test="trip-calendar"]');
        const popover = button?.closest('[role="dialog"]') ?? button;

        return (
            !!popover &&
            getComputedStyle(popover).opacity === '1' &&
            popover
                .getAnimations({ subtree: true })
                .every((animation) => animation.playState === 'finished')
        );
    });
const dates = ['20261113', '20261114'];

try {
    const created = await post('/trips', {
        title,
        content: {
            startDate: '2026-11-13',
            currency: '¥',
            fromHotel: true,
            arrival: {
                airport: pvg,
                at: '2026-11-13T08:30',
                clearMinutes: 60,
                restMinutes: 60,
            },
            departure: {
                airport: { ...pvg, id: 'pvg2' },
                at: '2026-11-14T21:30',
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
                    checkOut: '2026-11-14T12:00',
                    cost: 0,
                },
            ],
            days: [
                {
                    id: 'd1',
                    mode: 'pedestrian',
                    start: '09:30',
                    stops: [sights.bund, rest, sights.yu],
                    legs: {},
                },
                {
                    id: 'd2',
                    mode: 'pedestrian',
                    start: '09:30',
                    stops: [sights.pearl, sights.tower],
                    legs: {},
                },
            ],
        },
    });
    const tripPath = new URL(created.url).pathname;
    check('the trip is made', /^\/trips\/\w+$/.test(tripPath), tripPath);
    afterwards(() => removeAt(page, tripPath));

    await open(page, `${base}${tripPath}`);
    await page.waitForFunction(() => window.__trip?.map()?.loaded(), null, {
        timeout: 30000,
    });

    // Each day's legs timed, then its sights' times as the page shows them
    const legsTimed = () =>
        page.evaluate(() => {
            const legs = [...document.querySelectorAll('[data-test="leg"]')];

            return (
                legs.length > 0 &&
                legs.every((leg) => /min|h /.test(leg.innerText))
            );
        });
    const shownRows = () =>
        page.evaluate(() =>
            [...document.querySelectorAll('[data-test="stop"]')].map((row) => {
                const [arrive, leave] = row
                    .querySelector('span')
                    .innerText.split(/\s+/);

                return {
                    name: row.querySelector('button.font-medium').innerText,
                    arrive,
                    leave,
                };
            }),
        );
    const shown = {};
    let rests = 0;

    for (const n of [1, 2]) {
        await byTest(`day-${n}`).click();
        await soon(`day ${n}'s legs are timed`, legsTimed, '', {
            timeout: 40000,
        });
        // (worked out again as each leg comes back, so read once it holds)
        for (const row of await steady(shownRows)) {
            shown[row.name] = { ...row, date: dates[n - 1] };
        }

        rests += await byTest('rest-row').count();
    }

    check(
        'the page shows four sights and the rests',
        Object.keys(shown).length === 4 && rests >= 2,
        `${Object.keys(shown).join(', ')}; ${rests} rest rows`,
    );

    // Trip settings, and the file it makes
    await byTest('open-settings').click();
    await byTest('trip-calendar').waitFor();
    await until(popoverStill);
    await page.screenshot({ path: `${dir}/settings-desktop.png` });
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        byTest('trip-calendar').click(),
    ]);
    const file = `${dir}/trip.ics`;
    await download.saveAs(file);
    check(
        'it comes down as the trip’s name .ics',
        download.suggestedFilename() === `${title}.ics`,
        download.suggestedFilename(),
    );

    const text = readFileSync(file, 'utf8')
        .replace(/\r\n[ \t]/g, '')
        .split('\r\n');
    const events = [];
    let event = null;

    for (const line of text) {
        if (line === 'BEGIN:VEVENT') {
            event = {};
        } else if (line === 'END:VEVENT') {
            events.push(event);
            event = null;
        } else if (event) {
            const at = line.indexOf(':');
            event[line.slice(0, at)] = line.slice(at + 1);
        }
    }

    // Each event's id ends with the trip's own, so two trips never share one
    const tripRef = tripPath.split('/').pop();
    check(
        "every event's id carries the trip's own id",
        events.length > 0 &&
            events.every((one) => one.UID.endsWith(`-${tripRef}@zyrenn`)),
        events.map((one) => one.UID).join(' '),
    );
    const byUid = Object.fromEntries(
        events.map((one) => [
            one.UID.replace(new RegExp(`-${tripRef}@zyrenn$`), ''),
            one,
        ]),
    );
    const expected = 1 + 1 + Object.keys(sights).length + 1;
    check(
        'one event each for the landing, the stay, every sight and the flight home',
        events.length === expected,
        `${events.length} events, expected ${expected}: ${Object.keys(byUid).join(' ')}`,
    );
    check(
        'and none for the rest',
        !byUid['stop-nap'] && !events.some((one) => one.SUMMARY === 'Rest'),
    );

    const compared = [];

    for (const sight of Object.values(sights)) {
        const on = shown[sight.name];
        const one = byUid[`stop-${sight.id}`];
        const onPage = on
            ? `${on.date}T${on.arrive.replace(':', '')}00-${on.date}T${on.leave.replace(':', '')}00`
            : 'not shown';
        const inFile = one ? `${one.DTSTART}-${one.DTEND}` : 'no event';
        compared.push(`${sight.name} ${on?.arrive}-${on?.leave}`);
        check(
            `${sight.name} is in the calendar at the times the page shows`,
            onPage === inFile,
            `page ${onPage}, file ${inFile}`,
        );
    }

    console.log(`times compared: ${compared.join('; ')}`);

    check(
        'the landing, the stay and the flight home at their own times',
        byUid['land-pvg']?.DTSTART === '20261113T083000' &&
            byUid['land-pvg']?.DTEND === '20261113T093000' &&
            byUid['stay-h1']?.DTSTART === '20261113T140000' &&
            byUid['stay-h1']?.DTEND === '20261114T120000' &&
            byUid['fly-pvg2']?.DTSTART === '20261114T183000' &&
            byUid['fly-pvg2']?.DTEND === '20261114T213000',
        ['land-pvg', 'stay-h1', 'fly-pvg2']
            .map((uid) => `${uid} ${byUid[uid]?.DTSTART}-${byUid[uid]?.DTEND}`)
            .join(', '),
    );

    // The bytes, read from outside the app's own code
    const outside = JSON.parse(
        execFileSync(
            'python3',
            [
                '-I',
                '-c',
                `
import json, sys
raw = open(sys.argv[1], 'rb').read()
lines = raw.split(b'\\r\\n')
whole = []
for line in lines[:-1]:
    if line[:1] == b' ':
        whole[-1] += line[1:]
    else:
        whole.append(line)
def unescaped(value):
    out, i = '', 0
    while i < len(value):
        if value[i] == '\\\\' and i + 1 < len(value):
            out += '\\n' if value[i + 1] in 'nN' else value[i + 1]
            i += 2
        else:
            out += value[i]
            i += 1
    return out
texts = [line.decode('utf-8') for line in whole]
def value(name, after):
    seen = False
    for line in texts:
        if line.startswith(after):
            seen = True
        elif seen and line.startswith(name + ':'):
            return unescaped(line[len(name) + 1:])
    return None
pieces = lines[:-1]
def decodes(line):
    try:
        line.decode('utf-8', 'strict')
        return True
    except UnicodeDecodeError:
        return False
print(json.dumps({
    'crlf': raw.endswith(b'\\r\\n') and b'\\n' not in raw.replace(b'\\r\\n', b'') and b'\\r' not in raw.replace(b'\\r\\n', b''),
    'lines': len(lines) - 1,
    'longest': max(len(line) for line in pieces),
    'folded': sum(1 for line in pieces if line[:1] == b' '),
    'pieces_decode': all(decodes(line) for line in pieces),
    'note': value('DESCRIPTION', 'UID:stop-bund-'),
    'name': value('X-WR-CALNAME', 'BEGIN:VCALENDAR'),
}))
`,
                file,
            ],
            { encoding: 'utf8' },
        ),
    );
    check('every line ends in CRLF', outside.crlf, `${outside.lines} lines`);
    check(
        'no line is over 75 octets',
        outside.longest <= 75,
        `longest ${outside.longest}`,
    );
    check(
        'folded lines unfold to the text put in, and no piece splits a letter',
        outside.folded > 0 &&
            outside.pieces_decode &&
            outside.note === longNote &&
            outside.name === title,
        `${outside.folded} folds`,
    );

    // Routes kept off tolls: asked again saying so, and kept with the trip
    if (!(await byTest('trip-avoid-tolls').isVisible())) {
        await byTest('open-settings').click();
    }

    const [avoidAsked, avoidSaved] = await Promise.all([
        page.waitForRequest(
            (request) =>
                request.url().endsWith('/map-services/routes') &&
                request.method() === 'POST',
            { timeout: 15000 },
        ),
        // The trip saving itself with the choice in it
        page.waitForResponse(
            (response) =>
                new URL(response.url()).pathname === tripPath &&
                ['PUT', 'PATCH'].includes(response.request().method()) &&
                (response.request().postData() ?? '').includes(
                    '"avoid":["tolls"]',
                ),
            { timeout: 15000 },
        ),
        byTest('trip-avoid-tolls').click(),
    ]);
    const jobs = avoidAsked.postDataJSON().jobs;
    check(
        'routes kept off tolls are asked for as such, by car',
        jobs.some((job) => JSON.stringify(job.avoid) === '["tolls"]') &&
            jobs
                .filter((job) => job.costing !== 'auto')
                .every((job) => !job.avoid),
        jobs
            .map((job) => `${job.key}:${job.costing}:${job.avoid ?? '-'}`)
            .join(' '),
    );
    check(
        'the trip saves the choice',
        avoidSaved.ok(),
        String(avoidSaved.status()),
    );
    await reopen(page);
    await byTest('open-settings').click();
    check(
        'and the trip keeps it',
        (await byTest('trip-avoid-tolls').getAttribute('aria-pressed')) ===
            'true',
    );
    await byTest('trip-avoid-tolls').click();

    // Opened again, its routes are asked for again: a GPS file's tracks are
    // its routes, so it waits for them (one request brings every day's)
    await page.keyboard.press('Escape');
    // Gone, not fading out: still seen while it fades, its buttons do nothing
    // and then go (#196)
    await byTest('trip-gpx').waitFor({ state: 'hidden' });
    await until(legsTimed, { timeout: 40000 });

    // The same trip as a GPS file, read back as a GPX reader reads it
    await byTest('open-settings').click();
    await byTest('trip-gpx').waitFor();
    await until(popoverStill);

    const [gpxFile] = await Promise.all([
        page.waitForEvent('download'),
        byTest('trip-gpx').click(),
    ]);
    const gpxRead = await page.evaluate(
        (text) => {
            const doc = new DOMParser().parseFromString(
                text,
                'application/xml',
            );

            return {
                broken: !!doc.querySelector('parsererror'),
                names: [...doc.querySelectorAll('wpt > name')].map(
                    (one) => one.textContent,
                ),
                tracks: doc.querySelectorAll('trk').length,
                points: doc.querySelectorAll('trkpt').length,
            };
        },
        readFileSync(await gpxFile.path(), 'utf8'),
    );
    check(
        'a GPS file of the trip: each sight a waypoint, each routed day a track',
        !gpxRead.broken &&
            gpxFile.suggestedFilename() === `${title}.gpx` &&
            Object.keys(shown).every((name) => gpxRead.names.includes(name)) &&
            gpxRead.tracks >= 1 &&
            gpxRead.points > 10,
        `${gpxRead.names.length} waypoints, ${gpxRead.tracks} tracks, ${gpxRead.points} track points`,
    );

    // A cost in another currency: kept with its rate, counted in the trip's own
    await page.keyboard.press('Escape');
    const totalOf = async () =>
        Number(
            (
                (await byTest('trip-cost').innerText()).match(/[\d,.]+/)?.[0] ??
                '0'
            ).replace(/,/g, ''),
        );
    // The menu gone before it is opened again: one fading out still shows
    await until(async () => !(await byTest('trip-rates').isVisible()));
    await byTest('open-settings').click();
    await byTest('trip-rates').waitFor();
    await byTest('trip-rates').locator('summary').click();
    await byTest('trip-rate-add').click();
    await byTest('trip-rate-currency-0').fill('฿');
    await byTest('trip-rate-0').fill('0.2');
    await page.keyboard.press('Escape');
    const firstStop = byTest('stop').first();
    await firstStop.locator('[data-test="stop-edit"]').click();
    await byTest('stop-cost').fill('100');
    await byTest('stop-cost').press('Tab');
    await byTest('stop-done').click();
    const inOwn = await steady(totalOf);
    await firstStop.locator('[data-test="stop-edit"]').click();
    // The trip saving itself with the rate and the stop's currency in it
    const bahtSaved = page.waitForResponse(
        (response) =>
            new URL(response.url()).pathname === tripPath &&
            ['PUT', 'PATCH'].includes(response.request().method()) &&
            (response.request().postData() ?? '').includes('"currency":"฿"') &&
            (response.request().postData() ?? '').includes('"rates"'),
        { timeout: 20000 },
    );
    await byTest('stop-currency').selectOption('฿');
    await byTest('stop-done').click();
    await until(async () => Math.abs(inOwn - (await totalOf()) - 80) < 0.01, {
        timeout: 10000,
    }).catch(() => {});
    const inBaht = await totalOf();
    check(
        'a stop’s cost in another currency counts at its rate: 100 ฿ at 0.2 is 20',
        Math.abs(inOwn - inBaht - 80) < 0.01 &&
            /฿/.test(
                await firstStop.locator('[data-test="stop-edit"]').innerText(),
            ),
        `${inOwn} then ${inBaht}; ${await firstStop.locator('[data-test="stop-edit"]').innerText()}`,
    );
    check('and the trip saves them', (await bahtSaved).ok());
    await reopen(page);
    await until(async () => (await totalOf()) > 0, { timeout: 15000 }).catch(
        () => {},
    );
    check(
        'and the trip keeps the rate and the stop’s currency',
        Math.abs((await totalOf()) - inBaht) < 0.01,
        `${await totalOf()} after reopening`,
    );

    // A day moved along the trip: its stops go with it, and it takes the date
    // of where it lands; moved back, all is as it was
    await page.keyboard.press('Escape');
    const daysKept = () =>
        tinker(
            `echo json_encode(collect(App\\Models\\Map\\Trip::where('ref_id', '${tripRef}')->first()->content['days'])->map(fn ($d) => collect($d['stops'])->pluck('name')->join('|'))->all());`,
        );
    const before = JSON.parse(daysKept());
    const moved = () =>
        page.waitForResponse(
            (response) =>
                new URL(response.url()).pathname === tripPath &&
                ['PUT', 'PATCH'].includes(response.request().method()),
            { timeout: 20000 },
        );
    await byTest('day-2').click();
    let saving = moved();
    await byTest('day-earlier').click();
    await saving;
    let after;
    await soon(
        'Day 2 moved earlier: its stops are now the first day’s, saved',
        async () => {
            after = JSON.parse(daysKept());

            return (
                after[0] === before[1] &&
                after[1] === before[0] &&
                (await byTest('day-earlier').isDisabled())
            );
        },
        () => `${JSON.stringify(before)} → ${JSON.stringify(after)}`,
        { timeout: 15000 },
    );
    check(
        'and the day shown is still the one moved, now Day 1',
        await page.getByText('Move Day 1:').isVisible(),
    );
    saving = moved();
    await byTest('day-later').click();
    await saving;
    await soon(
        'moved back later, the trip is as it was',
        async () =>
            JSON.stringify(JSON.parse(daysKept())) === JSON.stringify(before),
        daysKept,
        { timeout: 15000 },
    );

    // A budget: the trip's total held against it, red once past it, kept
    await page.keyboard.press('Escape');
    await until(async () => !(await byTest('trip-budget-fold').isVisible()));
    const spent = await totalOf();
    const setBudget = async (value) => {
        // From closed: pressed while open, the button closes it, and what is
        // typed into the fading popover is never kept (#196)
        if (await byTest('trip-budget-fold').isVisible()) {
            await page.keyboard.press('Escape');
            await byTest('trip-budget-fold').waitFor({ state: 'hidden' });
        }
        await byTest('open-settings').click();
        await byTest('trip-budget-fold').waitFor();
        await until(popoverStill);
        if (!(await byTest('trip-budget-input').isVisible())) {
            await byTest('trip-budget-fold').locator('summary').click();
        }
        await byTest('trip-budget-input').fill(value);
        await byTest('trip-budget-input').press('Tab');
        await page.keyboard.press('Escape');
        await until(
            async () => !(await byTest('trip-budget-fold').isVisible()),
        );
    };
    const filled = () =>
        byTest('trip-budget-bar')
            .locator('div')
            .evaluate((el) => ({
                width: parseFloat(el.style.width),
                red: el.classList.contains('bg-destructive'),
            }));
    const roomy = Math.round(spent * 4);
    await setBudget(String(roomy));
    let bar;
    await soon(
        'under a budget: the total is shown of it, a quarter filled, and what is left',
        async () => {
            bar = await filled();

            return (
                /of /.test(await byTest('trip-budget').innerText()) &&
                Math.abs(bar.width - (spent / roomy) * 100) < 0.5 &&
                !bar.red &&
                (await byTest('trip-left').isVisible())
            );
        },
        async () =>
            `${spent} of ${roomy}: ${JSON.stringify(bar)}, ${await byTest(
                'trip-budget',
            )
                .innerText()
                .catch(() => 'no budget')}`,
    );
    const tight = Math.max(1, Math.floor(spent / 2));
    const budgetSaved = page.waitForResponse(
        (response) =>
            new URL(response.url()).pathname === tripPath &&
            ['PUT', 'PATCH'].includes(response.request().method()) &&
            (response.request().postData() ?? '').includes(`"budget":${tight}`),
        { timeout: 20000 },
    );
    await setBudget(String(tight));
    await soon(
        'past it: the bar full and red, and how far over',
        async () => {
            bar = await filled();
            const over = Number(
                (
                    (await byTest('trip-over').innerText()).match(
                        /[\d,.]+/,
                    )?.[0] ?? '0'
                ).replace(/,/g, ''),
            );

            return (
                bar.width === 100 &&
                bar.red &&
                Math.abs(over - (spent - tight)) < 1
            );
        },
        async () =>
            `${spent} of ${tight}: ${JSON.stringify(bar)}, ${await byTest(
                'trip-over',
            )
                .innerText()
                .catch(() => 'no over')}`,
    );
    await page.screenshot({ path: `${SHOTS}/trip-budget.png` });
    check('and the trip saves its budget', (await budgetSaved).ok());
    await reopen(page);
    await soon(
        'and keeps it',
        async () => (await byTest('trip-over').count()) === 1,
        '',
        { timeout: 15000 },
    );
    await setBudget('');
    await soon(
        'emptied, there is no budget',
        async () =>
            (await byTest('trip-budget').count()) === 0 &&
            (await byTest('trip-budget-bar').count()) === 0,
    );

    // A copy of it, from the same menu: opened as a trip of its own, the same plan
    await page.keyboard.press('Escape');
    await until(async () => !(await byTest('trip-calendar').isVisible()));
    await byTest('open-settings').click();
    await byTest('trip-make-copy').click();
    await page.waitForURL(
        (url) =>
            /^\/trips\/[A-Za-z0-9]+$/.test(url.pathname) &&
            !url.pathname.endsWith(tripRef),
        { timeout: 15000 },
    );
    const copyPath = new URL(page.url()).pathname;
    afterwards(() => removeAt(page, copyPath));
    await soon(
        'a copy opens, called so, costing the same in the trip’s own money',
        async () =>
            (await byTest('trip-title').inputValue()) === `${title} (copy)` &&
            Math.abs((await totalOf()) - inBaht) < 0.01,
        async () =>
            `${await byTest('trip-title').inputValue()} | ${await totalOf()} (was ${inBaht})`,
        { timeout: 15000 },
    );
    await page.screenshot({ path: `${dir}/copy.png` });

    // The settings at a phone's width, to look at
    await page.keyboard.press('Escape');
    await until(async () => !(await byTest('trip-calendar').isVisible()));
    await page.setViewportSize({ width: 390, height: 844 });
    await byTest('trip-details').click();
    await byTest('open-settings').click();
    await byTest('trip-calendar').waitFor();
    await until(popoverStill);
    await page.screenshot({ path: `${dir}/settings-phone.png` });
} catch (error) {
    app.problems.push(`threw: ${error.message.split('\n')[0].slice(0, 200)}`);
}

// A trip page joins its live channel as it opens; leaving it moments later
// closes the socket mid-handshake (as in maps.mjs)
app.problems.splice(
    0,
    app.problems.length,
    ...app.problems.filter(
        (problem) => !/failed: WebSocket is closed/.test(problem),
    ),
);

process.exitCode = (await app.done()) ? 1 : 0;
