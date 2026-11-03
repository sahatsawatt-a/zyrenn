// A note's title on a phone: a long one wraps and shows whole, a line break
// pasted in is a space, and Enter still goes on to the note's body.
import { makeNote, open, runBoard } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const LONG = `A long title about numbers, powers and units ${RUN}`;

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = await makeNote(ctx, LONG, 'The body.\n');

        await open(page, `${base}/notes/${ref}`);
        const title = page.getByLabel('Note title');
        await title.waitFor();
        const sizes = () =>
            title.evaluate((box) => ({
                client: box.clientHeight,
                scroll: box.scrollHeight,
                line: parseFloat(getComputedStyle(box).lineHeight),
            }));

        await soon(
            'a long title wraps onto more lines and shows whole',
            async () => {
                const { client, scroll, line } = await sizes();

                return client >= line * 1.5 && scroll <= client + 1;
            },
            async () => JSON.stringify(await sizes()),
        );
        check(
            'and the page does not run off the side',
            await page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
        );

        await title.fill(`Two\nlines ${RUN}`);
        await soon(
            'a line break in it becomes a space',
            async () => (await title.inputValue()) === `Two lines ${RUN}`,
            () => title.inputValue(),
        );

        await title.press('Enter');
        await soon(
            'Enter goes on to the body, adding nothing to the title',
            async () =>
                (await page.evaluate(() =>
                    document.activeElement?.classList.contains('ProseMirror'),
                )) && (await title.inputValue()) === `Two lines ${RUN}`,
        );
    },
    { width: 390, height: 844, canvas: false },
);

process.exit(failed ? 1 : 0);
