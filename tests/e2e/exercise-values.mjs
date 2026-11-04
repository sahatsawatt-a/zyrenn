// Questions whose numbers or names change each try: the same numbers when the
// page is opened again, marked by them, new ones for the next try; a stranger's
// page never holds a formula; written in the editor with a look at how it comes
// out, and told what is wrong; a question's options kept as written; its words
// drawn as they are typed, each value by name. Then on a phone.
import {
    SHOTS,
    makeExercise,
    open,
    reopen,
    runBoard,
    tinker,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

const SUM = {
    id: 'q-sum',
    kind: 'number',
    vars: {
        a: { from: 100, to: 9000 },
        b: { from: 100, to: 9000 },
        who: { pick: ['Mali', 'Niran'] },
    },
    prompt: '{{who}} adds {{a}} and {{b}}. What comes out?',
    answer: 'a + b',
    why: 'It comes to {{= a + b}}.',
};

const PICK = {
    id: 'q-pick',
    kind: 'choice',
    shuffle: false,
    vars: { a: { from: 3, to: 90 } },
    prompt: 'What is double {{a}}?',
    options: [
        { text: '{{= a * 2}}', right: true },
        { text: '{{= a + 1000}}' },
        { text: 'None of these' },
    ],
};

const numbers = async (question) => {
    const found = /adds (\d+) and (\d+)/.exec(await question.innerText());

    return found ? [Number(found[1]), Number(found[2])] : null;
};

const test = (id, within) => within.locator(`[data-test="${id}"]`);

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = makeExercise(ctx, `Sums ${RUN}`, [SUM, PICK]);

        // ------------------------------------------------ Doing it
        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner', page);
        await runner.waitFor();
        const sum = runner.locator('[data-question="1"]');
        const pick = runner.locator('[data-question="2"]');
        const first = await numbers(sum);

        check(
            'its words are filled in',
            first !== null && !(await runner.innerText()).includes('{{'),
            await sum.innerText(),
        );

        await test('exercise-typed', sum).fill(String(first[0] + first[1]));
        await test('exercise-check', sum).click();
        await soon(
            'marked by the numbers it showed, its why worked out',
            async () => {
                const text = await sum.innerText();

                return (
                    /Right\./.test(text) &&
                    text.includes(`It comes to ${first[0] + first[1]}.`)
                );
            },
            () => sum.innerText(),
        );

        await reopen(page);
        await runner.waitFor();
        check(
            'opened again in the same try, the same numbers',
            String(await numbers(sum)) === String(first),
        );

        // Its options as written, with what they came out as
        const options = await test('exercise-option', pick).allInnerTexts();
        check(
            'a question’s options stay in the order written when it says so',
            options.length === 3 &&
                /^\d+$/.test(options[0].trim()) &&
                options[2].includes('None of these'),
            options.join(' | '),
        );
        await test('exercise-option', pick).first().click();
        await soon(
            'an option worked out is marked right, and the try handed in',
            async () =>
                /2 of 2 points/.test(
                    await test('exercise-score', runner).innerText(),
                ),
            () => test('exercise-score', runner).innerText(),
        );

        await test('exercise-again', runner).click();
        await soon(
            'another try has new numbers',
            async () => {
                const next = await numbers(sum);

                return next !== null && String(next) !== String(first);
            },
            () => sum.innerText(),
        );

        // ------------------------------------------------ A stranger
        const token = tinker(
            `$e = App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first(); $e->forceFill(['share_token' => Illuminate\\Support\\Str::random(40)])->saveQuietly(); echo $e->share_token;`,
        );
        const stranger = await page.context().browser().newContext();
        const guest = await stranger.newPage();

        try {
            await guest.goto(`${base}/shared/exercises/${token}`);
            await test('shared-exercise-name', guest).fill(`Guest ${RUN}`);
            await test('shared-exercise-start', guest).click();
            const theirs = guest.locator('[data-question="1"]');
            await theirs.waitFor();
            const html = await guest.content();
            check(
                'a stranger’s page holds no formula and no way to make one',
                !/a \+ b|a \* 2|"vars"|\{\{/.test(html),
            );

            const given = await numbers(theirs);
            await test('exercise-typed', theirs).fill(
                String(given[0] + given[1]),
            );
            await test('exercise-check', theirs).click();
            await soon(
                'and they are marked by their own numbers',
                async () => /Right\./.test(await theirs.innerText()),
                () => theirs.innerText(),
            );
        } finally {
            await stranger.close();
        }

        // ------------------------------------------------ Writing one
        await test('tab-edit', page).click();
        await test('exercise-editor', page).waitFor();
        await test('exercise-add-question', page).click();
        await test('exercise-add-number', page).click();
        await test('question-prompt', page).fill(
            '{{who}} walks {{km}} km. How many metres?',
        );
        check(
            'a new question has no values until asked for',
            (await test('question-value', page).count()) === 0,
        );

        await test('question-values-add', page).click();
        const row = test('question-value', page);
        await test('question-value-name', row.first()).fill('km');
        await test('question-value-add', page).click();
        await test('question-value-name', row.nth(1)).fill('who');
        await test('question-value-kind', row.nth(1)).click();
        await page.getByRole('option', { name: 'One of' }).click();
        await test('question-value-pick', row.nth(1)).fill('Mali, Niran');

        // Wrong first: it says what is wrong
        await test('question-number-formula', page).fill('km * nope');
        await test('question-preview', page).click();
        await soon(
            'a formula naming what it lacks is explained',
            async () =>
                (await test('question-preview-problem', page).count()) === 1 &&
                /nope/.test(
                    await test('question-preview-problem', page).innerText(),
                ),
        );
        await soon(
            'and it is kept as a draft, saying so',
            async () =>
                (await test('exercise-draft', page).count()) === 1 &&
                /nope/.test(await test('exercise-draft', page).innerText()),
        );

        await test('question-number-formula', page).fill('km * 1000');
        await test('question-preview', page).click();
        await test('question-preview-shown', page).waitFor();
        const shown = test('question-preview-shown', page);
        const read = async () => {
            const text = await shown.innerText();
            const km = /walks (\d+) km/.exec(text)?.[1];
            const answer = /Answer:\s*(\d+)/.exec(text)?.[1];

            return { text, km: Number(km), answer: Number(answer) };
        };
        const looked = await read();
        check(
            'it shows how it comes out, its answer worked out',
            looked.answer === looked.km * 1000 && looked.km > 0,
            looked.text,
        );
        const before = looked.text;
        await soon('and new values when asked', async () => {
            await test('question-preview', page).click();

            return (await read()).text !== before;
        });

        await soon(
            'kept whole, with its formula and values',
            async () =>
                (await test('exercise-draft', page).count()) === 0 &&
                (await test('exercise-save-status', page).innerText()) ===
                    'Saved',
        );
        const kept = JSON.parse(
            tinker(
                `echo json_encode(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->questions[2]);`,
            ),
        );
        check(
            'as the server keeps it',
            kept.answer === 'km * 1000' &&
                kept.vars.who.pick.join() === 'Mali,Niran' &&
                !kept.draft,
            JSON.stringify(kept),
        );

        await reopen(page);
        await test('tab-edit', page).click();
        await test('exercise-editor', page).waitFor();
        await test('exercise-editor-question', page)
            .nth(2)
            .locator('button')
            .first()
            .click();
        check(
            'opened again, its values are there to change',
            (await test('question-value', page).count()) === 2,
        );

        // ------------------------------------------------ True or false by formula
        await test('exercise-add-question', page).click();
        await test('exercise-add-truefalse', page).click();
        await test('question-prompt', page).fill('Is {{n}} above 5?');
        await test('question-values-add', page).click();
        await test('question-value-name', page).last().fill('n');
        await test('question-truth-formula', page).fill('n > 5');
        await test('question-where', page).fill('n != 5');
        await test('question-preview', page).click();
        await soon(
            'a true or false worked out by a formula comes out right',
            async () => {
                const text = await test('question-preview-shown', page)
                    .innerText()
                    .catch(() => '');
                const n = /Is (\d+) above/.exec(text)?.[1];
                const said = /Answer:\s*(True|False)/.exec(text)?.[1];

                return n && said === (Number(n) > 5 ? 'True' : 'False');
            },
            () => test('question-preview-shown', page).innerText(),
        );
        await soon('and it is kept with its formula', async () => {
            const all = JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->questions);`,
                ),
            );
            const one = all[all.length - 1];

            return one.answer === 'n > 5' && !one.draft;
        });

        // ------------------------------------------------ Drawn as it is typed
        const typed = makeExercise(ctx, `Typed ${RUN}`, [
            {
                id: 'q-typed',
                kind: 'choice',
                vars: { a: { from: 2, to: 9 } },
                prompt: 'Work out $2^{ {{a}} }$ and {{= a * 2 * 3}}',
                options: [
                    { text: '$x^{ {{a}} }$', right: true },
                    { text: 'Just words' },
                ],
                why: 'Because **{{a}}**.',
            },
        ]);
        await open(page, `${base}/exercises/${typed}`);
        await test('tab-edit', page).click();
        await test('exercise-editor', page).waitFor();
        const math = (within) =>
            within
                .locator('.katex-html')
                .first()
                .innerText()
                .then((text) => text.replace(/\s/g, ''))
                .catch(() => '');
        const line = test('exercise-question-line', page).first();
        await soon(
            'a folded question’s line is drawn, its value by name',
            async () => (await math(line)) === '2a',
            () => line.innerText(),
        );
        await test('exercise-editor-question', page)
            .first()
            .locator('button')
            .first()
            .click();
        const drawnPrompt = test('question-drawn-prompt', page);
        await soon(
            'under the question, maths drawn and a value by its name',
            async () =>
                (await math(drawnPrompt)) === '2a' &&
                /a \* 2 \* 3/.test(await drawnPrompt.innerText()) &&
                !/\{\{/.test(await drawnPrompt.innerText()),
            () => drawnPrompt.innerText(),
        );
        const standing = (within) =>
            within.locator('.chat-doc-value').allInnerTexts();
        await soon(
            'a value stands out, among words and in maths, and the rest does not',
            async () => {
                const inPrompt = await standing(drawnPrompt);

                return (
                    inPrompt.length === 2 &&
                    inPrompt[0].replace(/\s/g, '').endsWith('a') &&
                    inPrompt[1] === 'a * 2 * 3' &&
                    (await standing(line)).length === 2
                );
            },
            () => standing(drawnPrompt),
        );
        await soon(
            'under an option that needs it, and not one of plain words',
            async () =>
                (await test('question-drawn-option', page).count()) === 1 &&
                (await math(test('question-drawn-option', page))) === 'xa',
        );
        await soon(
            'under why, Markdown drawn',
            async () =>
                (await test('question-drawn-why', page)
                    .locator('strong')
                    .innerText()
                    .catch(() => '')) === 'a',
        );

        const box = test('question-prompt', page);
        await box.fill('');
        await box.pressSequentially('$V = {{a}}$', { delay: 20 });
        await soon(
            'it follows what is typed',
            async () => (await math(drawnPrompt)) === 'V=a',
            () => drawnPrompt.innerText(),
        );
        check(
            'and the box keeps its words and the caret',
            (await box.inputValue()) === '$V = {{a}}$' &&
                (await box.evaluate((el) => el === document.activeElement)),
        );

        await box.fill('It costs $6 million and $7 million');
        await soon(
            'money stays words, so there is nothing to show under them',
            async () => (await drawnPrompt.count()) === 0,
        );
        await box.fill('Costs $6 and **more**');
        await soon(
            'and drawn among other things it is still money',
            async () =>
                /Costs \$6 and more/.test(
                    await drawnPrompt.innerText().catch(() => ''),
                ) && (await drawnPrompt.locator('.katex').count()) === 0,
            () => drawnPrompt.innerText(),
        );
        await box.fill('**A slip:** {{nope}}');
        await soon(
            'a name it does not have keeps its braces',
            async () =>
                /\{\{nope\}\}/.test(
                    await drawnPrompt.innerText().catch(() => ''),
                ),
            () => drawnPrompt.innerText(),
        );

        // The other boxes of words, one question of each kind
        const others = makeExercise(ctx, `Others ${RUN}`, [
            {
                id: 'q-model',
                kind: 'written',
                vars: { a: { from: 2, to: 9 } },
                prompt: 'Say what {{a}} is',
                hint: 'Think of $y^{ {{a}} }$',
                answer: 'It is $z^{ {{a}} }$',
            },
            {
                id: 'q-steps',
                kind: 'order',
                prompt: 'Put them in order',
                items: [{ text: '$p^2$' }, { text: 'Second' }],
            },
            {
                id: 'q-pairs',
                kind: 'match',
                prompt: 'Match them',
                pairs: [
                    { left: '$q^2$', right: 'Words' },
                    { left: 'More', right: '$r^2$' },
                ],
            },
        ]);
        await open(page, `${base}/exercises/${others}`);
        await test('tab-edit', page).click();
        await test('exercise-editor', page).waitFor();
        const opened = (at) =>
            test('exercise-editor-question', page)
                .nth(at)
                .locator('button')
                .first()
                .click();

        await test('exercise-intro', page).fill('Before: $s^2$');
        await soon(
            'under the intro',
            async () =>
                (await math(test('exercise-drawn-intro', page))) === 's2',
        );
        await opened(0);
        await soon(
            'under the hint, a value by name',
            async () =>
                (await math(test('question-drawn-hint', page))) === 'ya',
        );
        await soon(
            'under a model answer',
            async () =>
                (await math(test('question-drawn-model', page))) === 'za',
        );
        await opened(1);
        await soon(
            'under a step that needs it, and not the plain one',
            async () =>
                (await test('question-drawn-item', page).count()) === 1 &&
                (await math(test('question-drawn-item', page))) === 'p2',
        );
        await opened(2);
        await soon('under each side of a pair that needs it', async () => {
            const rows = test('question-drawn-pair', page);

            return (
                (await rows.count()) === 2 &&
                (await math(rows.first())) === 'q2' &&
                (await math(rows.nth(1))) === 'r2' &&
                (await rows.nth(1).locator('.katex').count()) === 1
            );
        });

        // ------------------------------------------------ Changed while open
        const moving = makeExercise(ctx, `Moving ${RUN}`, [
            {
                id: 'q-old',
                kind: 'number',
                prompt: 'Old words: 3 + 4 × 2',
                answer: 11,
            },
        ]);
        const change = () =>
            tinker(
                `$e = App\\Models\\Exercise\\Exercise::where('ref_id', '${moving}')->first();
                 $e->questions = App\\Support\\Exercise\\Questions::clean([['id' => 'q-old', 'kind' => 'number', 'vars' => ['a' => ['from' => 1, 'to' => 9]], 'prompt' => 'New words: {{a}} + 8', 'answer' => 'a + 8']]);
                 $e->save(); echo 'ok';`.replace(/\n\s*/g, ' '),
            );
        const movingToken = tinker(
            `$e = App\\Models\\Exercise\\Exercise::where('ref_id', '${moving}')->first(); $e->forceFill(['share_token' => Illuminate\\Support\\Str::random(40)])->saveQuietly(); echo $e->share_token;`,
        );

        // Its owner on the page doing it, a stranger on its link
        await open(page, `${base}/exercises/${moving}`);
        const owned = page.locator('[data-question="1"]');
        await owned.waitFor();
        const late = await page.context().browser().newContext();
        const theirPage = await late.newPage();

        try {
            await theirPage.goto(`${base}/shared/exercises/${movingToken}`);
            await test('shared-exercise-name', theirPage).fill(`Late ${RUN}`);
            await test('shared-exercise-start', theirPage).click();
            const asked = theirPage.locator('[data-question="1"]');
            await asked.waitFor();
            await test('exercise-typed', asked).fill('11');

            change();

            await soon(
                'its owner, doing it, sees the change without reloading',
                async () => /New words/.test(await owned.innerText()),
                () => owned.innerText(),
            );

            // Nothing tells a shared page: its answer does
            check(
                'a stranger’s page still shows the old words',
                /Old words/.test(await asked.innerText()),
            );
            await test('exercise-check', asked).click();
            await soon(
                'their answer to the old words is not marked; the new ones show',
                async () => {
                    const text = await asked.innerText();

                    return (
                        /New words/.test(text) &&
                        !/Right\.|Not quite\./.test(text)
                    );
                },
                () => asked.innerText(),
            );

            const now = Number(
                /New words: (\d)/.exec(await asked.innerText())[1],
            );
            await test('exercise-typed', asked).fill(String(now + 8));
            await test('exercise-check', asked).click();
            await soon(
                'and answering what is there now is marked',
                async () => /Right\./.test(await asked.innerText()),
                () => asked.innerText(),
            );
        } finally {
            await late.close();
        }

        // Refused on purpose: the formula written wrong, the answer to old words
        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) =>
                    !/status of 422 .*\/preview|status of 409 .*\/answers\//.test(
                        problem,
                    ),
            ),
        );
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = makeExercise(ctx, `Phone ${RUN}`, [SUM, PICK]);
        const fits = () =>
            page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth,
            );

        await open(page, `${base}/exercises/${ref}`);
        await test('exercise-runner', page).waitFor();
        check('doing it fits a phone', await fits());

        await test('tab-edit', page).click();
        await test('exercise-editor', page).waitFor();
        await test('exercise-editor-question', page)
            .first()
            .locator('button')
            .first()
            .click();
        await test('question-value', page).first().waitFor();
        await test('question-preview', page).click();
        await test('question-preview-shown', page).waitFor();
        await page.screenshot({
            path: `${SHOTS}/exercise-values-phone.png`,
            fullPage: true,
        });
        check(
            'its values, each row and how it comes out fit too',
            await fits(),
        );

        // Long maths under the box scrolls inside its own place
        await test('question-prompt', page).fill(
            '$a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + {{a}}$ and\n\n$$\n\\frac{ {{a}} }{ {{b}} } + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a + a\n$$',
        );
        await test('question-why', page).fill(
            'Add them: **{{a}}** and $b = {{b}}$, which is {{= a + b}}.',
        );
        await soon(
            'long maths is drawn under its box',
            async () =>
                (await test('question-drawn-prompt', page)
                    .locator('.katex')
                    .count()) === 2 &&
                (await test('question-drawn-why', page)
                    .locator('.katex')
                    .count()) === 1,
        );
        await page.screenshot({
            path: `${SHOTS}/exercise-drawn-phone.png`,
            fullPage: true,
        });
        check('what is drawn under the boxes fits', await fits());

        // A range's three numbers still show what is in them
        const field = test('question-value', page)
            .first()
            .locator('input')
            .nth(1);
        const box = await field.boundingBox();
        check(
            'a range’s numbers have room',
            box !== null && box.width >= 24,
            JSON.stringify(box),
        );
    },
    { width: 390, height: 844, canvas: false },
);

process.exit(failedDesk || failedPhone ? 1 : 0);
