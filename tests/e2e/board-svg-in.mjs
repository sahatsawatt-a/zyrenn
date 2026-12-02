// An SVG pasted onto a board comes in as shapes to change (#209): each
// shape a path with its colours and fade, words as text, all one group; the
// toast swaps them for one picture and back. A pasted .svg file does the same.
import { boardKept, open, runBoard, SHOTS, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const SAVED = { timeout: 15000 };
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

// As a design tool writes one: classes in a <style>, a fade, a group moved
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150" viewBox="0 0 300 150">
<defs><style>.red{fill:#e31b23}.blue{fill:#1f6fe0}</style>
<linearGradient id="sun" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#f7941d"/><stop offset="1" stop-color="#ffc20e"/></linearGradient></defs>
<g transform="translate(20 20)"><rect class="red" width="60" height="60" rx="8"/><circle class="blue" cx="120" cy="30" r="30"/>
<path d="M180 0 L240 0 L210 60 Z" fill="url(#sun)"/></g>
<text x="150" y="120" font-size="24" fill="#0b2a5b" text-anchor="middle">GPM</text></svg>`;

await runBoard(
    '/boards',
    async (b) => {
        const { page, soon, afterwards } = b;
        const base = new URL(page.url()).origin;
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;

        const ref = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${user})->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'SVG in ${RUN}', 'items' => []]);
             echo ${user}->boards()->where('title', 'SVG in ${RUN}')->value('ref_id');`.replace(
                /\n\s*/g,
                ' ',
            ),
        );

        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
            ),
        );

        await open(page, `${base}/boards/${ref}`);
        await b.ready();

        const items = async () => Object.values(await boardKept(page, ref));
        /** Paste markup, or a file of it, as the clipboard would. */
        const paste = (markup, asFile) =>
            page.evaluate(
                ([markup, asFile]) => {
                    const data = new DataTransfer();

                    if (asFile) {
                        data.items.add(
                            new File([markup], 'logo.svg', {
                                type: 'image/svg+xml',
                            }),
                        );
                    } else {
                        data.setData('text/plain', markup);
                    }

                    window.dispatchEvent(
                        new ClipboardEvent('paste', { clipboardData: data }),
                    );
                },
                [markup, asFile],
            );

        // ---------------------------------------------------- as markup
        await paste(LOGO, false);
        await soon(
            'the pasted SVG is kept as three paths and its words, one group',
            async () => {
                const kept = await items();
                const paths = kept.filter((item) => item.kind === 'path');
                const words = kept.filter((item) => item.kind === 'text');

                return (
                    paths.length === 3 &&
                    words.length === 1 &&
                    words[0].text === 'GPM' &&
                    // Room for its words on one line, as they were drawn
                    words[0].width > words[0].fontSize * 2.4 &&
                    new Set(kept.map((item) => item.group)).size === 1 &&
                    !!kept[0].group
                );
            },
            JSON.stringify((await items()).map((item) => item.kind)),
            SAVED,
        );
        await soon(
            'each keeps its colour, and the fade its stops',
            async () => {
                const paths = (await items()).filter(
                    (item) => item.kind === 'path',
                );

                return (
                    paths.some((path) => path.fill === '#e31b23') &&
                    paths.some((path) => path.fill === '#1f6fe0') &&
                    paths.some(
                        (path) =>
                            path.gradientStops?.length === 2 &&
                            path.gradientAngle === 90,
                    )
                );
            },
        );
        await page.screenshot({ path: `${SHOTS}/board-svg-in.png` });

        // ------------------------------------------ one picture, and back
        await page.getByRole('button', { name: 'Keep as one picture' }).click();
        await soon(
            'kept as one picture, the shapes gone',
            async () => {
                const kept = await items();

                return (
                    kept.length === 1 &&
                    kept[0].kind === 'image' &&
                    kept[0].src.startsWith('data:image/svg+xml')
                );
            },
            JSON.stringify((await items()).map((item) => item.kind)),
            SAVED,
        );
        await page.getByRole('button', { name: 'Back to shapes' }).click();
        await soon(
            'back to its shapes',
            async () =>
                (await items()).filter((item) => item.kind === 'path')
                    .length === 3,
            '',
            SAVED,
        );

        // ---------------------------------------------------- as a file
        await paste(LOGO.replace('GPM', 'FILE'), true);
        await soon(
            'a pasted .svg file comes in as shapes too',
            async () =>
                (await items()).some(
                    (item) => item.kind === 'text' && item.text === 'FILE',
                ),
            '',
            SAVED,
        );
    },
    { canvas: false },
);
