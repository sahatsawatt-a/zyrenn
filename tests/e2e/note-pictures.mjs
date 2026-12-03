// A note's pictures come quickly: each is a copy as wide as the page rather
// than the photo itself, has its room before it has come, so nothing under it
// moves, and one far down is fetched only when it is read to. Opened full
// size it is the photo. And a note pointed at in its list is fetched before
// the click, without the list taking that for being left.
import { fileURLToPath } from 'node:url';
import {
    open,
    putInDrive,
    reopen,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const USER = `App\\Models\\User::where('email', '${WHO}')->first()`;
const NAMES = ['fjord', 'river', 'road', 'snow'];
const photo = (name) =>
    fileURLToPath(
        new URL(`../../public/demo/editor/${name}.jpg`, import.meta.url),
    );

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const refs = NAMES.map((name) =>
            putInDrive(ctx, photo(name), `${name}-${RUN}.jpg`, 'image/jpeg'),
        );
        const note = (title, blocks) => {
            const ref = tinker(
                `$n = ${USER}->notes()->create(['title' => '${title}', 'content' => ['type' => 'doc', 'content' => [${blocks.join(',')}]]]); echo $n->ref_id;`,
            );
            afterwards(() =>
                tinker(
                    `App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
                ),
            );

            return ref;
        };
        const words = (text) =>
            `['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => '${text}']]]`;
        const ref = note(`Pictures ${RUN}`, [
            words('At the start.'),
            ...refs.flatMap((file, at) => [
                `['type' => 'image', 'attrs' => ['src' => '/drive/files/${file}', 'size' => 'full']]`,
                // Far enough apart for the last to be well out of sight
                ...Array.from({ length: 25 }, (_, line) =>
                    words(`Words ${line} under picture ${at}.`),
                ),
            ]),
            words('At the end.'),
        ]);

        // What is asked of the Drive, and what came
        const asked = [];
        page.on('response', (response) => {
            const url = new URL(response.url());

            if (url.pathname.startsWith('/drive/files/')) {
                asked.push({
                    file: url.pathname.split('/').pop(),
                    as: url.searchParams.get('as'),
                    type: response.headers()['content-type'],
                });
            }
        });

        const shown = page.locator('.image-frame img');
        const has = (at) =>
            shown
                .nth(at)
                .evaluate((img) => img.complete && img.naturalWidth > 0);
        const end = page.locator('.ProseMirror p', { hasText: 'At the end.' });
        const endAt = () =>
            end.evaluate((p) =>
                Math.round(p.getBoundingClientRect().top + window.scrollY),
            );
        const last = refs.length - 1;

        // -------------------------------------------- Only what is near, in its room
        await open(page, `${base}/notes/${ref}`);
        await end.waitFor({ state: 'attached' });
        await soon('the first picture is shown', () => has(0));
        check(
            'one far down is not fetched yet',
            !asked.some(({ file }) => file === refs[last]) &&
                !(await has(last)),
            JSON.stringify(asked),
        );
        const room = await shown.nth(last).evaluate((img) => {
            const box = img.getBoundingClientRect();

            return {
                height: box.height,
                wide: box.width / box.height,
                is: Number(img.width) / Number(img.height),
            };
        });
        check(
            'but has its room, in its own shape',
            room.height > 200 && Math.abs(room.wide - room.is) < 0.02,
            JSON.stringify(room),
        );

        const before = await endAt();
        await shown.nth(last).scrollIntoViewIfNeeded();
        await soon('read to, it comes', () => has(last));
        check(
            'and nothing under it has moved',
            Math.abs((await endAt()) - before) <= 2,
            `${before} then ${await endAt()}`,
        );
        check(
            'each is asked for as the page shows it',
            asked.length > 0 && asked.every(({ as }) => as === 'page'),
            JSON.stringify(asked),
        );

        // -------------------------------------------- The copy, once it is made
        await until(
            () =>
                tinker(
                    `echo App\\Support\\Drive\\Thumbnails::kept(App\\Models\\Drive\\DriveFile::where('ref_id', '${refs[0]}')->first(), 'page') ? 'yes' : 'no';`,
                ) === 'yes',
            { timeout: 30000 },
        );
        await page.evaluate(() => window.scrollTo(0, 0));
        asked.length = 0;
        await reopen(page);
        await soon(
            'opened again, it is the small copy that comes',
            () =>
                asked.some(
                    ({ file, type }) =>
                        file === refs[0] && type === 'image/webp',
                ),
            () => JSON.stringify(asked),
        );
        await soon('and is shown', () => has(0));

        // -------------------------------------------- Full size, the photo itself
        asked.length = 0;
        await shown.first().dblclick();
        await soon(
            'opened full size, it is the photo',
            () =>
                asked.some(
                    ({ file, as, type }) =>
                        file === refs[0] &&
                        as === null &&
                        type === 'image/jpeg',
                ),
            () => JSON.stringify(asked),
        );
        await page.keyboard.press('Escape');

        // -------------------------------------------- Pointed at in the list
        await open(page, `${base}/notes`);
        const pages = [];
        page.on('request', (request) => {
            if (new URL(request.url()).pathname === `/notes/${ref}`) {
                pages.push(request.headers().purpose ?? 'visit');
            }
        });
        const card = page.locator(`a[href$="/notes/${ref}"]`).first();
        const fetched = page.waitForResponse(
            (response) => new URL(response.url()).pathname === `/notes/${ref}`,
        );
        await card.hover();
        await fetched;
        check(
            'a note pointed at is fetched ahead',
            pages.length === 1 && pages[0] === 'prefetch',
            pages.join(),
        );

        // The list is still there, and still follows its space
        note(`Meanwhile ${RUN}`, [words('Made elsewhere.')]);
        await page
            .getByText(`Meanwhile ${RUN}`)
            .first()
            .waitFor({ timeout: 15000 })
            .then(
                () => check('and the list still shows what is made', true),
                () => check('and the list still shows what is made', false),
            );

        // Pointed at afresh: what was fetched is kept only for a moment
        await page.mouse.move(2, 2);
        pages.length = 0;
        await card.hover();
        await until(() => pages.length > 0, { timeout: 3000 }).catch(() => {});
        await card.click();
        await page
            .locator('.ProseMirror', { hasText: 'At the start.' })
            .waitFor();
        check(
            'clicked, it opens without being asked for again',
            !pages.includes('visit'),
            pages.join(),
        );
    },
    { height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
