// A part in a note: a ```part fence draws the part from the Parts page in 3D,
// named, with what it is rated for and the way to its page; /part picks one
// by searching and writes the fence. Then on a phone.
import {
    SHOTS,
    makeNote,
    open,
    runBoard,
    saved,
    slash,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

const fenceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->value('content')));`,
        ),
    );

const failedDesk = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;

        const ref = await makeNote(
            ctx,
            `Part ${RUN}`,
            'A bulb, warming up.\n\n```part\npart: bb_bulb\nvalue: 6V 0.1A\n```\n\nA display.\n\n```part\npart: display_5161as\n```\n',
        );
        await open(page, `${base}/notes/${ref}`);
        await page.waitForSelector('.ProseMirror');
        await saved(page);
        const view = byTest('part-block-view').first();
        await soon(
            'a ```part fence is the part, drawn in 3D',
            async () =>
                (await view.locator('[data-state="ready"]').count()) > 0,
        );
        check(
            'named with its value',
            (await byTest('part-block-title').first().innerText()).includes(
                '6V 0.1A',
            ),
            await byTest('part-block-title').first().innerText(),
        );
        check(
            'with its ratings and the way to its Parts page',
            (await byTest('part-ratings').count()) === 2 &&
                (
                    await byTest('part-ratings-page')
                        .first()
                        .getAttribute('href')
                ).includes('bb_bulb'),
        );

        check(
            'a system part is found by its folder name, without "system:"',
            (await byTest('part-block-missing').count()) === 0 &&
                (await byTest('part-block-title').nth(1).innerText()).length >
                    2,
            await byTest('part-block-title').allInnerTexts(),
        );

        // ------------------------------------------------- /part
        await page.locator('.ProseMirror p').last().click();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await slash(page, 'part', 'Part');
        await byTest('part-block-find').fill('servo');
        await byTest('part-block-pick-bb_servo').click();
        await soon(
            '/part, searched and picked, puts the part in the note',
            async () => (await byTest('part-block-title').count()) === 3,
        );
        await saved(page);
        const markdown = await until(async () => {
            const now = fenceOf(ref);

            return now.includes('part: bb_servo') ? now : null;
        });
        check(
            'kept as a fence, as Markdown says it',
            markdown.includes('```part\npart: bb_servo\n```'),
            markdown,
        );
        await page.screenshot({
            path: `${SHOTS}/note-part.png`,
            fullPage: true,
        });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = await makeNote(
            ctx,
            `Part phone ${RUN}`,
            '```part\npart: bb_servo\n```\n',
        );
        await open(page, `${base}/notes/${ref}`);
        const view = page.locator('[data-test="part-block-view"]');
        await soon(
            'on a phone the part is drawn',
            async () =>
                (await view.locator('[data-state="ready"]').count()) > 0,
        );
        const shape = await view.boundingBox();
        check(
            'it fits the page',
            shape.x >= 0 && shape.x + shape.width <= 390,
            `${shape.x} ${shape.width}`,
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/note-part-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
