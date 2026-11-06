// Part marks (#138): one made behind the scenes, its questions giving part
// of their points -- several choices less a penalty for a wrong one, a
// number's band, a match's pairs -- done on its own page, each partly right
// answer said so with what it earned, and the score added up; its results and
// spreadsheet in points out of points; then its editor, a band added and part
// marks switched off again. Then on a phone.
import {
    SHOTS,
    makeExercise,
    open,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Part marks ${RUN}`;

/** Worth 7: 2, 2, 2 and 1. */
const QUESTIONS = [
    {
        id: 'q-many',
        kind: 'choices',
        prompt: 'Which of these are inputs?',
        points: 2,
        options: [
            { id: 'o-button', text: 'A button', right: true },
            { id: 'o-sensor', text: 'A sensor', right: true },
            { id: 'o-motor', text: 'A motor' },
        ],
        partial: { penalty: 0.5 },
        shuffle: false,
    },
    {
        id: 'q-volts',
        kind: 'number',
        prompt: '2 A through 5 Ω: how many volts?',
        points: 2,
        answer: 10,
        tolerance: 1,
        tolerance_kind: 'percent',
        unit: 'V',
        partial: { bands: [{ within: 10, share: 50 }] },
    },
    {
        id: 'q-pairs',
        kind: 'match',
        prompt: 'Match each part to its job.',
        points: 2,
        pairs: [
            {
                id: 'p-res',
                left: 'Resistor',
                right: 'Limits current',
                rid: 'r-limit',
            },
            { id: 'p-led', left: 'LED', right: 'Gives light', rid: 'r-light' },
        ],
        partial: true,
    },
    {
        id: 'q-led',
        kind: 'truefalse',
        prompt: 'An LED wants a resistor in series.',
        answer: true,
    },
];

const kept = (ref, php) =>
    tinker(
        `$q = collect(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->value('questions'))->keyBy('id'); ${php}`,
    );

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, TITLE, QUESTIONS);

        // ------------------------------------------------ Doing it
        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner');
        await runner.waitFor();
        const question = (n) => runner.locator(`[data-question="${n}"]`);
        const score = () => test('exercise-score', runner).innerText();

        check(
            'a penalty is said before choosing',
            /each wrong\s+choice takes off 0\.5/.test(
                await question(1).innerText(),
            ),
            await question(1).innerText(),
        );

        // One right and one wrong: 1 less 0.5
        await question(1)
            .locator('[data-test="exercise-option"]', { hasText: 'A button' })
            .click();
        await question(1)
            .locator('[data-test="exercise-option"]', { hasText: 'A motor' })
            .click();
        await test('exercise-check', question(1)).click();
        await soon(
            'several choices, partly right: what it earned, less the penalty',
            async () =>
                /Partly right: 0\.5 of 2 points\./.test(
                    await question(1).innerText(),
                ) &&
                (await question(1).locator('.exercise-number-part').count()) ===
                    1,
            () => question(1).innerText(),
        );

        // 5% off: inside the 10% band, half its points
        await test('exercise-typed', question(2)).fill('10.5');
        await test('exercise-check', question(2)).click();
        await soon(
            'a number in its band: half its points, and the right answer',
            async () => {
                const text = await question(2).innerText();

                return (
                    /Partly right: 1 of 2 points\./.test(text) &&
                    /50% of the points within 10%/.test(text)
                );
            },
            () => question(2).innerText(),
        );

        // One pair right, one wrong
        const pick = async (at, words) => {
            await test('exercise-pair-pick', question(3)).nth(at).click();
            await page.getByRole('option', { name: words }).click();
            await page.getByRole('listbox').waitFor({ state: 'detached' });
        };
        await pick(0, 'Limits current');
        await pick(1, 'Limits current');
        await test('exercise-check', question(3)).click();
        await soon(
            'a match: points for the pair it had right',
            async () =>
                /Partly right: 1 of 2 points\./.test(
                    await question(3).innerText(),
                ),
            () => question(3).innerText(),
        );

        await test('exercise-true', question(4)).click();
        await soon(
            'all answered, it is handed in: 0.5 + 1 + 1 + 1 of 7',
            async () =>
                /3\.5 of 7 points/.test(await score()) &&
                /3\.5 of 7 · 50%/.test(
                    await test('exercise-best', runner).innerText(),
                ),
            async () =>
                `${await score()} | ${await test('exercise-best', runner).innerText()}`,
        );
        const stored = await until(() => {
            const now = tinker(
                `$a = App\\Models\\Exercise\\ExerciseAttempt::whereHas('exercise', fn ($q) => $q->where('ref_id', '${ref}'))->whereNotNull('finished_at')->first(); echo $a ? json_encode($a->shown()['score']).'/'.$a->total.'/'.$a->percent.'/'.$a->score : '';`,
            );

            return now || null;
        });
        check(
            'kept on the server: 3.5 of 7, 50%, whole points in its score column',
            stored === '3.5/7/50/3',
            stored,
        );
        await page.screenshot({
            path: `${SHOTS}/partial-done.png`,
            fullPage: true,
        });

        // ------------------------------------------------ Results
        await test('tab-results').click();
        await test('exercise-result-person').first().waitFor();
        check(
            'results show points earned out of points possible',
            /3\.5 of\s+7/.test(
                await test('exercise-result-points').first().innerText(),
            ),
            await test('exercise-results').innerText(),
        );
        check(
            'and how many had each question partly right',
            /0 of 1\s*· 1 partly/.test(
                await test('exercise-result-question').first().innerText(),
            ),
            await test('exercise-result-question').first().innerText(),
        );
        const sheet = await (
            await page.request.get(`${base}/exercises/${ref}/results.csv`)
        ).text();
        const [head, row] = sheet.replace(/^﻿/, '').split('\r\n');
        check(
            'the spreadsheet: points out of each question’s, adding up',
            head.endsWith('Q1 (of 2),Q2 (of 2),Q3 (of 2),Q4 (of 1)') &&
                /,3\.5,7,50,no,/.test(row) &&
                row.endsWith(',0.5,1,1,1'),
            `${head} | ${row}`,
        );
        await page.screenshot({ path: `${SHOTS}/partial-results.png` });

        // ------------------------------------------------ Its editor
        await test('tab-edit').click();
        await test('exercise-editor').waitFor();
        const lines = test('exercise-question-line');
        await lines.nth(1).click();
        const form = test('question-partial');
        await form.waitFor();
        check(
            'a number with part marks opens with its band',
            (await test('question-partial-band').count()) === 1,
        );
        await test('question-partial-add-band').click();
        await soon(
            'a band added is saved, wider and earning less',
            () =>
                kept(
                    ref,
                    // jsonb keeps keys in an order of its own
                    `echo implode(' ', array_map(fn ($b) => $b['within'].':'.$b['share'], $q['q-volts']['partial']['bands']));`,
                ) === '10:50 20:25',
            () => kept(ref, `echo json_encode($q['q-volts']['partial']);`),
        );
        await page.screenshot({ path: `${SHOTS}/partial-editor.png` });

        await lines.nth(3).click();
        await soon('true or false opens', async () =>
            /LED wants/.test(await test('question-prompt').inputValue()),
        );
        check(
            'true or false offers no part marks',
            (await test('question-partial').count()) === 0,
        );

        await lines.nth(2).click();
        await form.waitFor();
        await test('question-partial-on').click();
        await soon(
            'switched off, the match is all or nothing again',
            () =>
                kept(
                    ref,
                    `echo isset($q['q-pairs']['partial']) ? 'on' : 'off';`,
                ) === 'off',
        );

        await lines.nth(0).click();
        await test('question-partial-each').waitFor();
        await test('question-partial-each').fill('2');
        await test('question-partial-each').press('Tab');
        await soon('points per choice that don’t add up are said', async () =>
            /come to 4, and it is worth 2/.test(
                await test('question-partial-note').innerText(),
            ),
        );
        await test('question-partial').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/partial-choices-editor.png` });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `${TITLE} phone`, QUESTIONS);

        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner');
        await runner.waitFor();
        const first = runner.locator('[data-question="1"]');
        await first
            .locator('[data-test="exercise-option"]', { hasText: 'A sensor' })
            .click();
        await test('exercise-check', first).click();
        await soon('on a phone it is marked the same', async () =>
            /Partly right: 1 of 2 points\./.test(await first.innerText()),
        );
        const wide = () =>
            page.evaluate(() => document.documentElement.scrollWidth);
        check(
            'nothing runs off the side',
            (await wide()) <= 390,
            `${await wide()}`,
        );
        await page.screenshot({ path: `${SHOTS}/partial-phone.png` });

        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-editor').waitFor();
        await test('exercise-question-line').nth(1).click();
        await test('question-partial-band').waitFor();
        check(
            'its editor’s bands fit a phone',
            (await wide()) <= 390,
            `${await wide()}`,
        );
        await test('question-partial').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/partial-editor-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
