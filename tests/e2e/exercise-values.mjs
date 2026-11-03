// Questions whose numbers or names change each try: the same numbers when the
// page is opened again, marked by them, new ones for the next try; a stranger's
// page never holds a formula; written in the editor with a look at how it comes
// out, and told what is wrong; a question's options kept as written. Then on a
// phone.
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
        const { page, check } = ctx;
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
