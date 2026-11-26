// YouTube in a note: a link on a line of its own is YouTube's player --
// written over MCP, pasted (https:// or not), given to /video or /youtube,
// or made from a link's menu -- from youtube-nocookie.com,
// sandboxed, 16:9, from the second asked for, with a caption; the start and
// caption are changed on the player and kept as Markdown; printed, it is its
// picture and its link. Then on a phone.
//
// Nothing reaches YouTube: the player and its picture are answered here, and
// the checks read the player's address, not what it plays.
import {
    SHOTS,
    makeNote,
    noYouTube,
    open,
    runBoard,
    saved,
    slash,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
// Ids of the right shape that no test needs to exist
const FIRST = 'aaaaaaaaa01';
const SECOND = 'bbbbbbbbb02';
const PASTED = 'ccccccccc03';
const PICKED = 'ddddddddd04';
const ASKED = 'eeeeeeeee05';
const LINKED = 'fffffffff06';

// As JSON: tinker() answers with its last line only
/** The link to a video, as the note shows it. */
const linkTo = (page, video) =>
    page.locator(`.ProseMirror a[href*="${video}"]`);

const markdownOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->value('content')));`,
        ),
    );

const failedDesk = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        await noYouTube(page);
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        // The note's last line clicked, and the editor's own caret there before
        // a key is pressed: the editor takes a click in from the browser's
        // selection a moment later, and keys pressed sooner act where the
        // caret was before -- the start of the note (#196)
        const clickLastLine = async () => {
            await page.locator('.ProseMirror p').last().click();
            await until(() =>
                page.evaluate(() => {
                    const { state } =
                        document.querySelector('.ProseMirror').editor;

                    return (
                        state.selection.$from.index(0) ===
                        state.doc.childCount - 1
                    );
                }),
            );
        };
        const players = byTest('note-youtube');
        const frames = byTest('note-youtube-frame');
        const base = new URL(page.url()).origin;

        const ref = await makeNote(
            ctx,
            `YouTube ${RUN}`,
            `Watch these first.\n\nhttps://youtu.be/${FIRST}?t=90\n\n![Gears and ratios](https://www.youtube.com/shorts/${SECOND})\n\n[Gearbox lecture](https://youtu.be/${LINKED})\n\nThen the quiz.\n`,
        );
        await open(page, `${base}/notes/${ref}`);
        await page.waitForSelector('.ProseMirror');
        await saved(page);
        // The shared copy in: arriving later, it puts the cursor back at the start
        await page
            .locator('[aria-label="Note title"]:not([readonly])')
            .waitFor();

        // ---------------------------------------- Written as a bare link
        await soon(
            'a YouTube link on its own line, written over MCP, is a player',
            async () => (await players.count()) === 2,
            () => players.count(),
        );
        check(
            'from youtube-nocookie.com, starting where the link said',
            (await frames.first().getAttribute('src')) ===
                `https://www.youtube-nocookie.com/embed/${FIRST}?rel=0&playsinline=1&start=90`,
            await frames.first().getAttribute('src'),
        );
        const sandbox = (await frames.first().getAttribute('sandbox')) ?? '';
        check(
            'sandboxed: it may play and open YouTube, never steer the page',
            /allow-scripts/.test(sandbox) &&
                /allow-popups/.test(sandbox) &&
                !/allow-top-navigation|allow-forms/.test(sandbox),
            sandbox,
        );
        const box = await frames.first().boundingBox();
        check(
            'and 16:9',
            Math.abs(box.width / box.height - 16 / 9) < 0.02,
            `${box.width}×${box.height}`,
        );
        check(
            'a picture of the link is a player with its words as the caption',
            (await byTest('note-youtube-caption').nth(1).inputValue()) ===
                'Gears and ratios' &&
                /\/embed\/bbbbbbbbb02\?/.test(
                    await frames.nth(1).getAttribute('src'),
                ),
        );

        // ------------------------------------------------------- Pasted
        await clickLastLine();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await page.evaluate((url) => {
            const data = new DataTransfer();
            data.setData('text/plain', url);
            document.querySelector('.ProseMirror').dispatchEvent(
                new ClipboardEvent('paste', {
                    clipboardData: data,
                    bubbles: true,
                    cancelable: true,
                }),
            );
            // As the address bar shows it: no https://
        }, `youtube.com/watch?v=${PASTED}`);
        await soon(
            'pasted on a line of its own, even without https://, it is a player at once',
            async () =>
                (await players.count()) === 3 &&
                /\/embed\/ccccccccc03\?/.test(
                    await frames.nth(2).getAttribute('src'),
                ),
        );

        // ---------------------------------------------------- From /video
        await clickLastLine();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await slash(page, 'video');
        await page.getByRole('heading', { name: 'Add video' }).waitFor();
        await page.getByRole('button', { name: 'Link', exact: true }).click();
        await page
            .getByPlaceholder('https://example.com/clip.mp4')
            .fill(`https://youtu.be/${PICKED}`);
        await byTest('picker-youtube').waitFor();
        await page.getByRole('button', { name: /^Insert/ }).click();
        await soon(
            '/video takes a YouTube link, shown by its picture first',
            async () =>
                (await players.count()) === 4 &&
                /\/embed\/ddddddddd04\?/.test(
                    await frames.nth(3).getAttribute('src'),
                ),
        );

        // ------------------------------------- Its start and its caption
        const third = players.nth(2);
        await third.hover();
        await third.locator('[data-test="note-youtube-start"]').fill('2:05');
        await third.locator('[data-test="note-youtube-start"]').press('Enter');
        await soon('a start typed as a clock moves where it plays', async () =>
            (await frames.nth(2).getAttribute('src')).endsWith('start=125'),
        );
        await third
            .locator('[data-test="note-youtube-caption"]')
            .fill('Pasted lecture');
        await third
            .locator('[data-test="note-youtube-caption"]')
            .press('Enter');

        // --------------------------------------------------- /youtube
        await clickLastLine();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await slash(page, 'youtube', 'YouTube');
        const ask = byTest('note-youtube-ask');
        await ask.waitFor();
        check(
            '/youtube asks for the link, ready to paste into',
            await byTest('note-youtube-link').evaluate(
                (input) => input === document.activeElement,
            ),
        );
        await byTest('note-youtube-link').fill('https://example.com/clip');
        await byTest('note-youtube-embed').click();
        await soon(
            'a link that is not YouTube is refused, saying why',
            async () => /YouTube video/.test(await ask.innerText()),
        );
        await byTest('note-youtube-link').fill(`youtu.be/${ASKED}`);
        await byTest('note-youtube-ask-start').fill('0:45');
        await byTest('note-youtube-embed').click();
        await soon(
            'given a link and a start, it is the player, from there',
            async () =>
                (await ask.count()) === 0 &&
                (await players.count()) === 5 &&
                (await frames.nth(4).getAttribute('src')).endsWith(
                    `/embed/${ASKED}?rel=0&playsinline=1&start=45`,
                ),
        );

        // ------------------------------------------ From a link's menu
        await linkTo(page, LINKED).click();
        await byTest('link-as-youtube').click();
        const linked = players.filter({
            has: page.locator(`iframe[src*="/embed/${LINKED}?"]`),
        });
        await soon(
            "a YouTube link's menu shows it as the player, its words the caption",
            async () =>
                (await players.count()) === 6 &&
                (await linked
                    .locator('[data-test="note-youtube-caption"]')
                    .inputValue()
                    .catch(() => '')) === 'Gearbox lecture',
        );
        await page.screenshot({ path: `${SHOTS}/note-youtube.png` });

        await saved(page);
        let markdown = '';
        await soon(
            'kept as Markdown: the bare link, or a picture of it for a caption',
            async () => {
                markdown = markdownOf(ref);

                return [
                    `https://www.youtube.com/watch?v=${FIRST}&t=90s`,
                    `![Gears and ratios](https://www.youtube.com/watch?v=${SECOND})`,
                    `![Pasted lecture](https://www.youtube.com/watch?v=${PASTED}&t=125s)`,
                    `https://www.youtube.com/watch?v=${PICKED}`,
                    `https://www.youtube.com/watch?v=${ASKED}&t=45s`,
                    `![Gearbox lecture](https://www.youtube.com/watch?v=${LINKED})`,
                ].every((line) => markdown.split('\n').includes(line));
            },
            () => markdown.replace(/\n/g, ' | '),
        );

        // ------------------------------------------------- On paper
        // As the PDF printer opens it (NotePdf): its picture, linked
        await open(page, `${base}/notes/${ref}?print=simple`);
        await page.emulateMedia({ media: 'print' });
        const thumb = byTest('note-youtube-thumb').first();
        await thumb.waitFor();
        check(
            'in the PDF it is its picture, linked to the video, and the link in words',
            (await thumb.getAttribute('href')) ===
                `https://www.youtube.com/watch?v=${FIRST}&t=90s` &&
                (await thumb.locator('img').getAttribute('src')) ===
                    `https://i.ytimg.com/vi/${FIRST}/hqdefault.jpg` &&
                (await frames.count()) === 0 &&
                (await players.nth(1).innerText()).includes(
                    `Gears and ratios: https://www.youtube.com/watch?v=${SECOND}`,
                ),
            await players.nth(1).innerText(),
        );
        await page.screenshot({
            path: `${SHOTS}/note-youtube-print.png`,
            fullPage: true,
        });
        await page.emulateMedia({ media: 'screen' });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        await noYouTube(page);
        const base = new URL(page.url()).origin;
        const ref = await makeNote(
            ctx,
            `YouTube phone ${RUN}`,
            `A lesson.\n\nhttps://youtu.be/${FIRST}\n`,
        );
        await open(page, `${base}/notes/${ref}`);
        const frame = page.locator('[data-test="note-youtube-frame"]');
        await frame.waitFor();

        const box = await until(async () => {
            const now = await frame.boundingBox();

            return now && now.width > 0 ? now : null;
        });
        await soon(
            'on a phone the player fits the page, still 16:9',
            async () =>
                box.x >= 0 &&
                box.x + box.width <= 390 &&
                Math.abs(box.width / box.height - 16 / 9) < 0.02,
            () => `${box.x} ${box.width}×${box.height}`,
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/note-youtube-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
