// A design previewed (#99): Preview pauses every change -- no tools, no
// picks, the builder faded and out of reach -- and shows it turned by hand
// (jumping to a side at a click), or from four sides or every side at once,
// each named; a view clicked is looked at from there. Done brings the
// builder back, and nothing was changed. Then on a phone: the part gets the
// room, four views two across.
import { look, open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';
const CASE = [
    'let w = 60',
    'case: box w, 40, 25 round 3',
    'inside: hole box w - 4, 36, 25 at 0, 0, 2',
    'usb: hole box 12, 10, 6 at 0, -20, 5',
    'label: hole text "ZYR" size 8 depth 0.8 at 0, 0, 0',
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

const sourceOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Design\\Design::where('ref_id', '${ref}')->value('source'));`,
        ),
    );

/** The design page's live socket may be cut off as the shape builds on opening (see design-builder.mjs). */
const quiet = ({ problems }) =>
    problems.splice(
        0,
        problems.length,
        ...problems.filter(
            (problem) => !/failed: WebSocket is closed/.test(problem),
        ),
    );

/** Every picture of the views shown, drawn. */
const drawn = (page, count) =>
    page.evaluate(
        (count) =>
            [
                ...document.querySelectorAll('[data-test="design-views"] img'),
            ].filter((img) => img.complete && img.naturalWidth > 0).length ===
            count,
        count,
    );

const failedDesk = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(afterwards, `Preview ${RUN}`);
        const stage = '[data-test="design-preview"]';

        await open(page, `${base}/designs/${ref}`);
        await soon(
            'the design is drawn',
            async () =>
                (await byTest('design-preview').getAttribute('data-state')) ===
                    'ready' && ((await look(page, stage))?.drawn ?? 0) > 200,
        );

        // ------------------------------------------------- Paused
        await byTest('design-preview-toggle').click();
        await byTest('design-paused').waitFor();
        check(
            'in Preview the tools go, and the builder is faded and out of reach',
            (await byTest('hand-tools').count()) === 0 &&
                (await byTest('design-palette').evaluate(
                    (palette) => palette.closest('[inert]') !== null,
                )),
        );

        // ------------------------------------------- Turned by hand
        const first = await look(page, stage);
        await byTest('look-from-top').click();
        await soon(
            'a side clicked turns it to look from there',
            async () => (await look(page, stage)).hash !== first.hash,
        );
        const fromTop = await look(page, stage);
        await byTest('look-from-front').click();
        await soon(
            'and another, from somewhere else again',
            async () =>
                ![first.hash, fromTop.hash].includes(
                    (await look(page, stage)).hash,
                ),
        );

        // ------------------------------------------ From several sides
        await byTest('look-four').click();
        await soon('four views at once, each drawn', () => drawn(page, 4));
        check(
            'front, right, top and 3D, each named',
            (
                await byTest('design-views')
                    .locator('button span')
                    .allInnerTexts()
            ).join(',') === 'Front,Right,Top,3D',
        );
        await page.screenshot({ path: `${SHOTS}/design-preview-four.png` });

        await byTest('look-six').click();
        await soon('every side, and 3D', () => drawn(page, 7));
        const pictures = await page.evaluate(() =>
            [
                ...document.querySelectorAll('[data-test="design-views"] img'),
            ].map((img) => img.src.length),
        );
        check(
            'each a picture of its own',
            new Set(pictures).size === 7,
            pictures.join(' '),
        );

        await byTest('design-view-bottom').click();
        await byTest('look-turn').waitFor();
        await soon(
            'a view clicked is looked at from there, to turn by hand',
            async () =>
                (await byTest('design-views').count()) === 0 &&
                (await byTest('look-turn').getAttribute('aria-selected')) ===
                    'true',
        );

        // ------------------------------------------------------- Done
        await byTest('design-preview-toggle').click();
        await byTest('hand-tools').waitFor();
        check(
            'Done brings the builder back, and nothing was changed',
            (await byTest('design-paused').count()) === 0 &&
                sourceOf(ref) === CASE,
        );
        quiet(ctx);
    },
    { width: 1280, height: 900, canvas: false },
);

const failedPhone = await runBoard(
    '/designs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const ref = makeDesign(afterwards, `Preview phone ${RUN}`);

        await open(page, `${base}/designs/${ref}`);
        await soon(
            'the design is drawn',
            async () =>
                (await byTest('design-preview').getAttribute('data-state')) ===
                'ready',
        );
        const before = await byTest('design-preview').boundingBox();
        await byTest('design-preview-toggle').click();
        await soon(
            'in Preview the part gets most of the screen',
            async () =>
                (await byTest('design-preview').boundingBox()).height >
                before.height * 1.4,
        );
        await byTest('look-four').click();
        await soon('four views, drawn', () => drawn(page, 4));
        const [a, b, c] = await Promise.all(
            ['front', 'right', 'top'].map((name) =>
                byTest(`design-view-${name}`).boundingBox(),
            ),
        );
        check(
            'two across',
            Math.abs(a.y - b.y) < 2 && c.y > a.y + a.height - 2,
            `${a.x},${a.y} ${b.x},${b.y} ${c.x},${c.y}`,
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/design-preview-phone.png` });
        quiet(ctx);
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
