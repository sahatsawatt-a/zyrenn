// A board exported as an SVG and as a picture with nothing behind it (#207):
// chosen in the Export dialog, drawn on the server by the page itself, and
// the files read back -- vectors with their fades and typeface in the SVG,
// see-through corners in the PNG.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

await runBoard(
    '/boards',
    async (b) => {
        const { page, check, afterwards } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
        const as = `App\\Mcp\\Servers\\UserServer::actingAs(${user})`;
        const dir = mkdtempSync(join(tmpdir(), 'board-svg-'));

        // One frame: a shape fading red to blue, and words in Prompt
        const board = tinker(
            `${as}->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Logo ${RUN}', 'items' => [
                ['id' => 'f', 'kind' => 'frame', 'x' => 0, 'y' => 0, 'width' => 1280, 'height' => 720, 'text' => 'Mark', 'fill' => '#ffffff'],
                ['id' => 'm', 'kind' => 'path', 'd' => 'M200 200 L500 200 L420 500 L120 500 Z', 'lineWidth' => 0,
                 'gradientStops' => [['at' => 0, 'color' => '#c8102e'], ['at' => 1, 'color' => '#1f6fe0']], 'gradientAngle' => 90],
                ['id' => 't', 'kind' => 'text', 'x' => 600, 'y' => 300, 'width' => 500, 'text' => 'STORAGE', 'fontFamily' => 'display', 'fontSize' => 64, 'letterSpacing' => 6, 'color' => '#0b2a5b'],
            ]]);
            echo ${user}->boards()->where('title', 'Logo ${RUN}')->value('ref_id');`.replace(
                /\n\s*/g,
                ' ',
            ),
        );

        afterwards(() => {
            rmSync(dir, { recursive: true, force: true });
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${board}')->first()?->delete(); echo 'ok';`,
            );
        });

        /**
         * Export as `format`, with or without a background, its words as
         * words or as shapes, and the file.
         */
        const exported = async (format, background, words) => {
            await page.locator('[data-test="board-export"]:visible').click();
            await page
                .locator(`[data-test="pdf-preview-choose-${format}"]`)
                .click();

            if (background) {
                const pick = page.locator(
                    '[data-test="board-export-background"]',
                );

                // Drawn again with nothing behind it: the file is that one
                const redrawn = page.waitForResponse(
                    (response) =>
                        /\/(svg|png)\?.*clear=1/.test(response.url()) &&
                        response.ok(),
                    { timeout: 90000 },
                );

                await pick.click();
                await page
                    .getByRole('option', { name: background, exact: true })
                    .click();
                await redrawn;
            }

            if (words) {
                // Drawn again with its words as outlines
                const outlined = page.waitForResponse(
                    (response) =>
                        /\/svg\?.*outline=1/.test(response.url()) &&
                        response.ok(),
                    { timeout: 90000 },
                );

                await page.locator('[data-test="board-export-words"]').click();
                await page
                    .getByRole('option', { name: words, exact: true })
                    .click();
                await outlined;
            }

            await page
                .locator('[data-test="pdf-preview-image"]')
                .waitFor({ timeout: 90000 });

            const [download] = await Promise.all([
                page.waitForEvent('download', { timeout: 60000 }),
                page.locator('[data-test="pdf-preview-download"]').click(),
            ]);
            const path = join(dir, download.suggestedFilename());
            await download.saveAs(path);
            await page.keyboard.press('Escape');
            await page
                .locator('[data-test="pdf-preview-image"]')
                .waitFor({ state: 'detached' });

            return path;
        };

        await open(page, `${base}/boards/${board}`);
        await b.ready();

        // ------------------------------------------------------- SVG
        const svgPath = await exported('svg');
        const svg = readFileSync(svgPath, 'utf8');
        check(
            'the SVG is named after the board and its frame',
            svgPath.endsWith(`Logo ${RUN} - 1. Mark.svg`),
            svgPath,
        );
        check(
            'it is an SVG document',
            svg.startsWith('<?xml') && /<svg[^>]+viewBox=/.test(svg),
            svg.slice(0, 120),
        );
        check(
            'the shape is a vector path, faded red to blue',
            /<linearGradient[^>]*gradientTransform/.test(svg) &&
                /stop-color="#c8102e"/.test(svg) &&
                /stop-color="#1f6fe0"/.test(svg),
        );
        check(
            'its words are text, in Prompt, carried in the file',
            /<text[^>]*font-family="Prompt"/.test(svg) &&
                /@font-face\{font-family:"Prompt"/.test(svg),
        );
        check(
            'the frame keeps its white fill',
            /<path fill="#ffffff"/.test(svg),
        );

        // ------------------------------------------- nothing behind it
        const clearSvg = readFileSync(
            await exported('svg', 'None, see-through'),
            'utf8',
        );
        check(
            'with no background the SVG has no white frame',
            !/<path fill="#ffffff"/.test(clearSvg) &&
                /stop-color="#c8102e"/.test(clearSvg),
        );

        // Words as the outlines of their letters, for a printer (#210)
        const shaped = readFileSync(
            await exported('svg', null, 'As shapes'),
            'utf8',
        );
        check(
            'with words as shapes the SVG has no words and needs no font',
            !/<text/.test(shaped) &&
                !/@font-face/.test(shaped) &&
                /<path[^>]*data-words/.test(shaped),
        );

        const pngPath = await exported('png', 'None, see-through');
        const png = readFileSync(pngPath);
        const corner = execFileSync('convert', [
            pngPath,
            '-format',
            '%[fx:p{2,2}.a]',
            'info:',
        ])
            .toString()
            .trim();
        const shape = execFileSync('convert', [
            pngPath,
            '-format',
            '%[fx:p{400,450}.a]',
            'info:',
        ])
            .toString()
            .trim();
        check(
            'the picture is a PNG with see-through',
            png.readUInt32BE(0) === 0x89504e47 && png[25] === 6,
            `colour type ${png[25]}`,
        );
        check(
            'its corner is see-through and the shape is solid',
            corner === '0' && shape === '1',
            `corner ${corner}, shape ${shape}`,
        );
    },
    { canvas: false },
);
