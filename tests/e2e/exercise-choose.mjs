// When answers show, picked by the one doing it (an exercise that lets them):
// before the first answer, "At the end" -- nothing said until it is handed
// in, then every answer and why at once -- and on the next try "After each
// question", each one checked and its why shown straight away; the pick
// gone once a try has begun. An exam's (at the end, no pick) offers none.
// Then the pick on a phone.
import { makeExercise, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const QUESTIONS = [
    {
        id: 'q-volts',
        kind: 'number',
        prompt: '2 A through 5 Ω: how many volts?',
        answer: 10,
        unit: 'V',
        why: 'V = IR = 2 × 5 = 10.',
    },
    {
        id: 'q-amps',
        kind: 'number',
        prompt: '12 V across 4 Ω: how many amps?',
        answer: 3,
        unit: 'A',
        why: 'I = V/R = 12 / 4 = 3.',
    },
];

const failed = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Answers when ${RUN}`, QUESTIONS, {
            settings: { reveal: 'each', choose: true },
        });
        const exam = makeExercise(ctx, `Exam ${RUN}`, QUESTIONS, {
            settings: { reveal: 'end' },
        });
        // Untouched, for the phone
        const fresh = makeExercise(
            ctx,
            `Answers when, phone ${RUN}`,
            QUESTIONS,
            {
                settings: { reveal: 'each', choose: true },
            },
        );
        const chose = () =>
            tinker(
                `echo App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->attempts()->latest('id')->first()?->choices['reveal'] ?? '-';`,
            );

        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner');
        await runner.waitFor();
        const question = (n) => runner.locator(`[data-question="${n}"]`);
        const choose = test('exercise-choose', runner);

        await soon(
            'before a try, it offers when answers show: after each question unless they pick',
            async () =>
                (await choose.innerText()).trim() === 'After each question',
            () => choose.innerText(),
        );

        // ------------------------------------------------ At the end
        await choose.click();
        await page.getByRole('option', { name: 'At the end' }).click();
        await page.getByRole('listbox').waitFor({ state: 'detached' });
        check(
            'picked "At the end": no Check under a question',
            (await test('exercise-check', question(1)).count()) === 0,
        );
        await test('exercise-typed', question(1)).fill('10');
        await test('exercise-typed', question(2)).fill('4');
        await soon(
            'answered, the pick is gone and nothing is said yet',
            async () =>
                (await choose.count()) === 0 &&
                (await test('exercise-why', runner).count()) === 0,
        );
        await test('exercise-hand-in', runner).click();
        await soon(
            'handed in: every why at once, and the score',
            async () =>
                (await test('exercise-why', runner).count()) === 2 &&
                /1 of 2 points/.test(
                    await test('exercise-score', runner).innerText(),
                ),
            () => test('exercise-score', runner).innerText(),
        );
        check('the try kept what was picked', chose() === 'end', chose());

        // ------------------------------------------------ After each
        await test('exercise-again', runner).click();
        await soon(
            'the next try offers the pick again, as last picked',
            async () => (await choose.innerText()).trim() === 'At the end',
            () => choose.innerText().catch(() => 'none'),
        );
        await choose.click();
        await page.getByRole('option', { name: 'After each question' }).click();
        await page.getByRole('listbox').waitFor({ state: 'detached' });
        await test('exercise-typed', question(1)).fill('10');
        await test('exercise-check', question(1)).click();
        await soon(
            'after each question: checked at once, its why shown',
            async () =>
                (await test('exercise-why', question(1)).count()) === 1 &&
                (await test('exercise-why', question(2)).count()) === 0,
        );
        check('the try kept what was picked', chose() === 'each', chose());

        // ------------------------------------------------ An exam
        await open(page, `${base}/exercises/${exam}`);
        await runner.waitFor();
        await question(1).waitFor();
        check(
            'an exam (at the end, no pick) offers none, and no Check',
            (await choose.count()) === 0 &&
                (await test('exercise-check', question(1)).count()) === 0,
        );

        // ------------------------------------------------ On a phone
        await page.setViewportSize({ width: 390, height: 800 });
        await open(page, `${base}/exercises/${fresh}`);
        await runner.waitFor();
        await soon('the pick shows on a phone', () => choose.isVisible());
        check(
            'and the page doesn’t scroll sideways',
            await page.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth,
            ),
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
