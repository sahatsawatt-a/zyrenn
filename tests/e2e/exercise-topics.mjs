// A score by topic: four questions on two topics, answers shown at the end.
// Handed in with both of one topic right and one of the other, the result
// lists each topic weakest first, the one under the pass mark marked, and so
// does the exercise's Results page, over everyone's best tries. In the
// editor a question's topic sits under "More", and changing it is kept. Then
// the result on a phone.
import { makeExercise, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const QUESTIONS = [
    { topic: 'Powers', prompt: '2 × 2 × 2 = 2³' },
    { topic: 'Powers', prompt: '10⁰ = 1' },
    { topic: 'Angles', prompt: 'A right angle is 90°' },
    { topic: 'Angles', prompt: 'A full turn is 360°' },
].map((one, at) => ({
    id: `q-${at + 1}`,
    kind: 'truefalse',
    answer: true,
    ...one,
}));

const doIt = async ({ page, soon }, ref) => {
    const base = new URL(page.url()).origin;
    await open(page, `${base}/exercises/${ref}`);
    const runner = page.locator('[data-test="exercise-runner"]');
    await runner.waitFor();
    const question = (n) => runner.locator(`[data-question="${n}"]`);
    const pick = (n, truth) =>
        question(n).locator(`[data-test="exercise-${truth}"]`).click();
    await pick(1, 'true');
    await pick(2, 'true');
    await pick(3, 'true');
    await pick(4, 'false');
    await runner.locator('[data-test="exercise-hand-in"]').click();
    const topics = runner.locator('[data-test="exercise-topic"]');
    await soon(
        'handed in, a score for each topic',
        async () => (await topics.count()) === 2,
    );

    return topics;
};

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Topics ${RUN}`, QUESTIONS, {
            settings: { reveal: 'end', pass: 70 },
        });

        const topics = await doIt(ctx, ref);
        const said = (await topics.allInnerTexts()).map((one) =>
            one.replace(/\s+/g, ' ').trim(),
        );
        check(
            'weakest first: Angles 1 of 2, then Powers 2 of 2',
            said[0] === 'Angles 1 of 2 · 50%' &&
                said[1] === 'Powers 2 of 2 · 100%',
            JSON.stringify(said),
        );
        check(
            'the one under the pass mark is marked',
            /text-destructive/.test(
                await topics
                    .nth(0)
                    .locator('span')
                    .nth(1)
                    .getAttribute('class'),
            ) &&
                !/text-destructive/.test(
                    await topics
                        .nth(1)
                        .locator('span')
                        .nth(1)
                        .getAttribute('class'),
                ),
        );

        // ------------------------------------------------ Its results
        await open(page, `${base}/exercises/${ref}?tab=results`);
        const rows = test('exercise-result-topic');
        await soon(
            'its results say how each topic went, weakest first',
            async () => {
                const rowsSaid = (await rows.allInnerTexts()).map((one) =>
                    one.replace(/\s+/g, ' ').trim(),
                );

                return (
                    rowsSaid[0] === 'Angles 1 of 2 · 50%' &&
                    rowsSaid[1] === 'Powers 2 of 2 · 100%'
                );
            },
            async () => JSON.stringify(await rows.allInnerTexts()),
        );

        // ...and its spreadsheet, a percent of each topic for each person
        const sheet = await page.evaluate(
            async (url) => (await fetch(url)).text(),
            await test('exercise-results-csv').getAttribute('href'),
        );
        const [head, first] = sheet
            .split('\r\n')
            .map((line) => line.split(','));
        check(
            'the spreadsheet has each topic’s percent: Powers 100, Angles 50',
            first[head.indexOf('Powers (%)')] === '100' &&
                first[head.indexOf('Angles (%)')] === '50',
            sheet.split('\r\n').slice(0, 2).join(' / '),
        );

        // ------------------------------------------------ Its editor
        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-editor-question')
            .first()
            .locator('button[aria-expanded]')
            .first()
            .click();
        const topic = test('question-topic');
        await topic.waitFor();
        check(
            'a question with a topic opens with it showing',
            (await topic.inputValue()) === 'Powers',
            await topic.inputValue(),
        );
        await topic.fill('Indices');
        const kept = () =>
            tinker(
                `echo App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->questions[0]['topic'] ?? '';`,
            );
        await soon('changed, it is kept', () => kept() === 'Indices', kept, {
            timeout: 15000,
        });
    },
    { canvas: false },
);

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check } = ctx;
        const ref = makeExercise(ctx, `Topics phone ${RUN}`, QUESTIONS, {
            settings: { reveal: 'end' },
        });
        await doIt(ctx, ref);
        check(
            'the scores by topic fit a phone',
            await page.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth,
            ),
        );
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
