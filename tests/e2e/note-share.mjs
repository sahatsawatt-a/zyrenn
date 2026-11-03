// A note shared to read with anyone who has its link: switched on from its
// toolbar, the link opened by someone signed out -- its title and words, a
// quiz answered and kept in their browser, a reveal opened, a board of its
// owner's said rather than shown -- then switched off, the link gone.
import { makeNote, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const MARKDOWN = `Read this first.

\`\`\`quiz
title: Check yourself
pass: 1

? Which of these is a prime number?
- 9
+ 7
> 7 can only be divided by 1 and by itself.
\`\`\`

:::reveal Why it matters
Primes are what every number is built from.
:::

\`\`\`board
board: nothingtosee1
\`\`\`
`;

await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);

        const ref = await makeNote(ctx, `Shared ${RUN}`, MARKDOWN);
        await open(page, `${base}/notes/${ref}`);
        await test('quiz').waitFor();

        // ------------------------------------------------ Switched on
        await test('note-share').click();
        await test('note-share-dialog').waitFor();
        await test('note-share-switch').click();
        await test('note-share-url').waitFor();
        // Given at the public address when there is one; here, this one
        const given = await test('note-share-url').inputValue();
        const url = base + new URL(given).pathname;
        check(
            'switched on, it has a link of its own to copy',
            /\/shared\/notes\/[A-Za-z0-9]{40}$/.test(url),
            url,
        );
        await page.keyboard.press('Escape');
        check(
            'and its toolbar says it is shared',
            /Shared/.test(await test('note-share').innerText()),
        );

        // ------------------------------------- Opened by someone signed out
        const stranger = await page.context().browser().newContext();
        const reader = await stranger.newPage();
        const failures = [];
        reader.on('pageerror', (error) => failures.push(error.message));
        reader.on('response', (response) => {
            if (response.status() >= 400) {
                failures.push(`${response.status()} ${response.url()}`);
            }
        });
        const theirs = (id) => reader.locator(`[data-test="${id}"]`);

        try {
            await reader.goto(url);
            await theirs('public-note').waitFor();
            check(
                'someone signed out reads its title and words',
                (await theirs('public-note-title').innerText()) ===
                    `Shared ${RUN}` &&
                    /Read this first/.test(
                        await theirs('public-note').innerText(),
                    ),
            );
            check(
                'and cannot change it',
                (await reader.locator('[contenteditable="true"]').count()) ===
                    0,
            );

            const right = reader
                .locator('[data-question="1"] .quiz-option')
                .filter({ hasText: '7' });
            await right.click();
            await soon(
                'its quiz is answered, marked right with why',
                async () =>
                    /quiz-right/.test(
                        (await right.getAttribute('class')) ?? '',
                    ) &&
                    /divided by 1/.test(
                        await reader.locator('[data-question="1"]').innerText(),
                    ),
            );
            await soon(
                'their best is kept in their own browser, not the server',
                async () =>
                    /"Check yourself"/.test(
                        (await reader.evaluate(() =>
                            Object.entries(localStorage)
                                .filter(([key]) =>
                                    key.startsWith('zyrenn:quiz:'),
                                )
                                .map(([, value]) => value)
                                .join(''),
                        )) ?? '',
                    ),
            );

            await theirs('reveal-toggle').click();
            await soon('its reveal opens', async () =>
                /what every number is built from/.test(
                    await theirs('reveal').innerText(),
                ),
            );
            check(
                "a board of its owner's is said, not shown",
                (await theirs('private-block').count()) === 1 &&
                    /A board is kept in ZyrenN/.test(
                        await theirs('private-block').innerText(),
                    ),
            );
            check(
                'and nothing it asks for is refused',
                failures.length === 0,
                failures.join('; '),
            );
        } finally {
            await stranger.close();
        }

        // ---------------------------------------------- Switched off
        await test('note-share').click();
        await test('note-share-switch').click();
        await soon(
            'switched off, the link is gone',
            async () => (await test('note-share-url').count()) === 0,
        );
        const after = await fetch(url);
        check(
            'and no longer opens the note',
            after.status === 404,
            String(after.status),
        );
        await page.keyboard.press('Escape');
    },
    { canvas: false },
);

// Nothing of the run's is left shared
tinker(
    `App\\Models\\Note\\Note::where('title', 'Shared ${RUN}')->update(['share_token' => null, 'shared_at' => null]); echo 'ok';`,
);
