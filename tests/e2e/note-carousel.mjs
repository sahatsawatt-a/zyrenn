// A carousel in a note (#200): several pictures shown one at a time.
// Written as a ":::carousel" fence, it shows one picture, with
// arrows and dots to go on; a slide moves, takes a caption and comes out;
// pictures next to one another become one from the block menu, and /carousel
// makes one from the Drive; double-clicked, the viewer steps through only its
// own. All of it is kept as the fence in Markdown, and on paper every picture
// is there. Then on a phone, where a swipe moves it on.
import { fileURLToPath } from 'node:url';
import {
    SHOTS,
    makeNote,
    open,
    putInDrive,
    runBoard,
    saved,
    slash,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const photo = (name) =>
    fileURLToPath(
        new URL(`../../public/demo/editor/${name}.jpg`, import.meta.url),
    );

const markdownOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('ref_id', '${ref}')->value('content')));`,
        ),
    );

/**
 * A note whose body is this Markdown. Made over MCP, then filled behind the
 * scenes: MCP writes no block the built app being served lacks
 * (NoteBlocks::unserved), and a suite runs on the dev server's newer one.
 */
const noteOf = async (ctx, title, markdown) => {
    const ref = await makeNote(ctx, title, 'Soon.');
    const said = Buffer.from(markdown).toString('base64');

    tinker(
        `config(['app.serve_built' => false]); $n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $n->content = App\\Support\\Markdown\\TiptapMarkdown::toDoc(base64_decode('${said}')); $n->save(); echo 'ok';`,
    );

    return ref;
};

/** The four demo pictures in the test account's Drive, by name. */
const pictures = (ctx) =>
    Object.fromEntries(
        ['fjord', 'river', 'road', 'snow'].map((name) => [
            name,
            putInDrive(ctx, photo(name), `${name}-${RUN}.jpg`, 'image/jpeg'),
        ]),
    );

const failedDesk = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const at = pictures(ctx);
        const file = (name) => `/drive/files/${at[name]}`;

        const ref = await noteOf(
            ctx,
            `Carousel ${RUN}`,
            `Before.\n\n:::carousel\n![Fjord](${file('fjord')})\n![River](${file('river')})\n![Road](${file('road')})\n:::\n\nBetween.\n\n![Snow](${file('snow')})\n\n![Fjord again](${file('fjord')})\n\nAfter.\n`,
        );
        await open(page, `${base}/notes/${ref}`);
        await page.waitForSelector('.ProseMirror');
        await saved(page);
        await page
            .locator('[aria-label="Note title"]:not([readonly])')
            .waitFor();

        const carousels = byTest('carousel');
        const first = carousels.first();
        const slides = first.locator('[data-test="carousel-slide"]');
        const track = first.locator('.carousel-track');
        const scrolled = () => track.evaluate((row) => row.scrollLeft);
        const width = () => track.evaluate((row) => row.clientWidth);

        // ------------------------------------------------ As written
        await soon(
            'a :::carousel fence over MCP is one carousel of its pictures',
            async () =>
                (await carousels.count()) === 1 && (await slides.count()) === 3,
            () => slides.count(),
        );
        await until(() =>
            slides
                .first()
                .locator('img')
                .evaluate((img) => img.complete && img.naturalWidth > 0),
        );
        const slideBox = await slides.first().boundingBox();
        const trackBox = await track.boundingBox();
        check(
            'one picture at a time, as wide as the carousel',
            Math.abs(slideBox.width - trackBox.width) < 2 &&
                (await track.evaluate((row) => row.scrollWidth)) >
                    trackBox.width * 2.5,
            `${slideBox.width} in ${trackBox.width}`,
        );
        check(
            'each picture carries its caption, and there is a dot for each',
            (await slides
                .first()
                .locator('[data-test="slide-caption"]')
                .inputValue()) === 'Fjord' &&
                (await first.locator('[data-test="carousel-dot"]').count()) ===
                    3,
        );

        // ------------------------------------------------ Going along
        await first.hover();
        await first.locator('[data-test="carousel-next"]').click();
        await soon(
            'the next arrow slides on to the second picture, and its dot is lit',
            async () =>
                Math.abs((await scrolled()) - (await width())) < 2 &&
                (await first
                    .locator('[data-test="carousel-dot"]')
                    .nth(1)
                    .getAttribute('aria-current')) === 'true',
            scrolled,
        );
        await first.locator('[data-test="carousel-dot"]').nth(2).click();
        await soon(
            'a dot goes straight to its picture, and at the end there is no next',
            async () =>
                Math.abs((await scrolled()) - 2 * (await width())) < 2 &&
                (await first
                    .locator('[data-test="carousel-next"]')
                    .isDisabled()),
            scrolled,
        );
        await first.locator('[data-test="carousel-dot"]').first().click();
        await until(async () => (await scrolled()) < 2);

        // ------------------------------------------------ The viewer
        await slides.nth(0).locator('img').dblclick();
        const viewer = page.getByRole('dialog', { name: /fjord/i });
        await soon(
            'opened, the viewer steps through only the carousel’s pictures',
            async () => /1 \/ 3/.test(await viewer.innerText().catch(() => '')),
            () => viewer.innerText().catch(() => ''),
        );
        await page.keyboard.press('Escape');
        await viewer.waitFor({ state: 'detached' });

        // ------------------------------------------- Changing a slide
        const caption = slides.first().locator('[data-test="slide-caption"]');
        await caption.fill('Fjord at dawn');
        await caption.press('Enter');
        await slides.first().hover();
        await slides.first().locator('[data-test="slide-later"]').click();
        await soon(
            'a slide moves later, its caption with it',
            async () =>
                (await slides
                    .nth(1)
                    .locator('[data-test="slide-caption"]')
                    .inputValue()) === 'Fjord at dawn',
        );
        await slides.last().hover();
        await slides.last().locator('[data-test="slide-remove"]').click();
        await soon(
            'and one comes out of it',
            async () => (await slides.count()) === 2,
        );

        // ------------------------------- Pictures next to one another
        const snow = page.locator('.ProseMirror > .image-block').first();
        await snow.hover();
        await byTest('block-grip').click();
        await soon('the block menu offers a carousel of the two', async () =>
            /of 2/.test(await byTest('block-carousel').innerText()),
        );
        await byTest('block-carousel').click();
        await soon(
            'they become one carousel, in their order',
            async () =>
                (await carousels.count()) === 2 &&
                (await carousels
                    .nth(1)
                    .locator('[data-test="carousel-slide"]')
                    .count()) === 2,
        );

        // ------------------------------------------- From /carousel
        // The editor takes the click a moment after the browser does; keys
        // pressed sooner act where its caret was (#196)
        await page.locator('.ProseMirror p', { hasText: 'After.' }).click();
        await until(() =>
            page.evaluate(() => {
                const { state } = document.querySelector('.ProseMirror').editor;

                return state.selection.$from.parent.textContent === 'After.';
            }),
        );
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await slash(page, 'carousel');
        await page
            .getByRole('heading', { name: 'Add pictures and videos' })
            .waitFor();
        await page.getByRole('button', { name: 'From Drive' }).click();
        await page.getByRole('button', { name: `road-${RUN}.jpg` }).click();
        await page.getByRole('button', { name: `river-${RUN}.jpg` }).click();
        await page.getByRole('button', { name: /^Insert 2/ }).click();
        await soon(
            '/carousel makes one of the pictures picked from the Drive, in the order picked',
            async () =>
                (await carousels.count()) === 3 &&
                (await carousels
                    .nth(2)
                    .locator('[data-test="slide-caption"]')
                    .first()
                    .inputValue()) === `road-${RUN}.jpg`,
        );
        await page
            .getByRole('heading', { name: 'Add pictures and videos' })
            .waitFor({ state: 'detached' });
        await carousels.nth(2).scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/note-carousel.png` });

        // ------------------------------------------------ As Markdown
        await saved(page);
        let markdown = '';
        await soon(
            'kept as :::carousel fences, a line for each picture',
            async () => {
                markdown = markdownOf(ref);

                return (
                    markdown.includes(
                        `:::carousel\n![River](${file('river')})\n![Fjord at dawn](${file('fjord')})\n:::\n\nBetween.\n\n:::carousel\n![Snow](${file('snow')})\n![Fjord again](${file('fjord')})\n:::`,
                    ) &&
                    markdown.includes(
                        `:::carousel\n![road-${RUN}.jpg](${file('road')})\n![river-${RUN}.jpg](${file('river')})\n:::`,
                    )
                );
            },
            () => markdown.replace(/\n/g, ' | '),
        );

        // ------------------------------------------------ On paper
        await open(page, `${base}/notes/${ref}?print=simple`);
        await page.emulateMedia({ media: 'print' });
        await carousels.first().waitFor();
        const printed = await slides.evaluateAll((all) =>
            all.map((one) => {
                const box = one.getBoundingClientRect();
                return { x: box.x, y: box.y, w: box.width };
            }),
        );
        check(
            'printed, every picture is there, two to a row',
            printed.length === 2 &&
                printed[0].y === printed[1].y &&
                printed[1].x > printed[0].x + printed[0].w - 1 &&
                !(await carousels
                    .first()
                    .locator('[data-test="carousel-next"]')
                    .isVisible()),
            JSON.stringify(printed),
        );
        await page.screenshot({
            path: `${SHOTS}/note-carousel-print.png`,
            fullPage: true,
        });
        await page.emulateMedia({ media: 'screen' });
    },
    { canvas: false },
);

// ------------------------------------------- A phone, and a reader
const failedPhone = await runBoard(
    '/notes',
    async (ctx) => {
        const { browser, page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const at = pictures(ctx);
        const ref = await noteOf(
            ctx,
            `Carousel phone ${RUN}`,
            `A place.\n\n:::carousel\n![Fjord](/drive/files/${at.fjord})\n![River](/drive/files/${at.river})\n![Road](/drive/files/${at.road})\n:::\n`,
        );
        const touch = {
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
        };
        const loaded = (on) =>
            until(() =>
                on
                    .locator('[data-test="carousel-slide"] img')
                    .first()
                    .evaluate((img) => img.complete && img.naturalWidth > 0),
            );

        // ------------------------------------------ Written on a phone
        const phone = await browser.newContext({
            ...touch,
            storageState: await page.context().storageState(),
        });
        afterwards(() => phone.close());
        const mine = await phone.newPage();
        await open(mine, `${base}/notes/${ref}`);
        const track = mine.locator('.carousel-track');
        await track.waitFor();
        await loaded(mine);

        const box = await track.boundingBox();
        check(
            'on a phone it fits the page',
            box.x >= 0 && box.x + box.width <= 390,
            `${box.x} ${box.width}`,
        );
        check(
            'nothing runs off the side, and no arrows cover the picture',
            (await mine.evaluate(() => document.documentElement.scrollWidth)) <=
                390 &&
                !(await mine
                    .locator('[data-test="carousel-next"]')
                    .isVisible()),
        );

        // A finger drawn to the left, as the phone sends it: touches, not a
        // gesture made up (Input.synthesizeScrollGesture scrolls nothing here)
        const cdp = await phone.newCDPSession(mine);
        const y = Math.round(box.y + box.height / 2);
        const touchAt = (type, x) =>
            cdp.send('Input.dispatchTouchEvent', {
                type,
                touchPoints: x === null ? [] : [{ x, y }],
            });
        const from = Math.round(box.x + box.width * 0.8);
        await touchAt('touchStart', from);
        for (let x = from - 10; x >= from - box.width * 0.6; x -= 10) {
            await touchAt('touchMove', x);
        }
        await touchAt('touchEnd', null);
        await soon(
            'a swipe moves it on to the next picture, and it stops there',
            async () => {
                const left = await track.evaluate((row) => row.scrollLeft);
                const one = await track.evaluate((row) => row.clientWidth);

                return Math.abs(left - one) < 2;
            },
            () => track.evaluate((row) => row.scrollLeft),
        );
        await soon(
            'and its dot says so',
            async () =>
                (await mine
                    .locator('[data-test="carousel-dot"]')
                    .nth(1)
                    .getAttribute('aria-current')) === 'true',
        );
        await mine.screenshot({ path: `${SHOTS}/note-carousel-phone.png` });

        // ---------------------------------- Read through its public link
        const token = tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${ref}')->first(); $n->forceFill(['share_token' => Illuminate\\Support\\Str::random(40), 'shared_at' => now()])->save(); echo $n->share_token;`,
        );
        const stranger = await browser.newContext(touch);
        afterwards(() => stranger.close());
        const reader = await stranger.newPage();
        await open(reader, `${base}/shared/notes/${token}`);
        await reader.locator('[data-test="carousel"]').waitFor();
        await loaded(reader);
        check(
            'a reader sees the captions, with nothing to change',
            (await reader.locator('p.slide-caption').first().innerText()) ===
                'Fjord' &&
                (await reader.locator('[data-test="carousel-add"]').count()) ===
                    0 &&
                (await reader
                    .locator('[data-test="slide-caption"]')
                    .count()) === 0,
        );
        await reader.locator('[data-test="carousel-slide"] img').first().tap();
        await soon(
            'one tap opens it full size, with the carousel’s pictures to step through',
            async () =>
                /1 \/ 3/.test(
                    await reader
                        .getByRole('dialog')
                        .innerText()
                        .catch(() => ''),
                ),
        );
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
