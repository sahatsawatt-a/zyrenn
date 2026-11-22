// Laser CAD (#97): a new drawing is a board on a sheet; a plate and a circle
// drawn on it are cut into one outline, measured in millimetres; it goes out
// as SVG and DXF at the sheet's size; a box with finger joints is laid out on
// the sheet; and the plate is made a 3D design as thick as the sheet. Then on
// a phone.
import {
    SHOTS,
    boardKept,
    boardOn,
    removeAt,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Plate ${RUN}`;

/** What the Drive has kept under a name, as text. */
const driveText = (name) =>
    JSON.parse(
        tinker(
            `$f = App\\Models\\Drive\\DriveFile::where('name', '${name}')->latest('id')->first(); echo json_encode($f ? Illuminate\\Support\\Facades\\Storage::disk('local')->get($f->path) : null);`,
        ),
    );

const failedDesk = await runBoard(
    '/cad',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);

        // ------------------------------------------------- A new drawing
        await byTest('cad-new').click();
        await page.getByLabel('Title').fill(TITLE);
        await byTest('cad-new-make').click();
        await page.waitForURL(/\/cad\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/boards/${ref}`));

        const board = boardOn(page);
        await board.ready();
        const kept = () => boardKept(page, ref);
        const sheet = (await kept()).sheet;
        check(
            'a new drawing is a board on its sheet: 300 × 200 mm, locked',
            sheet?.width === 3000 &&
                sheet?.height === 2000 &&
                sheet?.locked === true,
            JSON.stringify(sheet && [sheet.width, sheet.height, sheet.locked]),
        );
        check(
            'with no slides or presenting: it is for drawing',
            (await page.getByRole('button', { name: /Present/ }).count()) === 0,
        );

        // ------------------------------------- A plate with a hole in it
        const drag = async (tool, [x1, y1], [x2, y2]) => {
            await board.pick(tool);
            const from = await board.screenOf(x1, y1);
            const to = await board.screenOf(x2, y2);
            await page.mouse.move(from.x, from.y);
            await page.mouse.down();
            await page.mouse.move(to.x, to.y, { steps: 8 });
            await page.mouse.up();
        };

        await drag('rect', [200, 200], [1200, 900]);
        await page.keyboard.press('Escape');
        await drag('ellipse', [600, 450], [800, 650]);
        await page.screenshot({ path: `${SHOTS}/cad-circle.png` });
        await soon(
            'the circle drawn, measured in millimetres',
            async () =>
                (await byTest('cad-width')
                    .first()
                    .inputValue()
                    .catch(() => '')) === '20',
            () =>
                byTest('cad-width')
                    .first()
                    .inputValue()
                    .catch(() => 'none'),
        );
        // The plate too: Shift and its row in the layers
        await page
            .locator('[data-test="layers"] .layers-row', { hasText: 'Rect' })
            .click({ modifiers: ['Shift'] });
        await byTest('cad-cut').click();
        const cut = await until(async () => {
            const items = Object.values(await kept()).filter(
                (item) => item.id !== 'sheet',
            );

            return items.length === 1 && items[0].kind === 'path'
                ? items[0]
                : null;
        });
        check(
            'cut out, plate and circle are one outline: a 100 × 70 mm path, a cut',
            Math.round(cut.width) === 1000 &&
                Math.round(cut.height) === 700 &&
                cut.laser === 'cut',
            JSON.stringify([cut.width, cut.height, cut.laser]),
        );
        await page.screenshot({ path: `${SHOTS}/cad-plate.png` });

        // ----------------------------------------- Out for the laser
        for (const format of ['svg', 'dxf']) {
            await byTest('cad-export').click();
            await byTest(`cad-${format}-drive`).click();
            await page
                .getByText(`${TITLE}.${format} is in the Drive.`)
                .waitFor();
            afterwards(() =>
                tinker(
                    `App\\Models\\Drive\\DriveFile::where('name', '${TITLE}.${format}')->get()->each->forceDelete();`,
                ),
            );
        }
        const svg = driveText(`${TITLE}.svg`) ?? '';
        check(
            'as SVG: the sheet’s size in mm, the cut a red hairline, the hole in it',
            svg.includes(
                'width="300mm" height="200mm" viewBox="0 0 300 200"',
            ) &&
                svg.includes('stroke="#ff0000" stroke-width="0.01"') &&
                (svg.match(/ Z/g) ?? []).length === 2,
            svg.slice(0, 400),
        );
        const dxf = driveText(`${TITLE}.dxf`) ?? '';
        check(
            'as DXF: two closed outlines on the CUT layer',
            (dxf.match(/\nPOLYLINE\n8\nCUT\n/g) ?? []).length === 2 &&
                dxf.trim().endsWith('EOF'),
        );

        // ------------------------------------- An SVG drawn elsewhere
        // A red 30 × 20 mm rectangle to cut and a blue 50 mm line to score,
        // in an SVG sized in millimetres
        await page.keyboard.press('Escape');
        const { writeFileSync, mkdtempSync } = await import('node:fs');
        const { tmpdir } = await import('node:os');
        const path = await import('node:path');
        const drawn = path.join(
            mkdtempSync(path.join(tmpdir(), 'cad-svg-')),
            'drawn.svg',
        );
        writeFileSync(
            drawn,
            '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="100mm" viewBox="0 0 100 100">' +
                '<g transform="translate(10,10)"><rect x="0" y="0" width="30" height="20" fill="none" stroke="#ff0000"/></g>' +
                '<line x1="10" y1="60" x2="60" y2="60" stroke="#0000ff"/></svg>',
        );
        const before = Object.keys(await kept()).length;
        await byTest('cad-svg-file').setInputFiles(drawn);
        const brought =
            (await until(async () => {
                const items = Object.values(await kept());

                return items.length >= before + 2 ? items : null;
            }).catch(() => null)) ?? [];
        const newCut = brought.find(
            (item) => item.laser === 'cut' && Math.round(item.width) === 300,
        );
        const newScore = brought.find((item) => item.laser === 'score');
        check(
            'an SVG drawn elsewhere comes in by its colours, to the millimetre: a 30 × 20 mm cut and a 50 mm score',
            !!newCut &&
                Math.round(newCut.height) === 200 &&
                !!newScore &&
                Math.round(newScore.width) === 500 &&
                !/Z/.test(newScore.d ?? ''),
            JSON.stringify(
                brought
                    .filter((item) => item.laser)
                    .map((item) => [
                        item.laser,
                        Math.round(item.width),
                        Math.round(item.height),
                    ]),
            ),
        );
        await page.screenshot({ path: `${SHOTS}/cad-svg-in.png` });

        // The plate's own DXF, sent out above, brought back: where it was
        const sentOut = path.join(
            mkdtempSync(path.join(tmpdir(), 'cad-dxf-')),
            'plate.dxf',
        );
        writeFileSync(sentOut, dxf);
        await byTest('cad-svg-file').setInputFiles(sentOut);
        const back = await until(async () =>
            Object.values(await kept()).find(
                (item) => item.text === 'plate.dxf · cut',
            ),
        ).catch(() => null);
        check(
            'a DXF this drawing sent out comes back where it was, the plate’s size to the kerf',
            !!back &&
                Math.abs(back.width - cut.width) <= 2 &&
                Math.abs(back.height - cut.height) <= 2 &&
                Math.abs(back.x - cut.x) <= 2 &&
                Math.abs(back.y - cut.y) <= 2,
            JSON.stringify(
                back && [
                    [back.x, back.y, back.width, back.height].map(Math.round),
                    [cut.x, cut.y, cut.width, cut.height].map(Math.round),
                ],
            ),
        );

        // ------------------------------------------------------- A box
        await page.keyboard.press('Escape');
        await byTest('cad-box').click();
        for (const [field, value] of [
            ['width', '60'],
            ['depth', '40'],
            ['height', '30'],
        ]) {
            await byTest(`box-${field}`).fill(value);
        }
        // Laid out only, this one: not opened in 3D
        await byTest('box-built').click();
        await byTest('box-make').click();
        const panels = await until(async () => {
            const items = Object.values(await kept()).filter(
                // The box's panels, not the SVG and DXF brought in before
                (item) =>
                    item.kind === 'path' &&
                    item.text &&
                    !/\.(svg|dxf) · /.test(item.text),
            );

            return items.length === 6 ? items : null;
        });
        check(
            'the box maker lays six finger-jointed panels on the sheet, all cuts',
            panels.every((item) => item.laser === 'cut') &&
                panels
                    .map((item) => item.text)
                    .sort()
                    .join() === 'back,bottom,front,left,lid,right',
            panels.map((item) => item.text).join(),
        );
        await page.screenshot({ path: `${SHOTS}/cad-box.png` });

        // ------------------------------------- Arranged on the sheet
        // Everything on it so far -- the plate, what was brought in, the
        // box's panels -- side by side, 3 mm apart, inside the sheet
        await page.keyboard.press('Escape');
        await byTest('cad-sheet').click();
        await byTest('cad-arrange-gap').fill('3');
        await byTest('cad-arrange-gap').press('Tab');
        await byTest('cad-arrange').click();
        const overlapsIn = (parts) =>
            parts.flatMap((a, i) =>
                parts
                    .slice(i + 1)
                    .filter(
                        (b) =>
                            a.x < b.x + b.width - 1 &&
                            b.x < a.x + a.width - 1 &&
                            a.y < b.y + b.height - 1 &&
                            b.y < a.y + a.height - 1,
                    )
                    .map((b) => `${a.text || a.kind}/${b.text || b.kind}`),
            );
        let lastSeen = [];
        // until hands back its last answer, null, when the time is up
        const arranged =
            (await until(async () => {
                const all = await kept();
                const parts = Object.values(all).filter(
                    (item) => item.id !== 'sheet' && item.kind !== 'arrow',
                );
                const inside = (item) =>
                    item.x >= all.sheet.x + 29 &&
                    item.y >= all.sheet.y + 29 &&
                    item.x + item.width <= all.sheet.x + all.sheet.width - 29 &&
                    item.y + item.height <= all.sheet.y + all.sheet.height - 29;
                lastSeen = parts;

                // Saved as arranged: inside, and nothing on anything else
                return parts.length &&
                    parts.every(inside) &&
                    overlapsIn(parts).length === 0
                    ? parts
                    : null;
            }).catch(() => null)) ?? lastSeen;
        const overlapping = overlapsIn(arranged);
        check(
            'arranged, every part sits inside the sheet 3 mm in, and none overlaps another',
            arranged.length >= 9 && overlapping.length === 0,
            `${arranged.length} parts; overlapping: ${overlapping.join(', ') || 'none'}`,
        );
        await page.screenshot({ path: `${SHOTS}/cad-arranged.png` });
        await page.keyboard.press('Escape');

        // ---------------------------------------------------- In 3D
        await page.keyboard.press('Escape');
        // The plate alone, by its row in the layers
        await page
            .locator('[data-test="layers"] .layers-row', { hasText: 'Path' })
            .first()
            .click();
        await byTest('cad-to-3d').click();
        await page.waitForURL(/\/designs\/[A-Za-z0-9]+$/);
        const design = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/designs/${design}`));
        await soon(
            'made 3D, the plate is a design as thick as the sheet, its hole through it',
            async () =>
                (
                    await byTest('design-stats')
                        .innerText()
                        .catch(() => '')
                ).startsWith('100 × 70 × 3 mm'),
            () =>
                byTest('design-stats')
                    .innerText()
                    .catch(() => 'none'),
        );
        await page.screenshot({ path: `${SHOTS}/cad-3d.png` });

        // ------------------------------------------- Stitched, for leather
        await page.goBack();
        await board.ready();
        await page
            .locator('[data-test="layers"] .layers-row', { hasText: 'Path' })
            .first()
            .click();
        await byTest('cad-stitch').click();
        await byTest('cad-stitch-add').click();
        const stitched = await until(async () => {
            const paths = Object.values(await kept()).filter(
                (item) => item.kind === 'path' && !item.text,
            );

            return paths.length === 2 ? paths : null;
        });
        const holes = Math.max(
            ...stitched.map((item) => (item.d.match(/M/g) ?? []).length),
        );
        check(
            // 316 mm round the plate's inset edge, 82 round its hole's: 79 and 20
            'stitch holes: a ring inside the plate’s edge and round its hole, about 4 mm apart',
            holes >= 95 && holes <= 103,
            `${holes} holes`,
        );

        // ------------------------------------ A box round a board, built
        await page.keyboard.press('Escape');
        await byTest('cad-box').click();
        await byTest('box-round').click();
        await page.getByRole('option', { name: 'Arduino Uno R3' }).click();
        await soon('round an Uno, the box is sized to it', async () =>
            (await byTest('box-round-size').innerText()).startsWith(
                '76.6 × 61.3 × 28.6 mm',
            ),
        );
        await byTest('box-make').click();
        await page.waitForURL(/\/designs\/[A-Za-z0-9]+$/);
        const built = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/designs/${built}`));
        await soon(
            'and built in 3D: the panels put together round the board',
            async () =>
                (
                    await byTest('design-stats')
                        .innerText()
                        .catch(() => '')
                )
                    // With its lid lifted 20 mm off, to see in
                    .startsWith('76.6 × 61.3 × 48.6 mm'),
            () =>
                byTest('design-stats')
                    .innerText()
                    .catch(() => 'none'),
        );
        await page.screenshot({ path: `${SHOTS}/cad-built.png` });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/cad',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        await page.locator('[data-test="cad-new"]').click();
        await page.locator('[data-test="cad-new-make"]').click();
        await page.waitForURL(/\/cad\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/boards/${ref}`));

        await soon('on a phone the drawing opens, its bar to hand', () =>
            page.locator('[data-test="cad-export"]').isVisible(),
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/cad-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
