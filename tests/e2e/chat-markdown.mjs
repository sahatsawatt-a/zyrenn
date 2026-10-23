// Markdown in what people type in the app's own chats -- a group, a direct
// message, a ticket's discussion: bold, code, lists, a code block that
// scrolls, a quote, readable on one's own accent bubble; a few emoji still
// large, a bare address still a link, and nothing typed ever run as HTML.
// A customer's chat stays plain words, as they go out to LINE and the rest.
import {
    deleteProject,
    open,
    runBoard,
    shareProject,
    tinker,
} from './harness.mjs';

const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const RUN = Date.now().toString().slice(-6);

const MARKED = [
    '**Ship it** on `main` today',
    '- one',
    '- two',
    '',
    '> as agreed',
    '',
    '```',
    'const veryLongLineThatGoesOnAndOn = "far past the width of any bubble, so it scrolls sideways";',
    '```',
].join('\n');

await runBoard(
    '/dashboard',
    async ({ page, check, soon, afterwards }) => {
        const { project, base } = await shareProject(
            page,
            `Chat markdown ${RUN}`,
            MEMBER,
        );
        afterwards(() => deleteProject(page, base, project));

        const PROJECT = `App\\Models\\Project::where((new App\\Models\\Project)->getRouteKeyName(), '${project}')->firstOrFail()`;
        const group = tinker(
            `$p = ${PROJECT}; $people = $p->members()->pluck('users.id'); $r = App\\Models\\Chat\\ChatRoom::startGroup($p, $p->members()->firstOrFail(), 'Team ${RUN}', $people); echo $r->ref_id;`,
        );

        const input = page.locator('[data-chat-input]');
        const mine = page.locator('[data-chat-mine]');
        const say = async (words) => {
            const before = await mine.count();
            await input.fill(words);
            await input.press('Enter');
            await soon(
                `(sent: ${words.split('\n')[0].slice(0, 30)})`,
                async () => (await mine.count()) > before,
            );

            return mine.last();
        };

        await open(page, `${base}/chats/${group}`);
        await input.waitFor();
        check(
            'the box says Markdown works',
            /Markdown works/.test(
                await page.locator('form').filter({ has: input }).innerText(),
            ),
        );

        // ---------------------------------------------------------- Markdown
        const marked = await say(MARKED);
        const rich = marked.locator('[data-chat-rich]');
        await soon(
            'Markdown typed in a group is set out in the bubble',
            async () =>
                (await rich
                    .locator('strong', { hasText: 'Ship it' })
                    .count()) === 1 &&
                (await rich.locator('code', { hasText: 'main' }).count()) ===
                    1 &&
                (await rich.locator('li').count()) === 2 &&
                (await rich.locator('blockquote').count()) === 1,
        );
        check(
            'with no marks left showing',
            !/\*\*|```/.test(await rich.innerText()),
            await rich.innerText(),
        );
        const scrolls = await rich
            .locator('pre')
            .evaluate((pre) => pre.scrollWidth > pre.clientWidth + 10);
        check('a long line of code scrolls sideways in its bubble', scrolls);
        const colours = await rich.evaluate((bubble) => {
            const code = bubble.querySelector('code');

            return {
                words: getComputedStyle(bubble).color,
                code: getComputedStyle(code).color,
                bubble: getComputedStyle(bubble).backgroundColor,
            };
        });
        check(
            'code on one’s own accent bubble is written in the bubble’s own colour',
            colours.code === colours.words && colours.words !== colours.bubble,
            JSON.stringify(colours),
        );
        await page.screenshot({ path: '/tmp/zyrenn-e2e/chat-markdown.png' });

        // -------------------------------------------------- what stays as it was
        const party = await say('🎉');
        check(
            'a few emoji alone are still large',
            (await party.locator('[data-chat-emoji-only]').count()) === 1,
        );
        const plain = await say('see https://example.com/page and snake_case');
        check(
            'plain words stay plain, and an address in them still links',
            (await plain.locator('[data-chat-rich]').count()) === 0 &&
                (await plain
                    .locator('a[href="https://example.com/page"]')
                    .count()) === 1,
        );
        const linked = await say(
            '[the plan](https://example.com/plan) is **here**',
        );
        check(
            'a Markdown link opens in a new tab',
            (await linked
                .locator('a[href="https://example.com/plan"][target="_blank"]')
                .count()) === 1,
        );

        // ------------------------------------------------------------- safety
        const unsafe = await say(
            '<img src=x onerror="window.__ran=1"> and [click](javascript:window.__ran=1) **now**',
        );
        check(
            'nothing typed is ever run as HTML, nor a link to script',
            (await unsafe.locator('img').count()) === 0 &&
                (await unsafe.locator('a[href^="javascript"]').count()) === 0 &&
                (await page.evaluate(() => window.__ran)) === undefined &&
                /<img src=x/.test(await unsafe.innerText()),
            await unsafe.innerText(),
        );

        // ----------------------------------------------- a customer's chat: plain
        const customer = tinker(
            `$p = ${PROJECT}; $r = App\\Models\\Chat\\ChatRoom::startGroup($p, $p->members()->firstOrFail(), 'Customer ${RUN}'); $r->forceFill(['link' => ['service' => 'line', 'connection' => 'none', 'chat' => 'U1']])->save(); $r->becomeCustomers(); $r->messages()->create(['role' => 'user', 'user_id' => $p->members()->firstOrFail()->id, 'content' => 'We **will** ship', 'meta' => ['internal' => true]]); echo $r->ref_id;`,
        );
        await open(page, `${base}/chats/${customer}`);
        await soon(
            'in a customer’s chat, words stay as they are sent to them',
            async () =>
                (await page.getByText('We **will** ship').count()) === 1 &&
                (await page.locator('[data-chat-rich]').count()) === 0,
        );
        check(
            'and its box says nothing of Markdown',
            !/Markdown works/.test(
                await page
                    .locator('form')
                    .filter({ has: input })
                    .innerText()
                    .catch(() => ''),
            ),
        );
    },
    { canvas: false },
);
