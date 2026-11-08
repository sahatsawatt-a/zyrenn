// A deck in a note, its slides one at a time: a note showing a three-slide
// presentation with "Slides, one at a time" steps through it with the
// buttons and the arrow keys, saying where it is, and back stops at the
// first and on at the last. The picker offers it as "(slides)". Makes a deck
// and a note of E2E_EMAIL's and takes them away again.
import { makeNote, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const deck = tinker(
            `App\\Mcp\\Servers\\UserServer::actingAs(${user})->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Deck ${RUN}', 'kind' => 'presentation', 'slides' => [['id' => 'one', 'layout' => 'title', 'title' => 'One'], ['id' => 'two', 'title' => 'Two', 'formula' => 'h^2 = a^2 + b^2'], ['id' => 'three', 'title' => 'Three']]]); echo App\\Models\\Board\\Board::where('title', 'Deck ${RUN}')->value('ref_id');`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${deck}')->first()?->forceDelete(); echo 'ok';`,
            ),
        );
        const ref = await makeNote(
            ctx,
            `Slides ${RUN}`,
            `Before.\n\n\`\`\`board\nref: ${deck}\nframe: slides\n\`\`\`\n\nAfter.`,
        );

        await open(page, `${base}/notes/${ref}`);
        const where = test('board-step-at');
        await soon(
            'the deck shows its first slide of three',
            async () => (await where.innerText()).trim() === '1 / 3',
        );
        check(
            'back is off on the first',
            await test('board-step-back').isDisabled(),
        );

        await test('board-step-on').click();
        await soon(
            'on: the second',
            async () => (await where.innerText()).trim() === '2 / 3',
        );
        await test('board-steps').press('ArrowRight');
        await soon(
            'the arrow key: the third',
            async () => (await where.innerText()).trim() === '3 / 3',
        );
        check(
            'on is off on the last',
            await test('board-step-on').isDisabled(),
        );
        await test('board-steps').press('ArrowLeft');
        await soon(
            'and back: the second',
            async () => (await where.innerText()).trim() === '2 / 3',
        );

        await test('frame-choose').click();
        const options = page.getByRole('option');
        await soon('its frame picker offers slides one at a time', async () =>
            (await options.allInnerTexts()).some((one) =>
                one.includes('Slides, one at a time'),
            ),
        );
        await page.keyboard.press('Escape');
        await test('board-choose').click();
        await soon(
            'and the board picker says it is slides',
            async () =>
                (await options.allInnerTexts()).some((one) =>
                    one.includes(`Deck ${RUN} (slides)`),
                ),
            () => options.allInnerTexts(),
        );
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
