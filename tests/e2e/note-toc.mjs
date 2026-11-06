// A table of contents in a note: typed in with a slash, listing the headings
// as they change, indented, each going to its heading, with a choice of
// levels. In a project's note with someone else in it, for a viewer, through
// the public link, on a phone and in the PDF. What it keeps is one line, the
// headings never. Needs the `chrome` and `collab` services, the second account
// E2E_MEMBER, and pdftotext and pdfinfo on the machine running the suite.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import {
    SHOTS,
    deleteProject,
    makeNote,
    open,
    reopen,
    runBoard,
    saved,
    shareProject,
    signIn,
    slash,
    steady,
    tinker,
    until,
} from './harness.mjs';

const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const RUN = Date.now().toString().slice(-6);
const FILLER = Array.from(
    { length: 40 },
    (_, at) => `Line ${at} of words to fill a page and make it scroll.`,
).join('\n\n');
const MARKDOWN = [
    'Start.',
    '# Alpha',
    FILLER,
    '## Beta',
    FILLER,
    '### Gamma',
    FILLER,
    '#### Delta deep',
    FILLER,
    ':::reveal Answer\n## Hidden answer\n:::',
    '## A long last heading that has to wrap onto another line when it is read on a narrow phone screen',
    FILLER,
].join('\n\n');
const LONG = 'A long last heading';

/** The block's text as the app keeps it, handed to the app first. */
const fence = (ref) =>
    JSON.parse(
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); App\\Support\\Live\\Collab::flush($n); $block = collect($n->fresh()->content['content'])->first(fn ($b) => ($b['attrs']['language'] ?? null) === 'toc'); echo json_encode($block['content'][0]['text'] ?? null);`,
        ),
    );

/** Where a heading sits once the page has stopped moving. */
const settled = (who, words) =>
    steady(() =>
        who
            .locator('.tiptap :is(h1,h2,h3,h4)', { hasText: words })
            .evaluate((el) => ({
                top: Math.round(el.getBoundingClientRect().top),
                scrolled: Math.round(window.scrollY),
            })),
    );

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { browser, page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const block = (who = page) => who.locator('[data-test="toc-block"]');
        const links = (who = page) => who.locator('[data-test="toc-link"]');
        const listed = (who = page) => links(who).allInnerTexts();
        const chip = (level, who = page) =>
            who.locator(`[data-test="toc-level"][data-level="${level}"]`);
        const pressed = async (level, who = page) =>
            (await chip(level, who).getAttribute('aria-pressed')) === 'true';
        const goTo = (words, who = page) =>
            links(who).filter({ hasText: words }).click();

        const ref = await makeNote(ctx, `Contents ${RUN}`, MARKDOWN);
        await open(page, `${base}/notes/${ref}`);
        const first = page.locator('.ProseMirror p', { hasText: 'Start.' });
        await first.waitFor();
        await saved(page);

        // ---------------------------------------- Typed in with a slash
        await first.click();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await slash(page, 'toc', 'Table of contents');
        await block().waitFor();
        await soon(
            'it lists the headings at levels 1 to 3, and none deeper or in a reveal',
            async () =>
                JSON.stringify((await listed()).map((w) => w.slice(0, 19))) ===
                JSON.stringify(['Alpha', 'Beta', 'Gamma', LONG]),
            async () => JSON.stringify(await listed()),
        );
        const x = (words) =>
            links()
                .filter({ hasText: words })
                .evaluate((el) => el.getBoundingClientRect().left);
        const [alpha, beta, gamma] = [
            await x('Alpha'),
            await x('Beta'),
            await x('Gamma'),
        ];
        check(
            'indented by level',
            alpha < beta && beta < gamma,
            `${alpha} ${beta} ${gamma}`,
        );

        check(
            'as a list of its own, with no bullets',
            (await links()
                .first()
                .evaluate(
                    (el) => getComputedStyle(el.parentElement).display,
                )) === 'block',
        );

        await page.keyboard.type('After it.');
        check(
            'what is typed next goes on the line after it, not into it',
            await block().evaluate((el) =>
                el.nextElementSibling?.textContent.includes('After it.'),
            ),
        );
        await saved(page);
        await until(() => fence(ref) === 'levels: 1-3');
        check('it keeps one line', fence(ref) === 'levels: 1-3');
        await page.screenshot({ path: `${SHOTS}/toc-desktop.png` });

        // ---------------------------------------- As the headings change
        await page.keyboard.press('Enter');
        await page.keyboard.type('## Fresh part');
        await soon(
            'a new heading is listed as it is typed',
            async () => (await listed())[0] === 'Fresh part',
            async () => JSON.stringify(await listed()),
        );
        await page.keyboard.type(' renamed');
        await soon(
            'and follows its words',
            async () => (await listed())[0] === 'Fresh part renamed',
        );
        await page.keyboard.press('Shift+Home');
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
        await soon(
            'and goes when it does',
            async () => (await listed())[0] === 'Alpha',
        );
        await saved(page);
        check(
            'with no heading ever written into it',
            fence(ref) === 'levels: 1-3',
            fence(ref),
        );

        // ---------------------------------------- Which levels
        await block().hover();
        await page.screenshot({ path: `${SHOTS}/toc-levels.png` });
        await chip(4).click();
        await soon('a level turned on is listed', async () =>
            (await listed()).includes('Delta deep'),
        );
        check(
            'further in than the heading above it',
            (await x('Delta deep')) > gamma,
        );
        await chip(1).click();
        await soon(
            'one turned off goes',
            async () => !(await listed()).includes('Alpha'),
        );
        await saved(page);
        await until(() => fence(ref) === 'levels: 2-4');
        check('the choice is kept', fence(ref) === 'levels: 2-4', fence(ref));
        await reopen(page);
        await block().waitFor();
        await soon(
            'and read back when opened again',
            async () => !(await pressed(1)) && (await pressed(4)),
        );

        await block().hover();
        await chip(4).click();
        await chip(3).click();
        await soon('down to one', async () => !(await pressed(3)));
        await chip(2).click();
        // Proving nothing happens: the click is taken, and has nowhere to go
        await page.evaluate(
            () =>
                new Promise((done) =>
                    requestAnimationFrame(() => requestAnimationFrame(done)),
                ),
        );
        check('the last one stays on', await pressed(2));
        await chip(1).click();
        await chip(3).click();
        await soon('and back again', () => pressed(3));
        await saved(page);

        // ---------------------------------------- Going to a heading
        await page.evaluate(() =>
            window.scrollTo({ top: 0, behavior: 'instant' }),
        );
        const toolbar = await page
            .locator('[data-test="note-toolbar"]')
            .evaluate((el) => el.getBoundingClientRect().height);
        const noted = await page.evaluate(
            () => window.getSelection()?.anchorNode?.textContent ?? '',
        );
        await goTo('Gamma');
        const there = await settled(page, 'Gamma');
        check(
            'pressing one really scrolls the page to it, clear of the bar',
            there.scrolled > 500 && there.top >= toolbar && there.top < 120,
            `scrolled ${there.scrolled}, heading ${there.top} px from the top, bar ${toolbar}`,
        );
        check(
            'and leaves the caret where it was',
            (await page.evaluate(
                () => window.getSelection()?.anchorNode?.textContent ?? '',
            )) === noted,
        );
        await page.screenshot({ path: `${SHOTS}/toc-jumped.png` });
        await page.evaluate(() =>
            window.scrollTo({ top: 0, behavior: 'instant' }),
        );

        // --------------------------------- Read through its public link
        const token = tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $n->forceFill(['share_token' => Illuminate\\Support\\Str::random(40), 'shared_at' => now()])->save(); echo $n->share_token;`,
        );
        const stranger = await browser.newContext({
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
        });
        afterwards(() => stranger.close());
        const reader = await stranger.newPage();
        await open(reader, `${base}/shared/notes/${token}`);
        await block(reader).waitFor();
        await soon('the public page lists them', async () =>
            (await listed(reader)).includes('Gamma'),
        );
        check(
            'with nothing to change on it',
            (await chip(1, reader).count()) === 0,
        );
        await goTo('Gamma', reader);
        const shared = await settled(reader, 'Gamma');
        check(
            'and each still goes to its heading',
            shared.scrolled > 500 && shared.top >= 0 && shared.top < 120,
            `scrolled ${shared.scrolled}, heading ${shared.top} px from the top`,
        );
        check(
            'nothing wider than a phone',
            await reader.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            ),
        );
        await reader.evaluate(() =>
            window.scrollTo({ top: 0, behavior: 'instant' }),
        );
        await reader.screenshot({ path: `${SHOTS}/toc-public-phone.png` });

        // ------------------------------------ Written on a phone
        const phone = await browser.newContext({
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
            storageState: await page.context().storageState(),
        });
        afterwards(() => phone.close());
        const mine = await phone.newPage();
        await open(mine, `${base}/notes/${ref}`);
        await block(mine).waitFor();
        await soon(
            'on a phone, the choice of levels is there without hovering',
            async () =>
                (await chip(1, mine).evaluate(
                    (el) => getComputedStyle(el.parentElement).opacity,
                )) === '1',
        );
        check(
            'and the block is no wider than the screen',
            await block(mine).evaluate(
                (el) => el.getBoundingClientRect().right <= window.innerWidth,
            ),
        );
        await mine.screenshot({ path: `${SHOTS}/toc-phone.png` });
        await goTo('Gamma', mine);
        const small = await settled(mine, 'Gamma');
        check(
            'and going to a heading clears the bar there too',
            small.scrolled > 500 && small.top > 0 && small.top < 120,
            `scrolled ${small.scrolled}, heading ${small.top} px from the top`,
        );
        await phone.close();

        // ---------------------------------------- On paper
        tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); App\\Support\\Live\\Collab::flush($n); $n = $n->fresh(); $c = $n->content; foreach ($c['content'] as $i => $b) { if (($b['type'] ?? '') === 'heading' && ($b['content'][0]['text'] ?? '') === 'Beta') { $c['content'][$i]['attrs']['pdfHidden'] = true; } } $n->content = $c; $n->save(); echo 'ok';`,
        );
        await soon(
            'a heading left out of the PDF is listed on screen',
            async () => (await listed()).includes('Beta'),
        );
        const printed = await page.request.get(
            `${base}/notes/${ref}/pdf?style=simple`,
        );
        const file = `${SHOTS}/toc.pdf`;
        writeFileSync(file, await printed.body());
        const text = execFileSync('pdftotext', ['-layout', file, '-'], {
            encoding: 'utf8',
        });
        const contents = text.slice(0, text.indexOf('Line 0 of words'));
        check(
            'the PDF lists the headings',
            contents.includes('Contents') &&
                contents.includes('Alpha') &&
                contents.includes('Gamma'),
            contents.replace(/\s+/g, ' ').slice(0, 200),
        );
        check(
            'without the one left out of it, or the choice of levels',
            !contents.includes('Beta') && !contents.includes('H1'),
            contents.replace(/\s+/g, ' ').slice(0, 200),
        );
        const dests = execFileSync('pdfinfo', ['-dests', file], {
            encoding: 'utf8',
        });
        const going = (dests.match(/heading-[a-z0-9]+/g) ?? []).length;
        check(
            'and its links go somewhere in the file',
            going >= 3,
            `${going} places to go to`,
        );

        // ---------------------------------------- With someone else in it
        const { project } = await shareProject(page, `Toc ${RUN}`, MEMBER);
        afterwards(() => deleteProject(page, base, project));
        await page.goto(`${base}/p/${project}/notes`);
        await page
            .getByRole('button', { name: /new note/i })
            .first()
            .click();
        await page.waitForURL(/\/notes\/\w+$/);
        const noteUrl = page.url();
        const together = noteUrl.match(/\/notes\/(\w+)$/)[1];
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('ref_id', '${together}')->first()?->delete();`,
            ),
        );
        await page.locator('.ProseMirror').click();
        await page.keyboard.type('## Mine');
        await page.keyboard.press('Enter');
        await slash(page, 'toc', 'Table of contents');
        await block().waitFor();

        const { context: theirs, page: other } = await signIn(
            browser,
            base,
            MEMBER,
        );
        afterwards(() => theirs.close());
        await open(other, noteUrl);
        await block(other).waitFor();
        await soon(
            'the other person sees it, listing what is there',
            async () => (await listed(other)).includes('Mine'),
        );
        await other.locator('.ProseMirror p').last().click();
        await other.keyboard.type('## Theirs');
        await soon(
            'a heading they write is listed for both at once',
            async () =>
                (await listed()).includes('Theirs') &&
                (await listed(other)).includes('Theirs'),
            async () => JSON.stringify(await listed()),
        );
        await block().hover();
        await chip(2).click();
        await soon(
            'a level changed by one is changed for the other',
            async () => !(await pressed(2, other)),
        );
        await block().hover();
        await chip(2).click();
        await soon('and back', () => pressed(2, other));
        await saved(page);
        await page.screenshot({ path: `${SHOTS}/toc-together.png` });

        // A viewer reads it and goes from it, and has nothing to change
        tinker(
            `App\\Models\\Project::all()->first(fn ($p) => $p->getRouteKey() === '${project}')->members()->updateExistingPivot(App\\Models\\User::where('email', '${MEMBER}')->value('id'), ['role' => 'viewer']); echo 'ok';`,
        );
        await reopen(other);
        await block(other).waitFor();
        await soon('a viewer sees the list', async () =>
            (await listed(other)).includes('Mine'),
        );
        check('with no choice of levels', (await chip(1, other).count()) === 0);

        // ---------------------------------------- A fence it doesn't know
        // What a page from before this block does with one (measured on such a
        // page when it was built): code to read, and the note still its own
        const future = await makeNote(
            ctx,
            `Future ${RUN}`,
            '```fromlater\nlevels: 1-3\n```\n\nWords.',
        );
        await open(page, `${base}/notes/${future}`);
        await page.locator('.ProseMirror p', { hasText: 'Words.' }).waitFor();
        await saved(page);
        check(
            'a fence this page has no block for is shown as code, and stops nothing',
            (await page
                .locator('[data-sonner-toast]', { hasText: 'can’t show' })
                .count()) === 0 &&
                (await page.locator('.ProseMirror').innerText()).includes(
                    'levels: 1-3',
                ) &&
                (await page
                    .locator('.ProseMirror')
                    .getAttribute('contenteditable')) === 'true',
        );
    },
    { width: 1280, height: 800, canvas: false },
);

process.exit(failed ? 1 : 0);
