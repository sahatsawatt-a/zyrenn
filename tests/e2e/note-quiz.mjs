// A quiz in a note, written over MCP as a ```quiz block: a choice marked
// right or wrong as soon as it is chosen, with why; a written answer shown
// and marked by the reader; the score, passed at its mark, kept on the
// server as their best and shown after a reload; Try again; its text to
// edit; printed as its questions, then the answers. Then on a phone.
import { SHOTS, makeNote, open, reopen, runBoard, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const QUIZ = `title: Check yourself
pass: 2

? Which of these is a prime number?
- 9
+ 7
- 15
> 7 can only be divided by 1 and by itself.

? Name the three states of water.
= Solid (ice), liquid (water) and gas (steam).

? Light is faster than sound.
+ True
- False
> That is why lightning is seen before its thunder is heard.`;
const MARKDOWN = `Answer these.\n\n\`\`\`quiz\n${QUIZ}\n\`\`\`\n`;

/** The reader's best at the note's quizzes, as the server keeps them. */
const kept = (page, ref) =>
    page.evaluate(
        async (ref) =>
            (
                await (
                    await fetch(`/notes/${ref}/quiz-scores`, {
                        headers: { Accept: 'application/json' },
                    })
                ).json()
            ).scores,
        ref,
    );

const failedDesk = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const question = (n) => page.locator(`[data-question="${n}"]`);
        const option = (n, text) =>
            question(n).locator('.quiz-option', { hasText: text });
        const score = () => test('quiz-score').innerText();

        const ref = await makeNote(ctx, `Quiz ${RUN}`, MARKDOWN);
        await open(page, `${base}/notes/${ref}`);
        await test('quiz').waitFor();

        await soon(
            'a quiz written over MCP is a quiz: its title, and nothing answered yet',
            async () =>
                /Check yourself/.test(await test('quiz').innerText()) &&
                /0 of 3 right · 3 to go/.test(await score()),
            score,
        );

        // ------------------------------------------------- A choice, right
        await option(1, '7').click();
        await soon(
            'a right choice is marked right at once, with why',
            async () =>
                /quiz-right/.test(
                    (await option(1, '7').getAttribute('class')) ?? '',
                ) &&
                /Right\./.test(await question(1).innerText()) &&
                /divided by 1/.test(await question(1).innerText()),
        );
        check(
            'and the question can no longer be answered again',
            await option(1, '9').isDisabled(),
        );

        // ------------------------------------------------- A choice, wrong
        await option(3, 'False').click();
        await soon(
            'a wrong one is marked wrong, the right one shown beside it',
            async () =>
                /quiz-wrong/.test(
                    (await option(3, 'False').getAttribute('class')) ?? '',
                ) &&
                /quiz-right/.test(
                    (await option(3, 'True').getAttribute('class')) ?? '',
                ) &&
                /Not quite\./.test(await question(3).innerText()),
        );

        // ---------------------------------------------- Written, then shown
        await question(2).locator('textarea').fill('ice, water and steam');
        await question(2).getByRole('button', { name: 'Show answer' }).click();
        await soon('a written question shows its answer once asked', async () =>
            /Solid \(ice\), liquid \(water\) and gas \(steam\)/.test(
                await question(2).innerText(),
            ),
        );
        await question(2).getByRole('button', { name: 'I got it' }).click();
        await soon(
            'marked by the reader, the score is counted and passed at its mark',
            async () =>
                /2 of 3 right/.test(await score()) &&
                (await test('quiz-passed').count()) === 1,
            score,
        );
        await page.screenshot({ path: `${SHOTS}/note-quiz.png` });

        let best;
        await soon(
            'the server keeps it as their best',
            async () => {
                best = (await kept(page, ref))['Check yourself'];

                return best?.best === 2 && best.total === 3 && best.passed;
            },
            () => JSON.stringify(best),
        );

        // ---------------------------------------------- Shown after a reload
        await reopen(page);
        await test('quiz').waitFor();
        await soon(
            'after a reload the quiz starts again, and says their best',
            async () =>
                /0 of 3 right/.test(await score()) &&
                /Your best: 2 of 3 · passed/.test(
                    await test('quiz-best').innerText(),
                ),
            () => test('quiz-best').innerText(),
        );

        // A worse try is not their best
        await option(1, '15').click();
        await option(3, 'False').click();
        await question(2).getByRole('button', { name: 'Show answer' }).click();
        await question(2).getByRole('button', { name: 'Not yet' }).click();
        await soon('a worse try is counted', async () =>
            /0 of 3 right/.test(await score()),
        );
        check(
            'but the best stays',
            await until(async () => {
                const now = (await kept(page, ref))['Check yourself'];

                return now?.best === 2 && now.passed ? now : null;
            }),
        );

        // --------------------------------------------------------- Try again
        await test('quiz-again').click();
        await soon(
            'Try again clears every answer',
            async () =>
                /0 of 3 right · 3 to go/.test(await score()) &&
                !(await option(1, '9').isDisabled()),
            score,
        );

        // ---------------------------------------------------- Its own text
        await test('quiz-edit').click();
        await soon('Edit shows the text it is written in', async () =>
            /\? Which of these is a prime number\?/.test(
                await page.locator('.quiz-source').innerText(),
            ),
        );
        await test('quiz-edit').click();
        await soon(
            'and Done puts it away',
            async () => !(await page.locator('.quiz-source').isVisible()),
        );

        // ------------------------------------------------------- Printed
        await page.emulateMedia({ media: 'print' });
        const printed = page.locator('.quiz-print');
        check(
            'printed, it is the questions, then their answers',
            (await printed.isVisible()) &&
                !(await page.locator('.quiz').isVisible()) &&
                /Answers[\s\S]*Solid \(ice\)/.test(await printed.innerText()),
            await printed.innerText().catch(() => 'not shown'),
        );
        await page.emulateMedia({ media: 'screen', colorScheme: 'dark' });
        await option(1, '7').click();
        await page.screenshot({ path: `${SHOTS}/note-quiz-dark.png` });
        await page.emulateMedia({ colorScheme: 'light' });
    },
    { canvas: false },
);

// ----------------------------------------------------------------- A phone
const failedPhone = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = await makeNote(ctx, `Quiz phone ${RUN}`, MARKDOWN);
        await open(page, `${base}/notes/${ref}`);
        const quiz = page.locator('[data-test="quiz"]');
        await quiz.waitFor();

        await page
            .locator('[data-question="1"] .quiz-option', { hasText: '7' })
            .click();
        await soon('on a phone a choice is marked too', async () =>
            /Right\./.test(
                await page.locator('[data-question="1"]').innerText(),
            ),
        );

        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('and nothing runs off its side', wide <= 390, `${wide}`);
        await quiz.screenshot({ path: `${SHOTS}/note-quiz-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
