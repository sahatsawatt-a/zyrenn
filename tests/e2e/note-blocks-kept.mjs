// What a note's blocks point at is kept when the note is opened: a ```board
// fence (a board and one of its frames) and a ```model fence (a design), as
// MCP writes them, are still there after the page has opened them, drawn
// them and saved a change made beside them. A note once lost all three of
// its slides this way, and the 3D model put in after them.
import { makeNote, open, runBoard, saved, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const OWNER = process.env.E2E_EMAIL ?? 'test@example.com';

const fences = (ref) =>
    JSON.parse(
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $out = []; $walk = function ($node) use (&$walk, &$out) { if (($node['type'] ?? '') === 'codeBlock') { $l = $node['attrs']['language'] ?? ''; $t = $node['content'][0]['text'] ?? ''; $out[$l] = isset($out[$l]) && $out[$l] !== $t ? 'differ: '.$out[$l].' / '.$t : $t; } foreach ($node['content'] ?? [] as $k) { if (is_array($k)) { $walk($k); } } }; $walk($n->content); echo json_encode($out);`,
        ),
    );

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const [board, frame, design] = tinker(
            `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); $b = App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Boards\\CreateBoard::class, ['title' => 'Kept ${RUN}', 'items' => [['kind' => 'frame', 'id' => 'one', 'label' => 'One'], ['kind' => 'sticky', 'label' => 'On it', 'frame' => 'one']]]); $board = $u->boards()->where('title', 'Kept ${RUN}')->value('ref_id'); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Designs\\CreateDesign::class, ['title' => 'Kept ${RUN}', 'source' => 'a: box 10, 10, 10']); echo $board.' one '.$u->designs()->where('title', 'Kept ${RUN}')->value('ref_id');`,
        ).split(' ');
        afterwards(() =>
            tinker(
                `App\\Models\\Board\\Board::where('ref_id', '${board}')->delete(); App\\Models\\Design\\Design::where('ref_id', '${design}')->delete(); echo 'ok';`,
            ),
        );
        const ref = await makeNote(
            ctx,
            `Kept ${RUN}`,
            [
                ':::callout 🎯',
                'A callout first, as a lesson opens.',
                ':::',
                '',
                `Before. Its slides: [[board:Kept ${RUN}]].`,
                '',
                '| Part | What it is |',
                '| --- | --- |',
                '| One | A row |',
                '',
                '```board',
                `ref: ${board}`,
                `frame: ${frame}`,
                '```',
                '',
                '```board',
                `ref: ${board}`,
                `frame: ${frame}`,
                '```',
                '',
                '```quiz',
                'title: Check',
                '? One?',
                '+ Yes',
                '- No',
                '```',
                '',
                '```model',
                `design: ${design}`,
                `name: Kept ${RUN}`,
                '```',
                '',
                '```toc',
                'levels: 1,3',
                '```',
                '',
                'After.',
            ].join('\n'),
        );

        await open(page, `${base}/notes/${ref}`);
        await page.locator('[data-test="board-block"]').first().waitFor();
        await until(() =>
            page
                .locator('[data-test="board-block"] canvas')
                .first()
                .isVisible(),
        );

        // A change beside them, saved: what the page holds goes to the server
        await page.getByText('After.').click();
        await page.keyboard.press('End');
        await page.keyboard.type(' More.');
        await saved(page);

        const kept = fences(ref);
        check(
            'a board block keeps its board and frame once the page has opened it',
            kept.board === `ref: ${board}\nframe: ${frame}`,
            JSON.stringify(kept.board),
        );
        check(
            'a model block keeps its design once the page has opened it',
            (kept.model ?? '').includes(`design: ${design}`),
            JSON.stringify(kept.model),
        );

        // -------- The model's Change: its picker opens, and is closed again
        await open(page, `${base}/notes/${ref}`);
        await page.locator('[data-test="board-block"]').first().waitFor();
        await page
            .locator('[data-test="board-block"] canvas')
            .first()
            .waitFor();
        await page.locator('[data-test="model-block-change"]').click();
        await page.locator('[data-test="design-picker"]').waitFor();
        await page.keyboard.press('Escape');
        await page
            .locator('[data-test="design-picker"]')
            .waitFor({ state: 'detached' });
        await page.getByText('After.').click();
        await page.keyboard.press('End');
        await page.keyboard.type(' Changed.');
        await saved(page);
        const changed = fences(ref);
        check(
            "opening a model's Change leaves the note's board blocks as they were",
            changed.board === `ref: ${board}\nframe: ${frame}` &&
                (changed.model ?? '').includes(`design: ${design}`),
            JSON.stringify(changed),
        );
        check(
            'nor does it empty a table of contents',
            changed.toc === 'levels: 1,3',
            JSON.stringify(changed.toc),
        );

        // -------- Printed while someone has it open: the page the PDF and a
        // note's pictures are made from, beside the note on another tab
        await open(page, `${base}/notes/${ref}`);
        await page.locator('[data-test="board-block"]').first().waitFor();
        const printer = await page.context().newPage();
        let saves = 0;
        printer.on('request', (request) => {
            if (request.method() === 'PATCH') {
                saves++;
            }
        });
        await open(printer, `${base}/notes/${ref}?print=simple`);
        await printer.locator('[data-test="board-block"]').first().waitFor();

        // Whatever changes in it -- a block tidying itself, a key pressed --
        // and however it closes, it sends nothing back
        await printer.getByText('After.').click();
        await printer.keyboard.type(' Printed.');
        await printer.close({ runBeforeUnload: true });
        const printed = fences(ref);
        check(
            'a page opened to print a note never saves it',
            saves === 0 &&
                printed.board === `ref: ${board}\nframe: ${frame}` &&
                (printed.model ?? '').includes(`design: ${design}`),
            `${saves} saves, ${JSON.stringify(printed)}`,
        );

        // -------- Filled in over MCP while the note is open, as edit-note does
        const empty = await makeNote(
            ctx,
            `Emptied ${RUN}`,
            ['Before.', '', '```board', '', '```', '', 'After.'].join('\n'),
        );
        await open(page, `${base}/notes/${empty}`);
        await page.locator('[data-test="board-block"]').first().waitFor();
        const block = tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${empty}')->first(); foreach ($n->content['content'] as $b) { if (($b['attrs']['language'] ?? '') === 'board') { echo $b['attrs']['id']; } }`,
        );
        tinker(
            `$u = App\\Models\\User::where('email', '${OWNER}')->firstOrFail(); App\\Mcp\\Servers\\UserServer::actingAs($u)->tool(App\\Mcp\\Tools\\Notes\\EditNote::class, ['ref_id' => '${empty}', 'changes' => [['op' => 'replace', 'block' => '${block}', 'markdown' => "\`\`\`board\\nref: ${board}\\nframe: ${frame}\\n\`\`\`"]]])->assertOk(); echo 'ok';`,
        );
        await until(() =>
            page
                .locator('[data-test="board-block"] canvas')
                .first()
                .isVisible(),
        );
        await page.getByText('After.').click();
        await page.keyboard.press('End');
        await page.keyboard.type(' More.');
        await saved(page);
        check(
            'a board block filled in over MCP while the note is open keeps what it was given',
            fences(empty).board === `ref: ${board}\nframe: ${frame}`,
            JSON.stringify(fences(empty).board),
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
