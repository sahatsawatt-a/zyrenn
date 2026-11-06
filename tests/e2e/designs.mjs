// Designs (#96): a new design is a box drawn at once; a slider changes its
// size and its text; written text builds a case with a hole, posts and a
// cut-out label; a problem is said by its line and goes there when clicked;
// it saves, and goes out to the Drive as STL and as 3MF, both of which open
// in the viewer; the list shows its picture; a note shows it live. Then on
// a phone: the part on top, the builder or (behind Code) the text below.
import {
    SHOTS,
    look,
    makeNote,
    open,
    removeAt,
    runBoard,
    steady,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Case ${RUN}`;

const CASE = `// A case for a sensor board
let wall = 2 from 1 to 4
let w = 60 from 30 to 150
let d = 40
let h = 25
case: box w, d, h round 3
inside: hole box w - 2 * wall, d - 2 * wall, h at 0, 0, wall
post: cylinder 6, 5 hole 2.5 at 0, 0, wall repeat 2 every w - 14 along x repeat 2 every d - 14 along y
usb: hole box 12, wall * 3, 7 at 0, -d / 2, wall + 4
label: hole text "ZYR" size 8 depth 0.8 at 0, 0, 0`;

const sourceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
        ),
    );

/**
 * The design page builds its shape as it opens, which can hold the page long
 * enough that the live socket's first handshake is cut off and made again
 * (with the text open as much as with the builder): not what these checks
 * are about.
 */
const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

/** The design's text, put in place of what the field holds. */
const write = async (page, text) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(text);
};

const failedDesk = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const stats = byTest('design-stats');
        const preview = '[data-test="design-preview"]';

        // ---------------------------------------------------- A new one
        await page.getByRole('button', { name: 'New design' }).first().click();
        await page.waitForURL(/\/designs\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/designs/${ref}`));

        await soon(
            'a new design is a box, drawn at once with its size',
            async () =>
                (await stats.innerText().catch(() => '')).startsWith(
                    '60 × 40 × 25 mm',
                ) && ((await look(page, preview))?.drawn ?? 0) > 200,
            async () => stats.innerText().catch(() => 'no stats'),
        );
        await byTest('design-title').fill(TITLE);

        // This suite writes the text: behind Code since the builder (#98),
        // a choice kept for the person, so put back for the next run
        afterwards(() =>
            tinker(
                `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->update(['design_code' => false]); echo 'ok';`,
            ),
        );
        await byTest('design-code-toggle').click();
        await page.locator('.cm-content').waitFor();

        // ------------------------------------------------- A slider
        const width = byTest('size-width');
        await width.focus();
        await page.keyboard.press('End');
        await soon(
            'its width slider makes it wider, and writes the new width in its text',
            async () =>
                (await stats.innerText()).startsWith('200 × 40 × 25 mm') &&
                (await page.locator('.cm-content').innerText()).includes(
                    'let width = 200 from 20 to 200',
                ),
            () => stats.innerText(),
        );

        // ----------------------------------------------- Written text
        await write(page, CASE);
        await soon(
            'written text builds a case: hollow, with posts, a USB hole and a label cut under it',
            async () => {
                const said = await stats.innerText();
                const cm3 = Number(/· ([\d.,]+) cm³/.exec(said)?.[1]);

                return (
                    said.startsWith('60 × 40 × 25 mm') && cm3 > 12 && cm3 < 16
                );
            },
            () => stats.innerText(),
        );
        check(
            'with nothing wrong in it',
            (await byTest('design-problems').count()) === 0,
        );
        check(
            'and a slider for each size given a range, none for the rest',
            (await byTest('size-wall').count()) === 1 &&
                (await byTest('size-w').count()) === 1 &&
                (await byTest('size-d').count()) === 0,
        );
        await page.screenshot({ path: `${SHOTS}/designs-case.png` });

        const withHoles = await look(page, preview);
        await byTest('design-holes').click();
        await soon(
            'the holes, drawn faint, can be hidden',
            async () => (await look(page, preview)).hash !== withHoles.hash,
        );
        await byTest('design-holes').click();

        // ------------------------------------------------- A problem
        await page.locator('.cm-content').click();
        await page.keyboard.press('ControlOrMeta+End');
        await page.keyboard.insertText('\nlid: box 10, 10, q');
        const problems = byTest('design-problems');
        await soon(
            'a problem is said by its line',
            async () =>
                (await problems.innerText().catch(() => '')).includes(
                    'Line 11: lid\'s height: "q" is not a size of this design',
                ),
            () => problems.innerText().catch(() => 'none'),
        );
        await page.locator('.cm-content').press('ControlOrMeta+Home');
        await problems.getByRole('button').first().click();
        await soon('and clicked, the cursor goes to it', async () =>
            (await page.locator('.cm-activeLine').innerText()).startsWith(
                'lid:',
            ),
        );
        await write(page, CASE);
        await problems.waitFor({ state: 'detached' });

        // ------------------------------------------------------ Kept
        await soon(
            'it saves itself',
            async () =>
                (await byTest('design-save-state').getAttribute(
                    'data-state',
                )) === 'saved',
        );
        const kept = await until(async () => {
            const now = sourceOf(ref);

            return now === CASE ? now : null;
        });
        check('as it was written', kept === CASE);

        // ------------------------------------------- Out for printing
        for (const [format, test] of [
            ['stl', 'export-stl-drive'],
            ['3mf', 'export-3mf-drive'],
            ['glb', 'export-glb-drive'],
        ]) {
            await byTest('design-export').click();
            await byTest(test).click();
            const toast = page.getByText(`${TITLE}.${format} is in the Drive.`);
            await toast.waitFor();
            afterwards(() =>
                tinker(
                    `App\\Models\\Drive\\DriveFile::where('name', '${TITLE}.${format}')->get()->each->forceDelete();`,
                ),
            );
            await page
                .getByRole('button', { name: 'Look at it' })
                .last()
                .click();
            const shown = page.locator(
                '[data-test="viewer-model"] [data-test="model-viewer"]',
            );
            await soon(
                `exported as ${format.toUpperCase()} to the Drive, it opens in the viewer at its size`,
                async () =>
                    (await shown.getAttribute('data-state')) === 'ready' &&
                    (await shown.innerText()).includes('60 × 40 × 25 mm'),
                async () =>
                    `${await shown.getAttribute('data-state')} ${await shown.innerText()}`,
            );
            await page.keyboard.press('Escape');
            await shown.waitFor({ state: 'detached' });
        }

        // --------------------------------------------------- By hand
        // Opened again: as it was kept, and with no word left over the tools
        await open(page, `${base}/designs/${ref}`);
        await soon('opened again, it is as it was kept', async () =>
            (await stats.innerText().catch(() => '')).startsWith(
                '60 × 40 × 25 mm',
            ),
        );
        const lineOf = async (name) =>
            (await page.locator('.cm-content').innerText())
                .split('\n')
                .find((line) => line.startsWith(`${name}:`)) ?? '';
        /**
         * Drags a handle of the part chosen away from the gizmo's middle, as
         * a hand would: the gizmo turns its handles to face the camera, so
         * "away" is the way to make it bigger or move it along.
         */
        const drag = async (axis, distance) => {
            const [at, middle] = await until(() =>
                page.evaluate((axis) => {
                    const handles = document.querySelector(
                        '[data-test="design-preview"] canvas',
                    )?.__handles;
                    const at = handles?.aim(axis);
                    const middle = handles?.aim('XYZ');

                    return at && middle ? [at, middle] : null;
                }, axis),
            );
            const length = Math.hypot(at.x - middle.x, at.y - middle.y) || 1;
            const [dx, dy] = [
                ((at.x - middle.x) / length) * distance,
                ((at.y - middle.y) / length) * distance,
            ];
            await page.mouse.move(at.x, at.y);
            await page.mouse.down();
            await page.mouse.move(at.x + dx / 2, at.y + dy / 2, { steps: 5 });
            await page.mouse.move(at.x + dx, at.y + dy, { steps: 5 });
            await page.mouse.up();
        };

        await byTest('hand-add').click();
        await byTest('hand-add-box').click();
        await soon(
            'a box is added beside the case, chosen',
            async () =>
                /^box: box 20, 20, 20 at \d+, 0, 0$/.test(
                    await lineOf('box'),
                ) &&
                (await byTest('hand-chosen').innerText()).startsWith('box'),
            () => lineOf('box'),
        );
        const added = await lineOf('box');
        const xOf = (line) => Number(/ at (-?[\d.]+),/.exec(line)?.[1]);

        await drag('X', 90);
        await soon(
            'its arrow drags it along, and its line says where to',
            async () => {
                const now = await lineOf('box');

                return (
                    xOf(now) !== xOf(added) && / at -?[\d.]+, 0, 0$/.test(now)
                );
            },
            () => lineOf('box'),
        );

        await byTest('hand-size').click();
        await drag('Z', 70);
        await soon(
            'sized by hand, it grows taller in its line',
            async () =>
                Number(
                    /^box: box 20, 20, ([\d.]+)/.exec(await lineOf('box'))?.[1],
                ) > 20,
            () => lineOf('box'),
        );
        await byTest('hand-move').click();

        await byTest('hand-hole').click();
        await soon('made a hole', async () =>
            (await lineOf('box')).startsWith('box: hole box'),
        );
        await byTest('hand-copy').click();
        await soon(
            'copied beside itself, the copy chosen',
            async () =>
                (await lineOf('box2')).startsWith('box2: hole box') &&
                (await byTest('hand-chosen').innerText()).startsWith('box2'),
        );
        await byTest('hand-remove').click();
        await soon(
            'and the copy taken away',
            async () => (await lineOf('box2')) === '',
        );

        // A click on the case chooses the part under it, and the text goes there
        // -- once what was just taken away is drawn gone and the view is still
        await steady(async () => (await look(page, preview))?.hash);
        const canvas = await page
            .locator('[data-test="design-preview"] canvas')
            .boundingBox();
        await page.mouse.click(
            canvas.x + canvas.width * 0.42,
            canvas.y + canvas.height * 0.62,
        );
        await soon(
            'a click on the case chooses the part there, and its line',
            async () => {
                const chosen = (
                    await byTest('hand-chosen')
                        .innerText()
                        .catch(() => '')
                ).split(/\s/)[0];
                const line = await page
                    .locator('.cm-activeLine')
                    .innerText()
                    .catch(() => '');

                return (
                    chosen !== '' &&
                    chosen !== 'box' &&
                    line.startsWith(`${chosen}:`)
                );
            },
            async () =>
                `${await byTest('hand-chosen')
                    .innerText()
                    .catch(() => 'none')} / ${await page
                    .locator('.cm-activeLine')
                    .innerText()
                    .catch(() => '')}`,
        );
        await page.screenshot({ path: `${SHOTS}/designs-by-hand.png` });

        // ------------------------------------------------- The list
        await open(page, `${base}/designs?q=${RUN}`);
        const card = page.locator(`a[href$="/designs/${ref}"] img`);
        await soon(
            'the list shows a picture of it',
            async () =>
                (await card.count()) === 1 &&
                ((await card.getAttribute('src')) ?? '').startsWith(
                    'data:image/png',
                ),
        );

        // --------------------------------------------------- A note
        const note = await makeNote(
            ctx,
            `Design note ${RUN}`,
            `The case.\n\n\`\`\`model\ndesign: ${ref}\nname: ${TITLE}\n\`\`\`\n`,
        );
        await open(page, `${base}/notes/${note}`);
        const stage = '[data-test="model-block-stage"]';
        await soon(
            'a note shows the design, built as it is now',
            async () =>
                (await page
                    .locator(`${stage} [data-test="design-preview"]`)
                    .getAttribute('data-state')
                    .catch(() => null)) === 'ready' &&
                ((await look(page, stage))?.drawn ?? 0) > 100,
        );
        check(
            'with a way to open it',
            (
                await byTest('model-block-open-design').getAttribute('href')
            )?.endsWith(`/designs/${ref}`),
        );
        await page.screenshot({ path: `${SHOTS}/designs-note.png` });
        quiet(ctx);
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);

        await page.getByRole('button', { name: 'New design' }).first().click();
        await page.waitForURL(/\/designs\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/designs/${ref}`));

        await soon(
            'on a phone the part is drawn on top',
            async () =>
                (await byTest('design-preview').getAttribute('data-state')) ===
                    'ready' && (await byTest('design-stats').isVisible()),
        );
        const top = await byTest('design-preview').boundingBox();
        check(
            'the full width, under half the height',
            top.width >= 380 && top.height < 844 / 2,
            `${top.width}×${top.height}`,
        );
        check(
            'the builder below it first, the text shut away',
            (await byTest('design-builder').isVisible()) &&
                !(await page.locator('.cm-editor').isVisible()),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->update(['design_code' => false]); echo 'ok';`,
            ),
        );
        await byTest('design-code-toggle').click();
        await soon('then its text, behind Code', () =>
            page.locator('.cm-editor').isVisible(),
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/designs-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
