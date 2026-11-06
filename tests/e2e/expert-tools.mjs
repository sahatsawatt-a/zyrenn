// More controls for people who know their field: a design's material and infill,
// a laser job's length and time, a circuit as a SPICE netlist, places as GPX, and
// a browser check's retries.
import {
    open,
    quiet,
    runBoard,
    SHOTS,
    steady,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
const made = (tool, args) =>
    tinker(
        `$u = ${user}; Illuminate\\Support\\Facades\\Auth::setUser($u); $a = app(${tool}::class)->handle(new Laravel\\Mcp\\Request(json_decode(base64_decode('${Buffer.from(JSON.stringify(args)).toString('base64')}'), true))); echo $a instanceof Laravel\\Mcp\\ResponseFactory ? $a->responses()->map(fn ($x) => (string) $x->content())->implode('') : (string) $a->content();`,
    );
const refIn = (answer) => /"ref_id":"([a-z0-9]+)"/.exec(answer)?.[1];

await runBoard(
    '/designs',
    async (b) => {
        const { page, check, soon, afterwards } = b;
        const base = new URL(page.url()).origin;
        const test = (name) => page.locator(`[data-test="${name}"]`);

        // ---- Designs: what it weighs, in what, how full ----
        const design = refIn(
            made('App\\Mcp\\Tools\\Designs\\CreateDesign', {
                title: `Cube ${RUN}`,
                source: 'cube: box 10, 10, 10',
            }),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Design\\Design::where('ref_id', '${design}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/designs/${design}`);
        const stats = test('design-stats');
        await soon(
            'a centimetre cube of PLA weighs 1.2 g',
            async () => /about 1\.2 g of PLA/.test(await stats.innerText()),
            async () => stats.innerText(),
            { timeout: 30000 },
        );
        await test('design-material').click();
        await test('design-material-pick').click();
        await page.getByRole('option', { name: /^Steel/ }).click();
        await soon(
            'in steel, about 7.85 g',
            async () =>
                /about 7\.[89] g of Steel/.test(await stats.innerText()),
            async () => stats.innerText(),
        );
        await test('design-infill').fill('50');
        await test('design-infill').press('Tab');
        // Half full inside, the outside solid to 0.8 mm: 7.85 × (0.48 + 0.52 / 2)
        await soon(
            'half full with solid walls, 5.8 g',
            async () => /about 5\.8 g of Steel/.test(await stats.innerText()),
            async () => stats.innerText(),
        );
        // No solid walls: the whole volume at the infill, 3.9 g
        await test('design-walls').fill('0');
        await test('design-walls').press('Tab');
        await soon(
            'no solid walls, 3.9 g',
            async () => /about 3\.9 g of Steel/.test(await stats.innerText()),
            async () => stats.innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/expert-design-material.png` });
        // Left as PLA and solid for whoever opens one next on this browser
        await page.evaluate(() =>
            localStorage.removeItem('zyrenn.design.material'),
        );
        await page.keyboard.press('Escape');

        // ---- Circuits: a SPICE netlist ----
        const circuit = refIn(
            made('App\\Mcp\\Tools\\Boards\\CreateCircuit', {
                title: `Spice ${RUN}`,
                circuit: 'V1: 9V\nR1: 330\nD1: led red\nV1 -- R1 -- D1 -- V1',
            }),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${circuit}')->first()?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/circuits/${circuit}`);
        await page.evaluate(() => {
            navigator.clipboard.writeText = async (text) => {
                window.__copied = text;
            };
        });
        await test('board-circuit').click();
        await test('circuit-copy-spice').click();
        const spice = await until(() =>
            page.evaluate(() => window.__copied ?? null),
        );
        check(
            'a circuit copies as a SPICE netlist',
            /^V1 \S+ \S+ DC 9$/m.test(spice) &&
                /^R1 \S+ \S+ 330$/m.test(spice) &&
                /^D1 \S+ \S+ LEDMOD$/m.test(spice) &&
                spice.trimEnd().endsWith('.end'),
            spice,
        );
        await page.keyboard.press('Escape');

        // ---- Maps: places as GPX ----
        const list = `GPX ${RUN}`;
        afterwards(() =>
            tinker(
                `$l = App\\Models\\Map\\PlaceList::where('name', '${list}')->first(); $l?->places()->delete(); $l?->delete(); echo 'ok';`,
            ),
        );
        await open(page, `${base}/maps`);
        await test('places').waitFor();
        await test('places-import').setInputFiles({
            name: 'trail.gpx',
            mimeType: 'application/gpx+xml',
            buffer: Buffer.from(`<?xml version="1.0"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="13.75" lon="100.5"><name>กาแฟ &amp; cake</name><desc>Open late</desc><type>${list}</type></wpt>
  <trk><trkseg><trkpt lat="1" lon="2"/></trkseg></trk>
</gpx>`),
        });
        await soon(
            'a GPX waypoint comes in, in the list it names, a track left out and counted',
            async () =>
                tinker(
                    `$p = App\\Models\\Map\\PlaceList::where('name', '${list}')->first()?->places()->first(); echo $p ? $p->name.'|'.round($p->lat, 2).'|'.round($p->lng, 1) : '';`,
                ) === 'กาแฟ & cake|13.75|100.5',
            '',
            { timeout: 15000 },
        );
        // The page's own list has it once its import says so: the export is
        // made from that list, so it waits for it as a person would
        await page.getByText(/Added 1 place/).waitFor({ timeout: 15000 });
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            test('places-export-gpx').click(),
        ]);
        const { readFileSync } = await import('node:fs');
        const written = readFileSync(await download.path(), 'utf8');
        check(
            'and goes out again as GPX',
            download.suggestedFilename() === 'places.gpx' &&
                written.includes('lat="13.75" lon="100.5"') &&
                written.includes('กาแฟ &amp; cake'),
            written.slice(-300),
        );

        // ---- Laser CAD: how far the laser goes, how long that takes ----
        await open(page, `${base}/cad`);
        await test('cad-new').click();
        await page.getByLabel('Title').fill(`Job ${RUN}`);
        await test('cad-new-make').click();
        await page.waitForURL(/\/cad\/[A-Za-z0-9]+$/);
        const drawing = page.url().split('/').pop();
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${drawing}')->first()?->delete(); echo 'ok';`,
            ),
        );
        made('App\\Mcp\\Tools\\Boards\\UpdateBoard', {
            ref_id: drawing,
            add_items: [
                { kind: 'rect', x: 100, y: 100, width: 400, height: 300 },
            ],
        });
        await open(page, page.url());
        await b.ready();
        await test('cad-sheet').click();
        const measures = test('cad-job-measures');
        await measures.waitFor();
        const secondsIn = (text) => {
            const minutes = /(\d+) min/.exec(text)?.[1] ?? 0;
            const seconds = /(\d+) s\b/.exec(text)?.[1] ?? 0;

            return Number(minutes) * 60 + Number(seconds);
        };
        const before = secondsIn(await measures.innerText());
        check(
            'a laser job says how far it cuts and how long that takes',
            before > 0 && /^Cuts \d/.test(await measures.innerText()),
            await measures.innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/expert-cad-job.png` });
        await test('cad-passes').fill('2');
        await test('cad-passes').press('Tab');
        await soon('two passes take twice as long', async () => {
            const now = secondsIn(await measures.innerText());

            return Math.abs(now - before * 2) <= 1;
        });
        // Held by four 0.5 mm tabs: the cut 2 mm shorter, the file in four runs
        const cutsIn = (text) => Number(/Cuts ([\d.]+) mm/.exec(text)?.[1]);
        const whole = cutsIn(await measures.innerText());
        await test('cad-tabs').fill('4');
        await test('cad-tabs').press('Tab');
        await test('cad-tab-width').fill('0.5');
        await test('cad-tab-width').press('Tab');
        await soon(
            'four 0.5 mm tabs cut 2 mm less',
            async () =>
                Math.abs(cutsIn(await measures.innerText()) - (whole - 2)) <= 1,
            async () => `${whole} mm, then ${await measures.innerText()}`,
        );
        await page.keyboard.press('Escape');
        await test('cad-export').click();
        const [tabbed] = await Promise.all([
            page.waitForEvent('download'),
            test('cad-svg').click(),
        ]);
        const { readFileSync: readTabbed } = await import('node:fs');
        const svg = readTabbed(await tabbed.path(), 'utf8');
        const cutPaths =
            (/<g id="cut"[^>]*>([\s\S]*?)<\/g>/.exec(svg)?.[1] ?? '').match(
                /M/g,
            )?.length ?? 0;
        check(
            'and the file has the outline in four runs',
            cutPaths === 4,
            `${cutPaths} pieces in the cut layer`,
        );
        // The export menu gone, the sheet's settings open again for what follows
        await until(async () => !(await test('cad-svg').isVisible()));
        await test('cad-sheet').click();
        await test('cad-tabs').waitFor();
        await test('cad-tabs').fill('0');
        await test('cad-tabs').press('Tab');
        await soon(
            'no tabs again, the whole outline',
            async () =>
                Math.abs(cutsIn(await measures.innerText()) - whole) <= 1,
        );

        // Each kind of line its own: the cut at twice the job's speed takes
        // half the time, and its power is noted in the file
        const lines = test('cad-lines');
        check(
            'each kind of line’s own settings are folded away',
            (await lines.isVisible()) &&
                !(await test('cad-line-cut-speed').isVisible()),
        );
        await lines.locator('summary').click();
        // The job at 20 mm/s, as a known start
        const jobSpeed = 20;
        await test('cad-speed').fill(String(jobSpeed));
        await test('cad-speed').press('Tab');
        const timed = secondsIn(
            await steady(async () => {
                const text = await measures.innerText();

                return secondsIn(text) > 0 ? text : null;
            }),
        );
        const setLine = async (name, value) => {
            await test(name).fill(value);
            await test(name).dispatchEvent('change');
        };
        await setLine('cad-line-cut-speed', String(jobSpeed * 2));
        await soon(
            'the cut at twice the speed takes half the time',
            async () =>
                Math.abs(secondsIn(await measures.innerText()) - timed / 2) <=
                1,
            async () => `${timed} s, then ${await measures.innerText()}`,
        );
        await setLine('cad-line-cut-power', '80');
        await page.keyboard.press('Escape');
        await test('cad-export').click();
        const [noted] = await Promise.all([
            page.waitForEvent('download'),
            test('cad-svg').click(),
        ]);
        const notedSvg = readTabbed(await noted.path(), 'utf8');
        check(
            'and the file says the cut’s own speed and power',
            notedSvg.includes(`Cut: ${jobSpeed * 2} mm/s, 80% power.</desc>`),
            /<desc>[^<]*<\/desc>/.exec(notedSvg)?.[0],
        );
        await until(async () => !(await test('cad-svg').isVisible()));
        await test('cad-sheet').click();
        await test('cad-lines').waitFor();
        if (!(await test('cad-line-cut-speed').isVisible())) {
            await test('cad-lines').locator('summary').click();
        }
        await setLine('cad-line-cut-speed', '');
        await setLine('cad-line-cut-power', '');
        await soon(
            'emptied, the cut goes at the job’s speed again',
            async () =>
                Math.abs(secondsIn(await measures.innerText()) - timed) <= 1,
        );

        // Kept as one's own material, it comes back with its figures
        afterwards(() =>
            tinker(
                `${user}->forceFill(['cad_materials' => null])->save(); echo 'ok';`,
            ),
        );
        await test('cad-sheet-thickness').fill('4.5');
        await test('cad-sheet-thickness').press('Tab');
        await test('cad-passes').fill('3');
        await test('cad-passes').press('Tab');
        await test('cad-material-keep').click();
        const naming = page.getByRole('dialog');
        await naming.getByRole('textbox').fill(`Birch ${RUN}`);
        await naming.getByRole('button', { name: 'Keep' }).click();
        await soon('a material can be kept as one’s own', () =>
            tinker(
                `echo json_encode(${user}->fresh()->cad_materials);`,
            ).includes(`Birch ${RUN}`),
        );
        const kept = JSON.parse(
            tinker(`echo json_encode(${user}->fresh()->cad_materials);`),
        )[0];
        check(
            'with its thickness, its speed and its passes',
            kept.thickness === 4.5 && kept.passes === 3 && kept.speed > 0,
            JSON.stringify(kept),
        );
        await page.keyboard.press('Escape');
        await page.evaluate(() => localStorage.removeItem('zyrenn.cad.laser'));
        await page.reload();
        await test('cad-sheet').click();
        await test('cad-material').click();
        await page.getByRole('option', { name: `Birch ${RUN}` }).click();
        await soon(
            'chosen on another visit, its figures come back',
            async () =>
                (await test('cad-sheet-thickness').inputValue()) === '4.5' &&
                (await test('cad-passes').inputValue()) === '3',
        );
        await page.keyboard.press('Escape');
        // Leaving a page whose live connection hadn't finished opening
        quiet(b);
    },
    { width: 1400, height: 900, canvas: false },
);
