// Where a page is, on one line: a note two folders deep. On a phone the bar
// keeps its height, showing "…" and the note's title cut short, and "…"
// lists the pages before it, which lead there. On a wide screen every step
// shows, still on one line. Makes a note and two folders of E2E_EMAIL's and
// takes them away again.
import { open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const user = `App\\Models\\User::where('email', '${process.env.E2E_EMAIL ?? 'test@example.com'}')->first()`;
const OUTER = `Crumbs ${RUN}`;
const INNER = `A rather long folder name for a phone ${RUN}`;
const TITLE = `A rather long note title to cut short on a phone ${RUN}`;

const makeNote = (ctx) => {
    const ref = tinker(
        `${'App\\Mcp\\Servers\\UserServer'}::actingAs(${user})->tool(App\\Mcp\\Tools\\Notes\\CreateNote::class, ['title' => '${TITLE}', 'folder' => '${OUTER}/${INNER}', 'markdown' => 'Words.']); echo ${user}->notes()->where('title', '${TITLE}')->value('ref_id');`,
    );
    ctx.afterwards(() =>
        tinker(
            `App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()?->forceDelete(); App\\Models\\Note\\NoteFolder::where('name', '${INNER}')->delete(); App\\Models\\Note\\NoteFolder::where('name', '${OUTER}')->delete(); echo 'ok';`,
        ),
    );

    return ref;
};

// The bar's height, and the breadcrumbs' own: one line of text is about 20
const sizes = (page) =>
    page.evaluate(() => ({
        bar:
            document.querySelector('header')?.getBoundingClientRect().height ??
            0,
        crumbs:
            document
                .querySelector('nav[aria-label="breadcrumb"] ol')
                ?.getBoundingClientRect().height ?? 0,
    }));

const failedPhone = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = makeNote(ctx);
        await open(page, `${base}/notes/${ref}`);
        const before = page.locator('[data-test="breadcrumbs-before"]');
        await before.waitFor();
        const size = await sizes(page);
        check(
            'on a phone, one line: the bar keeps its height',
            size.crumbs <= 28 && size.bar <= 64,
            JSON.stringify(size),
        );
        const page_ = page.locator(
            'nav[aria-label="breadcrumb"] [aria-current="page"]',
        );
        check(
            'and the note’s title is cut short rather than wrapped',
            await page_.evaluate((el) => el.scrollWidth > el.clientWidth),
        );

        await before.click();
        const items = page.getByRole('menuitem');
        await soon(
            '"…" lists the pages before it',
            async () => {
                const said = await items.allInnerTexts();

                return (
                    said.includes(OUTER) &&
                    said.includes(INNER) &&
                    said[0] === 'Notes'
                );
            },
            () => items.allInnerTexts(),
        );
        await items.filter({ hasText: INNER }).click();
        await soon('and each leads there', async () =>
            /\/notes\?folder=/.test(page.url()),
        );
    },
    { width: 390, height: 844, canvas: false },
);

const failedWide = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check } = ctx;
        const base = new URL(page.url()).origin;
        const ref = makeNote(ctx);
        await open(page, `${base}/notes/${ref}`);
        await page.locator('nav[aria-label="breadcrumb"]').waitFor();
        const said = await page
            .locator('nav[aria-label="breadcrumb"]')
            .innerText();
        const size = await sizes(page);
        check(
            'on a wide screen every step shows, on one line',
            said.includes('Notes') &&
                said.includes(OUTER) &&
                said.includes(INNER) &&
                (await page
                    .locator('[data-test="breadcrumbs-before"]')
                    .isVisible()) === false &&
                size.crumbs <= 28,
            `${said} ${JSON.stringify(size)}`,
        );
    },
    { width: 1280, height: 800, canvas: false },
);

process.exitCode = failedPhone || failedWide ? 1 : 0;
