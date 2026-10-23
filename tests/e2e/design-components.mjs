// A design used whole in another (#102): picked from the palette's
// package, it comes in as one part -- "component <ref_id>" -- in its own
// colours, its panel saying which design it is. Made a ghost, it is drawn
// see-through and left out of the solid. Undo and redo step through it all,
// by button and by Ctrl+Z.
import { open, quiet, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

/** A design of the test account's, with this text; its ref_id. */
const makeDesign = (afterwards, title, source) => {
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); $u->forceFill(['design_code' => false])->save(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => '${title}', 'source' => ${JSON.stringify(source)}]); echo $u->designs()->where('title', '${title}')->value('ref_id');`,
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Design\\Design::where('ref_id', '${ref}')->delete(); echo 'ok';`,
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

const failed = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const board = makeDesign(
            afterwards,
            `Board ${RUN}`,
            'color: #038683\npcb: box 20, 10, 2\nchip: box 4, 4, 1 at 0, 0, 2 color #111111',
        );
        const box = makeDesign(
            afterwards,
            `Box ${RUN}`,
            'case: box 40, 30, 10\ninside: hole box 36, 26, 10 at 0, 0, 2',
        );
        const line = () =>
            sourceOf(box)
                .split('\n')
                .find((each) => each.includes('component')) ?? '';

        await open(page, `${base}/designs/${box}`);
        await byTest('design-builder').waitFor();

        // ------------------------------------------------- Picked whole
        await byTest('palette-component').click();
        await byTest('design-picker')
            .locator(`button[aria-label="Board ${RUN}"]`)
            .click();
        await soon('the design picked goes in as one part', async () =>
            /^board_\d+: component [a-z0-9]{10} at /.test(line()),
        );
        check(
            'it is that design, by its ref_id',
            line().includes(`component ${board} `),
            line(),
        );
        await soon('its panel says which design it is', async () =>
            (await byTest('part-component').innerText()).includes(
                `Board ${RUN}`,
            ),
        );

        // ------------------------------------------------- Moved, ghosted
        const field = (id) => page.locator(`[data-test="${id}"] input`);
        await field('part-at-x').fill('0');
        await field('part-at-x').press('Enter');
        await field('part-at-z').fill('2');
        await field('part-at-z').press('Enter');
        await soon('it moves like any part', async () =>
            line().includes(' at 0, 0, 2'),
        );
        await byTest('part-more').locator('[data-fold-toggle]').click();
        await soon('Ghost waits behind More', () =>
            byTest('part-ghost').isVisible(),
        );
        await byTest('part-ghost').click();
        await soon('made a ghost, it says so on its line', async () =>
            line().endsWith(' ghost'),
        );

        // ------------------------------------------------- Undo and redo
        await byTest('hand-undo').click();
        await soon(
            'undo takes the ghost away again',
            async () => !line().endsWith(' ghost'),
        );
        await byTest('hand-redo').click();
        await soon('redo puts it back', async () => line().endsWith(' ghost'));
        await page.locator('[data-test="design-preview"] canvas').click();
        await page.keyboard.press('Control+z');
        await soon(
            'Ctrl+Z steps back too',
            async () => !line().endsWith(' ghost'),
        );
        await page.keyboard.press('Control+Shift+z');
        await soon('and Ctrl+Shift+Z on', async () =>
            line().endsWith(' ghost'),
        );

        // ------------------------------------------------- A long list
        const many = makeDesign(
            afterwards,
            `Many ${RUN}`,
            [
                'pcb: box 40, 20, 2',
                ...[1, 2, 3, 4, 5, 6].map(
                    (n) => `pin_${n}: box 1, 1, 6 at ${n * 4 - 14}, 5, 2`,
                ),
                ...[1, 2, 3, 4, 5, 6].map(
                    (n) => `lead_${n}: box 1, 1, 3 at ${n * 4 - 14}, -5, -3`,
                ),
                'label: box 10, 4, 0.2 at 0, 0, 2',
            ].join('\n'),
        );
        await open(page, `${base}/designs/${many}`);
        await byTest('design-builder').waitFor();
        check(
            'a long list folds alike parts into one row each',
            (await byTest('part-group-pin').count()) === 1 &&
                (await byTest('part-row-pin_3').count()) === 0 &&
                (await byTest('part-row-pcb').count()) === 1,
        );
        await byTest('parts-find').fill('lead_4');
        await soon(
            'a part is found by its name',
            async () =>
                (await byTest('part-row-lead_4').isVisible()) &&
                (await byTest('part-row-pcb').count()) === 0,
        );
        await byTest('part-row-lead_4').locator('button').first().click();
        const panel = await byTest('design-part').boundingBox();
        const stage = await byTest('design-preview').boundingBox();
        const listed = await byTest('parts-list').boundingBox();
        check(
            "the part's settings open down the right of the preview, apart from the list, as a board's do",
            panel.x > stage.x + stage.width / 2 &&
                panel.x > listed.x + listed.width,
            `${panel.x} ${stage.x + stage.width / 2}`,
        );
        await byTest('parts-find').fill('');
        await soon(
            'the part picked stays in sight, its group opened',
            async () =>
                (await byTest('part-row-lead_4').isVisible()) &&
                (await byTest('part-row-pin_3').count()) === 0,
        );
        await byTest('part-group-pin').locator('button').nth(1).click();
        await soon('a group hides all its parts at once', async () =>
            (
                await byTest('part-group-pin')
                    .locator('button')
                    .first()
                    .getAttribute('class')
            )?.includes('opacity-45'),
        );
        await byTest('design-part-close').click();
        await soon(
            'its settings close, the part let go',
            async () => (await byTest('design-part').count()) === 0,
        );
        quiet(ctx);
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
