// A font of one's own on a board (#211): added from the font picker, kept
// in the Drive, the words set in it and drawn in it; offered in the picker
// from then on; and outlined from its own file when the board is exported
// as an SVG with words as shapes.
import { fileURLToPath } from 'node:url';
import { boardKept, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const SAVED = { timeout: 15000 };
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
// A TrueType font the app has on disk anyway (KaTeX's)
const FONT = fileURLToPath(
    new URL(
        '../../node_modules/katex/dist/fonts/KaTeX_SansSerif-Bold.ttf',
        import.meta.url,
    ),
);

await runBoard(
    '/boards',
    async (b) => {
        const { page, check, soon, afterwards, screenOf } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

        const ref = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${user})->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Fonts ${RUN}', 'items' => [
                ['id' => 'w', 'kind' => 'text', 'text' => 'GPM LOGO', 'x' => 100, 'y' => 100, 'width' => 500, 'fontSize' => 60]]]);
             echo ${user}->boards()->where('title', 'Fonts ${RUN}')->value('ref_id');`.replace(
                /\n\s*/g,
                ' ',
            ),
        );
        let font = '';

        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete();
                 App\\Models\\Drive\\DriveFile::where('ref_id', '${font}')->first()?->forceDelete(); echo 'ok';`.replace(
                    /\n\s*/g,
                    ' ',
                ),
            ),
        );

        await open(page, `${base}/boards/${ref}`);
        await b.ready();

        const spot = await screenOf(180, 130);
        await page.mouse.click(spot.x, spot.y);

        // The picker offers a way to add one
        await page.locator('[data-test="prop-font"]').click();
        check(
            'the font picker offers "Add a font…"',
            await page.locator('[data-test="font-add"]').isVisible(),
        );
        await page.keyboard.press('Escape');

        await page.locator('[data-test="font-file"]').setInputFiles(FONT);
        await soon(
            'the font is kept in the Drive and the words are set in it',
            async () => {
                const family = (await boardKept(page, ref)).w?.fontFamily ?? '';

                font = family.startsWith('font:') ? family.slice(5) : '';

                return !!font;
            },
            '',
            SAVED,
        );
        check(
            'it is the file in the Drive',
            tinker(
                `echo App\\Models\\Drive\\DriveFile::where('ref_id', '${font}')->value('name');`,
            ) === 'KaTeX_SansSerif-Bold.ttf',
        );
        await soon('the canvas has the font, and draws the words in it', () =>
            page.evaluate(
                (family) =>
                    [...document.fonts].some(
                        (face) =>
                            face.family.replace(/"/g, '') === family &&
                            face.status === 'loaded',
                    ),
                `zf-${font}`,
            ),
        );

        // Offered from then on, beside the board's own typefaces
        await page.locator('[data-test="prop-font"]').click();
        await soon('the picker lists it', () =>
            page.locator(`[data-test="font-font:${font}"]`).isVisible(),
        );
        await page.keyboard.press('Escape');

        // An SVG with its words as shapes, drawn on the server from the file
        const svg = await until(
            () =>
                tinker(
                    `$b = App\\Models\\Board\\Board::where('ref_id', '${ref}')->first();
                     $svg = App\\Support\\Board\\BoardRender::file($b, null, 'svg', false, outline: true);
                     echo substr_count($svg, '<text').','.substr_count($svg, 'data-words');`.replace(
                        /\n\s*/g,
                        ' ',
                    ),
                ) || null,
            { timeout: 90000, every: 1000 },
        );
        check(
            'exported with words as shapes, its letters are outlined from the font',
            /^0,[1-9]/.test(svg),
            svg,
        );
    },
    { canvas: false },
);
