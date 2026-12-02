// Graphics, the Media app's designs: one started from the Big sale template
// at Instagram portrait size; a sticker added, its background's fade taken
// off, a second page from the Quote template; saved by itself, its picture
// in the list. A colour put in the brand kit. Made again at story size; that
// copy exported as a PDF of both pages and a PNG of one, and kept in the
// Drive. In a project, sent to its planner as a post with the pages as its
// pictures. At a phone's width, the page above its tools; on a tablet
// upright too, and on its side the tools beside the page. Changed over MCP
// while it is open, the change arrives.
import { readFileSync } from 'node:fs';
import { open, runBoard, SHOTS, tinker } from './harness.mjs';

const me = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const RUN = Date.now().toString().slice(-6);
const NAME = `Sale ${RUN}`;

await runBoard(
    '/media',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const origin = new URL(page.url()).origin;
        const lastFile = Number(
            tinker(`echo ${me}->driveFiles()->max('id') ?? 0;`),
        );
        const lastGraphic = Number(
            tinker(`echo App\\Models\\Graphic\\Graphic::max('id') ?? 0;`),
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Graphic\\Graphic::where('id', '>', ${lastGraphic})->get()->each->delete(); ` +
                    `${me}->driveFiles()->withTrashed()->where('id', '>', ${lastFile})->get()->each->forceDelete(); ` +
                    `${me}->brandKit()->delete(); ` +
                    `App\\Models\\Project::where('name', 'Graphics ${RUN}')->get()->each->delete(); echo 'ok';`,
            ),
        );
        const graphicOf = (name, what) =>
            tinker(
                `echo json_encode(App\\Models\\Graphic\\Graphic::where('name', '${name}')->latest('id')->first()?->only(${what}));`,
            );
        const saved = () =>
            soon(
                'saved by itself',
                async () =>
                    (await byTest('design-status').getAttribute(
                        'data-status',
                    )) === 'saved',
                '',
                { timeout: 15000 },
            );
        /** A pixel of the page as the stage shows it. */
        const stageAt = (where) =>
            page.evaluate(([x, y]) => {
                const shown = document.querySelector(
                    '[data-test="graphic-stage"] canvas.lower-canvas',
                );
                const copy = document.createElement('canvas');
                copy.width = shown.width;
                copy.height = shown.height;
                const context = copy.getContext('2d', {
                    willReadFrequently: true,
                });
                context.drawImage(shown, 0, 0);

                return [
                    ...context.getImageData(
                        Math.round(x * shown.width),
                        Math.round(y * shown.height),
                        1,
                        1,
                    ).data,
                ];
            }, where);
        const layerRows = page.locator(
            '[data-test="layer-list"] [data-layer-name]',
        );

        // ------------------------------------------- a new design, from a template
        await byTest('media-graphics').click();
        await byTest('graphic-new').waitFor();
        await byTest('graphic-new').click();
        await byTest('graphic-size-ig-portrait').click();
        await byTest('graphic-template-sale').click();
        await byTest('graphic-name').fill(NAME);
        await byTest('graphic-create').click();
        await byTest('design-editor').waitFor();
        await soon(
            'the template is on the page',
            async () =>
                (await byTest('graphic-stage').getAttribute('data-drawn')) ===
                '4',
        );
        const top = await stageAt([0.02, 0.02]);
        check(
            'its background fades from orange',
            top[0] > 200 && top[2] < 100,
            JSON.stringify(top),
        );

        // ------------------------------------------- a sticker, a plain background
        await byTest('design-sticker').first().click();
        await soon(
            'the sticker is a layer of its own',
            async () =>
                (await byTest('graphic-stage').getAttribute('data-drawn')) ===
                '5',
        );
        await byTest('design-fade').uncheck();
        await soon(
            'without its fade, the bottom is the same orange as the top',
            async () => {
                const bottom = await stageAt([0.02, 0.98]);

                return Math.abs(bottom[1] - top[1]) < 12;
            },
        );

        // ------------------------------------------- a second page, from another template
        await byTest('design-page-add').click();
        await soon(
            'a second page',
            async () => (await byTest('design-page').count()) === 2,
        );
        await byTest('design-templates').locator('[data-fold-toggle]').click();
        await byTest('design-template-quote').click();
        await soon(
            'the quote is on the second page',
            async () =>
                (await byTest('graphic-stage').getAttribute('data-drawn')) ===
                '4',
        );
        await byTest('design-tab-layers').click();
        check('its layers are listed', (await layerRows.count()) === 4);
        await byTest('design-tab-design').click();
        await saved();
        const kept = JSON.parse(
            graphicOf(NAME, "['width', 'height', 'pages', 'preview']"),
        );
        check(
            'kept: two pages at Instagram portrait size, and a picture of the first',
            kept.width === 1080 &&
                kept.height === 1350 &&
                kept.pages.length === 2 &&
                !!kept.preview &&
                kept.pages[0].layers.items.length === 5 &&
                !kept.pages[0].background.fade,
            JSON.stringify({ ...kept, pages: kept.pages.length }),
        );

        // ------------------------------------------- the brand kit
        await byTest('brand-add-colour').click();
        await soon(
            'a colour in the brand kit, kept for the space',
            async () =>
                (await byTest('brand-colour').count()) === 1 &&
                tinker(
                    `echo json_encode(${me}->brandKit()->first()?->content['colours'] ?? []);`,
                ) === '["#7c3aed"]',
        );
        await page.screenshot({ path: `${SHOTS}/graphics-editor.png` });

        // ------------------------------------------- made again at story size
        await byTest('design-resize').click();
        await byTest('design-resize-story').click();
        await soon('the copy at story size is opened', async () =>
            (await byTest('design-name').inputValue()).includes(
                '(Story or reel',
            ),
        );
        await soon(
            'its first page is drawn',
            async () =>
                Number(
                    await byTest('graphic-stage').getAttribute('data-drawn'),
                ) >= 5,
        );
        check('it has both pages', (await byTest('design-page').count()) === 2);

        // ------------------------------------------- exported
        await byTest('design-export').click();
        const [pdf] = await Promise.all([
            page.waitForEvent('download'),
            byTest('design-export-pdf').click(),
        ]);
        const pdfBytes = readFileSync(await pdf.path()).toString('latin1');
        check(
            'a PDF of both pages',
            pdfBytes.startsWith('%PDF') && pdfBytes.includes('/Count 2'),
            pdf.suggestedFilename(),
        );
        await byTest('design-export').click();
        const [png] = await Promise.all([
            page.waitForEvent('download'),
            byTest('design-export-png').click(),
        ]);
        const pngBytes = readFileSync(await png.path());
        check(
            'a PNG of the page, at story size',
            pngBytes.readUInt32BE(16) === 1080 &&
                pngBytes.readUInt32BE(20) === 1920,
            `${pngBytes.readUInt32BE(16)} × ${pngBytes.readUInt32BE(20)}`,
        );
        const before = Number(tinker(`echo ${me}->driveFiles()->count();`));
        await byTest('design-export').click();
        await byTest('design-to-drive').click();
        await soon(
            'both pages kept in the Drive',
            async () =>
                Number(tinker(`echo ${me}->driveFiles()->count();`)) ===
                before + 2,
            '',
            { timeout: 20000 },
        );

        // ------------------------------------------- the list
        await open(page, `${origin}/media/graphics`);
        await soon(
            'both are listed, each with its picture',
            async () =>
                (await page
                    .locator(
                        `[data-test="graphic-card"][data-graphic^="${NAME}"]`,
                    )
                    .count()) === 2 &&
                (await page
                    .locator(
                        `[data-test="graphic-card"][data-graphic^="${NAME}"] img`,
                    )
                    .count()) === 2,
        );

        // ------------------------------------------- a project's, sent to its planner
        const project = tinker(
            `$p = App\\Models\\Project::start(${me}, 'Graphics ${RUN}'); echo $p->ref_id;`,
        );
        const graphic = tinker(
            `$p = App\\Models\\Project::where('ref_id', '${project}')->first(); $g = (new App\\Models\\Graphic\\Graphic)->ownedBy($p, ${me}); ` +
                `$g->name = 'Post ${RUN}'; $g->width = 1080; $g->height = 1080; $g->pages = App\\Support\\Graphic\\GraphicPages::starter(1080, 1080); $g->save(); echo $g->ref_id;`,
        );
        await open(page, `${origin}/media/graphics/${graphic}`);
        await byTest('design-editor').waitFor();
        await byTest('design-sticker').nth(2).click();
        await saved();
        await byTest('design-export').click();
        await byTest('design-to-planner').click();
        await soon(
            'the planner opens on a post made of it',
            async () =>
                page.url().includes(`/p/${project}/planner`) &&
                (await page
                    .locator('[data-test="planner-picture"]')
                    .count()) === 1,
            '',
            { timeout: 20000 },
        );
        await page.screenshot({ path: `${SHOTS}/graphics-planner.png` });

        // ------------------------------------------- at a phone's width
        await open(page, `${origin}/media/graphics/${graphic}`);
        await byTest('design-editor').waitFor();
        await page.setViewportSize({ width: 390, height: 800 });
        await soon(
            'at a phone’s width the page is above its tools, all in the screen',
            async () => {
                const stage = await byTest('graphic-stage').boundingBox();
                const pages = await byTest('design-pages').boundingBox();

                return (
                    stage &&
                    pages &&
                    stage.y < pages.y &&
                    stage.x >= 0 &&
                    stage.x + stage.width <= 390
                );
            },
        );
        await page.screenshot({ path: `${SHOTS}/graphics-phone.png` });

        // ------------------------------------------- on a tablet, upright and on its side
        await page.setViewportSize({ width: 768, height: 1024 });
        await soon(
            'a tablet upright: the page above its tools, as wide as the screen allows',
            async () => {
                const stage = await byTest('graphic-stage').boundingBox();
                const pages = await byTest('design-pages').boundingBox();

                return stage && pages && stage.y < pages.y && stage.width > 600;
            },
        );
        await page.setViewportSize({ width: 1180, height: 820 });
        await soon(
            'a tablet on its side: the tools beside the page, not over it',
            async () => {
                const tools = await byTest('select-tools').boundingBox();
                const page_ = await byTest('graphic-stage')
                    .locator('canvas.lower-canvas')
                    .boundingBox();
                const panel = await byTest('design-panel').boundingBox();

                return (
                    tools &&
                    page_ &&
                    panel &&
                    tools.x + tools.width <= page_.x &&
                    page_.x + page_.width <= panel.x
                );
            },
        );
        await page.screenshot({ path: `${SHOTS}/graphics-tablet.png` });

        // ------------------------------------------- changed over MCP while it is open
        const revisionBefore = tinker(
            `echo App\\Models\\Graphic\\Graphic::where('ref_id', '${graphic}')->value('revision');`,
        );
        const pagesShown = () => byTest('design-page').count();
        const shown = await pagesShown();
        tinker(
            `$g = App\\Models\\Graphic\\Graphic::where('ref_id', '${graphic}')->first(); ` +
                `App\\Mcp\\Servers\\UserServer::actingAs(${me})->tool(App\\Mcp\\Tools\\Graphics\\UpdateGraphic::class, array_filter([` +
                `'ref_id' => $g->ref_id, 'project' => $g->project?->ref_id, 'name' => 'Over MCP ${RUN}', ` +
                `'add_pages' => [['layers' => [['kind' => 'text', 'text' => 'Said over MCP']]]]])); echo 'ok';`,
        );
        await soon(
            'a change made over MCP arrives in the open design',
            async () =>
                (await pagesShown()) === shown + 1 &&
                (await byTest('design-name').inputValue()) ===
                    `Over MCP ${RUN}`,
            '',
            { timeout: 15000 },
        );
        await saved();
        check(
            'taking it in saves nothing back',
            JSON.parse(graphicOf(`Over MCP ${RUN}`, "['revision']"))
                .revision ===
                Number(revisionBefore) + 1,
        );
    },
    { canvas: false, width: 1400, height: 900 },
);
