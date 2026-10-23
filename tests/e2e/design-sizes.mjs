// A design's numbers set without typing (#101): a number steps up and down
// by its buttons, its keys and its label dragged; a size is picked from a
// list and shown as a chip; quick maths makes w - 2 * wall in three clicks;
// a number made a size of its own is offered to the other fields with that
// number; a formula typed suggests the sizes, and a slip is put right in a
// click. Each is written into the text as the language reads it. Then on a
// phone: a size picked from the field's menu.
import { open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const CASE = [
    'let wall = 2',
    'let w = 60',
    'let width = 40',
    'case: box w, width, 25',
    'post: cylinder 6, 5 hole 2.5 at 0, 0, 0',
    'usb: hole box 12, 10, 6 at 0, -20, 2.5',
].join('\n');

/** A design of the test account's, with this text; its ref_id. */
const makeDesign = (afterwards, title) => {
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${title}', 'source' => ${JSON.stringify(CASE)}]); echo $u->designs()->where('title', '${title}')->value('ref_id');`,
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
        ),
    );

    return ref;
};

/** The design's text as the app has kept it, asked through the page: quicker than tinker. */
const sourceOf = (page, ref) =>
    page.evaluate(
        async (ref) =>
            (
                await (
                    await fetch(`/designs/${ref}/source`, {
                        headers: { Accept: 'application/json' },
                    })
                ).json()
            ).source,
        ref,
    );

/** Waits for the saved text to hold `line`; answers with the text, or throws with what it holds. */
const saved = async (page, ref, line) => {
    const text = await until(
        async () => {
            const now = await sourceOf(page, ref);

            return now.split('\n').includes(line) ? now : null;
        },
        { every: 150 },
    );

    if (!text) {
        // Its own part's line, as it is: errors are cut short when said
        const part = line.split(':')[0];
        const now = (await sourceOf(page, ref))
            .split('\n')
            .find((each) => each.startsWith(`${part}:`));
        throw new Error(`never saved "${line}"; it is "${now}"`);
    }

    return text;
};

/** The design page's live socket may be cut off as the shape builds on opening (see design-builder.mjs). */
const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

const failedDesk = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const field = (id) => byTest(id);
        const menu = async (id) => {
            await field(id).locator('[data-test="formula-menu"]').click();
            await byTest('formula-menu-content').waitFor();
        };
        const shut = async () => {
            await page.keyboard.press('Escape');
            await byTest('formula-menu-content').waitFor({ state: 'detached' });
        };
        const base = new URL(page.url()).origin;
        const ref = makeDesign(afterwards, `Sizes ${RUN}`);

        await open(page, `${base}/designs/${ref}`);
        await byTest('part-row-post').locator('button').first().click();
        await byTest('part-panel').waitFor();

        // ------------------------------------------------- Stepped
        await field('part-arg-0').locator('[data-test="formula-up"]').click();
        await saved(page, ref, 'post: cylinder 7, 5 hole 2.5 at 0, 0, 0');
        await field('part-arg-0').locator('input').press('ArrowDown');
        await field('part-arg-0').locator('input').press('ArrowDown');
        await saved(page, ref, 'post: cylinder 5, 5 hole 2.5 at 0, 0, 0');
        check(
            'a number steps up by its button and down by the arrow keys',
            true,
        );

        const label = await field('part-arg-1').locator('label').boundingBox();
        await page.mouse.move(label.x + 10, label.y + label.height / 2);
        await page.mouse.down();
        await page.mouse.move(label.x + 70, label.y + label.height / 2, {
            steps: 8,
        });
        await page.mouse.up();
        await saved(page, ref, 'post: cylinder 5, 15 hole 2.5 at 0, 0, 0');
        check('its label dragged sideways steps it, a step for 6 px', true);

        // -------------------------------------------- A size, picked
        await menu('part-arg-0');
        check(
            "the menu lists the design's sizes with their values",
            (await byTest('formula-use-wall').innerText()).replace(
                /\s+/g,
                ' ',
            ) === 'wall 2',
        );
        await byTest('formula-use-wall').click();
        await saved(page, ref, 'post: cylinder wall, 15 hole 2.5 at 0, 0, 0');
        await soon(
            'a size picked shows as a chip, with its value',
            async () =>
                (
                    await field('part-arg-0')
                        .locator('[data-size="wall"]')
                        .innerText()
                        .catch(() => '')
                ).replace(/\s+/g, '') === 'wall2',
        );

        // ------------------------------- w - 2 * wall in three clicks
        await menu('part-at-x');
        await byTest('formula-use-w').click();
        await menu('part-at-x');
        await byTest('formula-minus-wall').click();
        await byTest('formula-minus-wall').click();
        await saved(
            page,
            ref,
            'post: cylinder wall, 15 hole 2.5 at w - 2 * wall, 0, 0',
        );
        check(
            'quick maths: w, then wall taken away twice, is w - 2 * wall',
            (await byTest('formula-now').innerText()) === 'w - 2 * wall',
        );
        await byTest('formula-half').click();
        await saved(
            page,
            ref,
            'post: cylinder wall, 15 hole 2.5 at (w - 2 * wall) / 2, 0, 0',
        );
        await shut();
        check(
            'halved, it keeps its brackets, and its sizes show as chips',
            (await field('part-at-x').locator('[data-size]').count()) === 2,
        );

        // ------------------------------------------ Made a size
        await menu('part-option-hole');
        await byTest('formula-make-size').click();
        const made = await saved(
            page,
            ref,
            'post: cylinder wall, 15 hole post_hole at (w - 2 * wall) / 2, 0, 0',
        );
        check(
            'a number made a size of its own, named for its part, with a slider',
            made.includes('let post_hole = 2.5 from 0 to 5'),
            made,
        );
        await page
            .getByRole('button', { name: 'Use post_hole there too' })
            .click();
        await saved(page, ref, 'usb: hole box 12, 10, 6 at 0, -20, post_hole');
        check(
            'and the other field with the same number is given it too; post stays picked, though a line was written above it',
            (await page.locator('[data-test="part-name"]').inputValue()) ===
                'post',
        );

        // ------------------------------------------------- Typed
        const y = field('part-at-y').locator('input');
        await y.fill('');
        await y.pressSequentially('wa');
        await soon('typing suggests the sizes that start so', async () =>
            (await byTest('formula-suggestions').innerText()).includes('wall'),
        );
        await y.press('Tab');
        await y.press('Enter');
        await saved(
            page,
            ref,
            'post: cylinder wall, 15 hole post_hole at (w - 2 * wall) / 2, wall, 0',
        );
        check('Tab takes the size suggested', true);

        await field('part-at-z').locator('input').fill('wdith / 4');
        await soon(
            'a slip is caught as it is typed, with the size meant',
            async () =>
                (
                    await byTest('formula-meant')
                        .innerText()
                        .catch(() => '')
                ).startsWith('width'),
        );
        await byTest('formula-meant').click();
        await saved(
            page,
            ref,
            'post: cylinder wall, 15 hole post_hole at (w - 2 * wall) / 2, wall, width / 4',
        );
        check('and put right in a click', true);
        await page.screenshot({ path: `${SHOTS}/design-sizes.png` });
        quiet(ctx);
    },
    { width: 1280, height: 900, canvas: false },
);

const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(afterwards, `Sizes phone ${RUN}`);

        await open(page, `${base}/designs/${ref}`);
        await byTest('design-parts').locator('[data-fold-toggle]').click();
        await byTest('part-row-post').locator('button').first().click();
        const sheet = byTest('design-part-sheet');
        await sheet.waitFor();
        await sheet
            .locator('[data-test="part-arg-1"] [data-test="formula-menu"]')
            .click();
        // Measured while it is open: it fits the screen
        const box = await byTest('formula-menu-content').boundingBox();
        await byTest('formula-use-w').click();
        await saved(page, ref, 'post: cylinder 6, w hole 2.5 at 0, 0, 0');
        check('on a phone a size is picked from the field’s menu', true);
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check(
            'nothing runs off the side',
            wide <= 390 && box.x >= 0 && box.x + box.width <= 390,
            `${wide}`,
        );
        await page.screenshot({ path: `${SHOTS}/design-sizes-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
