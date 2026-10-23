// A ticket's updates, said in its discussion (comment-on-ticket): its page
// shows the latest beside Discuss as a slim card, how many there are, and
// what was said in its activity, as plain words; its chat shows each as a
// card that reads as a note does -- a long one in part, all of it a click
// away -- with the way down to the latest out of sight while at the latest;
// one said over MCP while the chat is open turns up at once. On a phone, and
// in the dark, too.
import {
    deleteProject,
    open,
    runBoard,
    shareProject,
    SHOTS,
    tinker,
} from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const RUN = Date.now().toString().slice(-6);
const ME = `App\\Models\\User::where('email', '${EMAIL}')->firstOrFail()`;

await runBoard(
    '/dashboard',
    async ({ page, check, soon, afterwards }) => {
        const { project, base } = await shareProject(
            page,
            `Ticket comments ${RUN}`,
            MEMBER,
        );
        afterwards(() => deleteProject(page, base, project));
        const comment = (words) =>
            tinker(
                `App\\Mcp\\Servers\\UserServer::actingAs(${ME})->tool(App\\Mcp\\Tools\\Tickets\\CommentOnTicket::class, ['project' => '${project}', 'number' => 1, 'words' => ${JSON.stringify(words)}]); echo 'ok';`,
            );

        tinker(
            `App\\Models\\Ticket\\Ticket::file(App\\Models\\Project::where('ref_id', '${project}')->firstOrFail(), ${ME}, ['type' => 'feature', 'title' => 'Updates in the discussion', 'body' => 'What, why, and what counts as done.']); echo 'ok';`,
        );
        comment('Built the tool. **Next:** the page.');
        comment('Page done: the `latest` sits under Discuss.');

        const test = (name) => page.locator(`[data-test="${name}"]`);
        await open(page, `${base}/p/${project}/tickets?ticket=1`);
        await test('ticket-view').waitFor();

        await soon(
            'the ticket shows its latest update beside Discuss, in plain words',
            async () => {
                const latest = await test('ticket-latest')
                    .innerText()
                    .catch(() => '');

                return (
                    latest.includes(
                        'Page done: the latest sits under Discuss.',
                    ) && !latest.includes('`')
                );
            },
            () =>
                test('ticket-latest')
                    .innerText()
                    .catch(() => 'none'),
        );
        check(
            'and how many there are on the button',
            /2 messages/.test(await test('ticket-discuss').first().innerText()),
            await test('ticket-discuss').first().innerText(),
        );
        const activity = await test('ticket-activity').innerText();
        check(
            'what was said is in its activity, Markdown read as words',
            activity.includes('Built the tool. Next: the page.') &&
                !activity.includes('**'),
            activity.replace(/\n/g, ' | '),
        );
        await page.screenshot({ path: `${SHOTS}/ticket-comments.png` });

        // ------------------------------------------------ The discussion
        await test('ticket-discuss').first().click();
        await page.waitForURL(/\/chats\//);
        const drawn = page.locator('[data-chat-update] [data-update-card]');
        await soon(
            'in the chat, each update is a card that reads as a note does',
            async () =>
                (await drawn.first().locator('strong').count()) === 1 &&
                (await drawn.nth(1).locator('code').count()) === 1,
            () => drawn.count(),
        );

        comment('Said over MCP *while the chat is open*.');
        await soon(
            'and one said over MCP while it is open turns up at once',
            async () =>
                (await drawn.count()) === 3 &&
                (await drawn
                    .nth(2)
                    .locator('em')
                    .innerText()
                    .catch(() => '')) === 'while the chat is open',
            () => drawn.count(),
        );
        check(
            'a card, not a bubble: the same whoever wrote it, with who and when',
            /Test User\s+update/.test(await drawn.first().innerText()) &&
                !(await drawn
                    .first()
                    .evaluate((card) => !!card.closest('.bg-primary'))),
        );

        // A long one: shown in part, all of it a click away
        comment(
            Array.from(
                { length: 30 },
                (_, n) => `${n + 1}. A long update, line ${n + 1}.`,
            ).join('\n'),
        );
        const long = drawn.nth(3);
        await long.waitFor();
        const more = long.locator('[data-update-more]');
        const clipped = () =>
            long
                .locator('.update-body')
                .evaluate((body) => body.scrollHeight - body.clientHeight);
        await soon(
            'a long update is shown in part, with Show all',
            async () =>
                (await more.innerText().catch(() => '')) === 'Show all' &&
                (await clipped()) > 100,
        );
        await more.click();
        await soon(
            'and all of it once asked',
            async () =>
                (await clipped()) <= 2 &&
                (await more.innerText()) === 'Show less',
        );
        await more.click();
        await soon(
            'at the latest, the way down to it is out of sight',
            async () =>
                (await page.locator('[data-chat-latest]').count()) === 0,
        );
        await page.screenshot({ path: `${SHOTS}/ticket-comments-chat.png` });

        // A phone, in the dark
        await page.setViewportSize({ width: 390, height: 844 });
        await page.emulateMedia({ colorScheme: 'dark' });
        await page.evaluate(() =>
            document.documentElement.classList.add('dark'),
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('on a phone nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({
            path: `${SHOTS}/ticket-comments-phone-dark.png`,
        });
        await page.evaluate(() =>
            document.documentElement.classList.remove('dark'),
        );
        await page.emulateMedia({ colorScheme: 'light' });
    },
    { canvas: false },
);
