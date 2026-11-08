// A design's build guide (#156) and its parts to make (#157): the real-parts
// car's guide opened from Export, its steps in order, played and pulled
// apart, filmed into the Drive; the SCARA arm's links out as STLs; a plate
// with holes sent to a new Laser CAD drawing. Then the guide on a phone.
import { readFileSync } from 'node:fs';
import { open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

// The robots' samples, read as the app has them
const SAMPLES = readFileSync(
    new URL('../../resources/js/features/robots/samples.ts', import.meta.url),
    'utf8',
);
const sample = (key) =>
    new RegExp(`key: '${key}',[\\s\\S]*?source: \`([\\s\\S]*?)\`,`).exec(
        SAMPLES,
    )[1];

const makeDesign = (afterwards, title, source) => {
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${title}', 'source' => ${JSON.stringify(source)}]); echo $u->designs()->where('title', '${title}')->value('ref_id');`,
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
        ),
    );

    return ref;
};

const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

/** A slider set, as a hand moving it would: its value, then "input". */
const slide = (locator, value) =>
    locator.evaluate((input, to) => {
        input.value = String(to);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);

/** The design open and built: Export can be pressed. */
const opened = async (page, url) => {
    await open(page, url);
    const exporting = page.locator('[data-test="design-export"]');
    await exporting.waitFor();
    await until(async () => !(await exporting.isDisabled()), {
        timeout: 20000,
    });
};

const failedDesk = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const car = `Guide car ${RUN}`;
        const carRef = makeDesign(afterwards, car, sample('real_car'));

        // ------------------------------------------------ The build guide
        await opened(page, `${base}/designs/${carRef}`);
        await byTest('design-export').click();
        await byTest('export-guide').click();
        const guide = byTest('design-guide');
        await soon(
            'the car’s guide is built, a step for each thing fitted',
            async () => Number(await guide.getAttribute('data-steps')) >= 10,
            '',
            { timeout: 20000 },
        );
        const steps = await byTest('guide-steps').locator('li').allInnerTexts();
        const titles = steps.map((text) => text.replace(/^\d+\s*/, '').trim());
        check(
            'it starts with the chassis, the Uno’s standoffs just before the Uno, motors before wheels',
            titles[0] === 'Start with the chassis' &&
                titles[titles.indexOf('Fit the Arduino Uno R3') - 1] ===
                    'Fit 4 × M3 × 10 hex standoffs' &&
                titles.indexOf('Fit the TT gear motors (2)') <
                    titles.indexOf('Fit the TT motor wheels (2)'),
            titles.join(' | '),
        );

        const stage = byTest('guide-stage').locator('canvas');
        const together = await stage.screenshot();
        await slide(byTest('guide-apart'), 1);
        await soon(
            'pulled apart, the parts move',
            async () => !(await stage.screenshot()).equals(together),
        );
        await page.screenshot({ path: `${SHOTS}/design-guide-apart.png` });
        await slide(byTest('guide-apart'), 0);

        await byTest('guide-pace-fast').click();
        await byTest('guide-play').click();
        const current = async () =>
            Number(await guide.getAttribute('data-current'));
        await soon(
            'played, it goes through the steps in turn, the one being done lit',
            async () =>
                (await current()) >= 3 &&
                (await byTest(`guide-step-${await current()}`).getAttribute(
                    'aria-current',
                )) === 'step',
            '',
            { timeout: 10000 },
        );
        await page.screenshot({ path: `${SHOTS}/design-guide-playing.png` });
        await soon(
            'and stops at the end, everything in',
            async () =>
                (await current()) === -1 &&
                (await byTest('guide-play').innerText()).includes('Play'),
            '',
            { timeout: 30000 },
        );

        const video = `${car} build guide`;
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('name', 'like', '${video}.%')->get()->each->forceDelete(); echo 'ok';`,
            ),
        );
        await byTest('guide-video').click();
        await page
            .getByText(`${video}.webm is in the Drive.`)
            .waitFor({ timeout: 30000 });
        // The Drive makes a WebM MP4 in place, to play everywhere: either
        const stored = JSON.parse(
            tinker(
                `echo json_encode(App\\Models\\Drive\\DriveFile::where('name', 'like', '${video}.%')->first(['name', 'size', 'mime']));`,
            ),
        );
        check(
            'filmed, the guide is a video in the Drive',
            stored?.size > 10000 && (stored?.mime ?? '').startsWith('video/'),
            JSON.stringify(stored),
        );
        await page.keyboard.press('Escape');
        await guide.waitFor({ state: 'detached' });

        // ------------------------------------------------ Parts to make
        await byTest('design-export').click();
        await byTest('export-parts').click();
        const parts = byTest('parts-to-make');
        await soon(
            'the car’s parts to make: what is drawn, not what is bought',
            async () => Number(await parts.getAttribute('data-count')) === 3,
            '',
            { timeout: 20000 },
        );
        const names = await parts
            .locator('[data-test^="make-part-"]')
            .evaluateAll((rows) => rows.map((row) => row.dataset.name));
        check(
            'each once, its copies counted',
            names.join(',') === 'chassis,ir_posts × 2,ir_boards × 2',
            names.join(','),
        );
        check(
            'its acrylic deck is a 3 mm plate to cut',
            (await byTest('make-part-0').getAttribute('data-plate')) === '3',
        );
        await page.keyboard.press('Escape');
        await parts.waitFor({ state: 'detached' });

        // --------------------------------------- The arm's links as STLs
        const armRef = makeDesign(
            afterwards,
            `Guide arm ${RUN}`,
            sample('real_arm'),
        );
        await opened(page, `${base}/designs/${armRef}`);
        await byTest('design-export').click();
        await byTest('export-parts').click();
        await soon(
            'the SCARA arm’s parts to make are its plate, links and pen',
            async () => Number(await parts.getAttribute('data-count')) === 5,
            '',
            { timeout: 20000 },
        );
        const [zip] = await Promise.all([
            page.waitForEvent('download'),
            byTest('make-stl-zip').click(),
        ]);
        const [link] = await Promise.all([
            page.waitForEvent('download'),
            byTest('make-stl-1').click(),
        ]);
        check(
            'its links come out as STLs, all in a zip or one by one',
            zip.suggestedFilename() === `Guide arm ${RUN} parts to make.zip` &&
                link.suggestedFilename() === `Guide arm ${RUN} - link1.stl`,
            `${zip.suggestedFilename()} ${link.suggestedFilename()}`,
        );
        await page.keyboard.press('Escape');
        await parts.waitFor({ state: 'detached' });

        // ------------------------------------ A plate with holes, to cut
        const plate = `Guide plate ${RUN}`;
        const plateRef = makeDesign(
            afterwards,
            plate,
            [
                'deck: box 170, 96, 3 round 6 color #bae6fdb0',
                'mounts: hole cylinder 3.2, 5 at 60, 30, -1 mirror x, y',
                'wires: hole box 30, 8, 5 at -40, 0, -1',
            ].join('\n'),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('title', '${plate}, plates')->get()->each->forceDelete(); echo 'ok';`,
            ),
        );
        await opened(page, `${base}/designs/${plateRef}`);
        await byTest('design-export').click();
        await byTest('export-parts').click();
        await soon(
            'a plate with holes is a plate to cut, its holes with it',
            async () =>
                (await byTest('make-part-0').getAttribute('data-holes')) ===
                '5',
            '',
            { timeout: 20000 },
        );
        await byTest('make-laser-3').click();
        await page.waitForURL(/\/cad\/[a-z0-9]{10}/, { timeout: 15000 });
        const drawn = JSON.parse(
            tinker(
                `$b = App\\Models\\Board\\Board::where('title', '${plate}, plates')->firstOrFail(); echo json_encode(['cad' => $b->cad, 'items' => collect($b->content['items'])->map(fn ($i) => [$i['kind'], substr_count($i['d'] ?? '', 'Z'), $i['stroke']])]);`,
            ),
        );
        check(
            'sent to Laser CAD: a new acrylic sheet with the plate as a cut line, its outline and five holes',
            drawn.cad.material === 'acrylic' &&
                drawn.cad.thickness === 3 &&
                JSON.stringify(drawn.items.slice(1)) ===
                    JSON.stringify([['path', 6, '#ff0000']]),
            JSON.stringify(drawn),
        );
        await page.locator('canvas').first().waitFor();
        await page.screenshot({ path: `${SHOTS}/design-guide-laser.png` });
        quiet(ctx);
    },
    { width: 1400, height: 900, canvas: false },
);

const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(
            afterwards,
            `Guide phone ${RUN}`,
            sample('real_car'),
        );

        await opened(page, `${base}/designs/${ref}`);
        await byTest('design-export').click();
        await byTest('export-guide').click();
        await soon(
            'on a phone the guide is built too',
            async () =>
                Number(
                    await byTest('design-guide').getAttribute('data-steps'),
                ) >= 10,
            '',
            { timeout: 20000 },
        );
        const stage = await byTest('guide-stage').boundingBox();
        const list = await byTest('guide-steps').boundingBox();
        const play = await byTest('guide-play').boundingBox();
        check(
            'its stage, its play button and its steps fit the screen, the steps under the stage',
            stage &&
                list &&
                play &&
                stage.width <= 390 &&
                stage.height > 200 &&
                list.y >= stage.y + stage.height &&
                list.y + Math.min(list.height, 80) <= 844 &&
                play.y + play.height <= 844,
            JSON.stringify({ stage, list, play }),
        );
        await page.screenshot({ path: `${SHOTS}/design-guide-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
