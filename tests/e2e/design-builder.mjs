// A design built by hand (#98): it opens on the builder, the text shut away
// behind Code. A shape is added from the palette; a part picked in the list
// gets a panel whose fields take numbers or formulas and write them into
// its line, comments and formulas elsewhere kept; a wrong formula is said
// and not written; a part is made a hole, moved up, renamed and hidden;
// sizes are renamed (every formula follows), given a slider, added and
// taken away. Code opens the text, and stays open for the person after a
// reload. Then on a phone: the parts folded, a part's panel as a sheet.
import {
    SHOTS,
    open,
    quiet,
    reopen,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

const CASE = [
    '// A case for a sensor board',
    'let wall = 2 from 1 to 4',
    'let w = 60',
    'let d = 40',
    'case: box w, d, 25 round 3 // the body',
    'inside: hole box w - 2 * wall, d - 2 * wall, 25 at 0, 0, wall',
    'post: cylinder 6, 5 hole 2.5 at 0, 0, wall repeat 2 every w - 16 along x',
    'usb: box 12, 10, 6 at 0, -d / 2, 5',
].join('\n');

/** A design of the test account's, with this text; its ref_id. */
const makeDesign = (afterwards, title) => {
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${title}', 'source' => ${JSON.stringify(CASE)}]); echo $u->designs()->where('title', '${title}')->value('ref_id');`,
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); App\\Models\\User::where('email', '${OWNER}')->update(['design_code' => false]); echo 'ok';`,
        ),
    );

    return ref;
};

const sourceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
        ),
    );

/** Waits for the saved text to hold each of `lines`; answers with it, or throws with what it holds. */
const saved = async (ref, ...lines) => {
    const text = await until(() => {
        const now = sourceOf(ref);

        return lines.every((line) => now.split('\n').includes(line))
            ? now
            : null;
    });

    if (!text) {
        throw new Error(
            `never saved ${lines.join(' / ')}; it holds: ${sourceOf(ref).replace(/\n/g, ' | ')}`,
        );
    }

    return text;
};

const failedDesk = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(afterwards, `Builder ${RUN}`);
        // A field of the part panel, by its test name
        const field = (id) => page.locator(`[data-test="${id}"] input`);
        const setField = async (id, text) => {
            await field(id).fill(text);
            await field(id).press('Enter');
        };

        await open(page, `${base}/designs/${ref}`);
        await byTest('design-builder').waitFor();
        check(
            'it opens on the builder, the text shut away behind Code',
            (await page.locator('.cm-editor').count()) === 0 &&
                (await byTest('design-code-toggle').getAttribute(
                    'aria-pressed',
                )) === 'false',
        );

        // ---------------------------------------------- From the palette
        await byTest('palette-cylinder').click();
        await byTest('part-row-cylinder').waitFor();
        check(
            'a shape from the palette is a new part, picked, with its panel',
            (await byTest('part-row-cylinder').getAttribute('data-chosen')) ===
                'true' && (await field('part-arg-0').inputValue()) === '20',
        );
        await until(() =>
            sourceOf(ref).includes('\ncylinder: cylinder 20, 20 at '),
        );

        // A tube: the points it runs through, x, y, z each, and how thick
        await byTest('palette-tube').click();
        await byTest('part-row-tube').waitFor();
        check(
            'a tube from the palette shows its points, x, y, z, and its thickness',
            (await page.getByText('Point 1 x').count()) === 1 &&
                (await field('part-option-thick').inputValue()) === '1',
        );
        await page.getByRole('button', { name: 'A point' }).click();
        await until(() =>
            sourceOf(ref).includes(
                '\ntube: tube 0, 0, 0; 0, 0, 10; 5, 0, 15; 10, 0, 10; 15, 0, 5 thick 1 at ',
            ),
        );
        await byTest('palette-coil').click();
        await byTest('part-row-coil').waitFor();
        await soon(
            'built, a tube and a coil have nothing wrong with them',
            async () => (await byTest('design-problems').count()) === 0,
        );

        // ----------------------------------------------- A part's fields
        await byTest('part-row-post').locator('button').first().click();
        await soon(
            'a part picked in the list opens its panel',
            async () =>
                (await page.locator('[data-test="part-name"]').inputValue()) ===
                'post',
        );
        await setField('part-arg-0', 'wall * 3');
        await setField('part-at-y', 'd / 4');
        const text = await saved(
            ref,
            'post: cylinder wall * 3, 5 hole 2.5 at 0, d / 4, wall repeat 2 every w - 16 along x',
        );
        check(
            "each field is written into the part's line; other lines and comments stay",
            text.split('\n')[4] === 'case: box w, d, 25 round 3 // the body' &&
                text.startsWith('// A case for a sensor board\n'),
            text,
        );
        check(
            'a formula shows what it comes to',
            (await byTest('part-arg-0').innerText()).includes('= 6'),
            await byTest('part-arg-0').innerText(),
        );

        await setField('part-at-x', 'nope + 1');
        await soon('a wrong formula is said, and not written', async () =>
            (await byTest('part-at-x').innerText()).includes(
                '"nope" is not a size of this design',
            ),
        );
        check(
            'the text keeps what it had',
            sourceOf(ref).includes('at 0, d / 4, wall'),
        );
        await field('part-at-x').fill('0');
        await field('part-at-x').press('Enter');

        await byTest('part-hole').click();
        await saved(
            ref,
            'post: hole cylinder wall * 3, 5 hole 2.5 at 0, d / 4, wall repeat 2 every w - 16 along x',
        );
        check('a part is made a hole in one click', true);

        // ------------------------------------------------ The parts' order
        await byTest('part-menu-usb').click();
        await byTest('part-up').click();
        await until(() => {
            const order = sourceOf(ref)
                .split('\n')
                .map((line) => line.split(':')[0]);

            return order.indexOf('usb') < order.indexOf('post');
        });
        check('a part is moved up the list, and so up the text', true);

        await byTest('part-row-usb').locator('button').first().click();
        await page.locator('[data-test="part-name"]').fill('port');
        await page.locator('[data-test="part-name"]').press('Enter');
        await saved(ref, 'port: box 12, 10, 6 at 0, -d / 2, 5');
        await byTest('part-row-port').waitFor();
        check('renamed, it is still picked', true);

        await byTest('part-hide-port').click();
        check(
            'a part hidden is faint in the list, and the text keeps it',
            (await byTest('part-hide-port').getAttribute('aria-pressed')) ===
                'true' && sourceOf(ref).includes('port: box'),
        );
        await byTest('part-hide-port').click();
        await page.screenshot({ path: `${SHOTS}/design-builder.png` });

        // ------------------------------------------------------ Sizes
        const sizeName = page.locator('[data-size-name="d"]');
        await sizeName.fill('deep');
        await sizeName.press('Enter');
        const renamed = await saved(
            ref,
            'let deep = 40',
            'case: box w, deep, 25 round 3 // the body',
        );
        check(
            'a size renamed: every formula that uses it follows',
            renamed.includes(
                'inside: hole box w - 2 * wall, deep - 2 * wall',
            ) && !/\bd\b/.test(renamed.replace(/^\/\/.*$/m, '')),
            renamed,
        );
        check(
            'a size in use cannot be taken away',
            await byTest('size-delete-deep').isDisabled(),
        );

        await byTest('size-slider-deep').click();
        await saved(ref, 'let deep = 40 from 0 to 80');
        await byTest('size-deep').waitFor();
        check('a size is given a slider, from nought to twice it', true);

        await byTest('size-add').click();
        await saved(ref, 'let size = 10');
        await byTest('size-delete-size').click();
        await until(() => !sourceOf(ref).includes('let size ='));
        check('a new size is added, and one unused taken away', true);

        // ------------------------------------------------------ Code
        await byTest('design-code-toggle').click();
        await page.locator('.cm-content').waitFor();
        check(
            'Code opens the text, the same design',
            (await page.locator('.cm-content').innerText()).includes(
                'let deep = 40 from 0 to 80',
            ),
        );
        await until(
            () =>
                tinker(
                    `echo App\\Models\\User::where('email', '${OWNER}')->value('design_code') ? 'yes' : 'no';`,
                ) === 'yes',
        );
        await reopen(page);
        await page.locator('.cm-content').waitFor();
        check(
            'and stays open for the person when the page is opened again',
            (await byTest('design-builder').count()) === 0,
        );
        await byTest('design-code-toggle').click();
        await byTest('design-builder').waitFor();
        quiet(ctx);
    },
    { width: 1280, height: 900, canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(afterwards, `Builder phone ${RUN}`);

        await open(page, `${base}/designs/${ref}`);
        await byTest('design-builder').waitFor();
        check(
            'on a phone the parts start folded',
            (await byTest('part-row-case').count()) === 0,
        );
        await byTest('design-parts').locator('[data-fold-toggle]').click();
        await byTest('part-row-post').locator('button').first().click();
        const sheet = byTest('design-part-sheet');
        await sheet.waitFor();
        const box = await sheet.boundingBox();
        const top = await byTest('design-preview').boundingBox();
        check(
            "a part's panel comes up as a sheet, the part still in sight above it",
            box.width <= 390 && box.y > top.y + top.height / 2,
            `${box.y} ${top.y + top.height}`,
        );
        await sheet
            .locator('[data-test="part-more"] [data-fold-toggle]')
            .click();
        await soon('its rare settings wait behind More', () =>
            byTest('part-mirror-x').isVisible(),
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/design-builder-phone.png` });
        await byTest('design-part-close').click();
        await sheet.waitFor({ state: 'detached' });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
