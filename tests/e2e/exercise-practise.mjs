// The ones missed, practised again: three questions, one right in a try.
// Handed in, "Practise the 2 I missed" starts a short try of just those two;
// both right, it scores 2 of 2 and is listed as practice, while their best,
// and the exercise's results, still come from the try. Another try at it:
// the best and the average over both, practice left out, on its page and in
// its results.
import { makeExercise, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const QUESTIONS = [
    'A volt measures voltage',
    'An ohm measures resistance',
    'An amp measures current',
].map((prompt, at) => ({
    id: `q-${at + 1}`,
    kind: 'truefalse',
    prompt,
    answer: true,
}));

const failed = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Practise ${RUN}`, QUESTIONS, {
            settings: { reveal: 'end', pass: 50 },
        });
        const inDb = `App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()`;

        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner');
        await runner.waitFor();
        const question = (n) => runner.locator(`[data-question="${n}"]`);
        const pick = (n, truth) =>
            test(`exercise-${truth}`, question(n)).click();
        const score = () => test('exercise-score', runner).innerText();

        await pick(1, 'true');
        await pick(2, 'false');
        await pick(3, 'false');
        await test('exercise-hand-in', runner).click();
        const practise = test('exercise-practise-missed', runner);
        await soon(
            'handed in with one right: practise the 2 missed',
            async () =>
                (await practise.isVisible()) &&
                (await practise.innerText()).trim() ===
                    'Practise the 2 I missed',
            () => practise.innerText().catch(() => 'none'),
        );

        await practise.click();
        await soon(
            'a short try of just those two',
            async () => {
                const asked = await test(
                    'exercise-question',
                    runner,
                ).allInnerTexts();

                return (
                    asked.length === 2 &&
                    asked.some((one) => one.includes('An ohm')) &&
                    asked.some((one) => one.includes('An amp'))
                );
            },
            () => test('exercise-question', runner).allInnerTexts(),
        );
        await pick(1, 'true');
        await pick(2, 'true');
        await test('exercise-hand-in', runner).click();
        await soon(
            'both right: 2 of 2',
            async () => /2 of 2 points/.test(await score()),
            score,
        );

        await test('exercise-tries', runner).click();
        await soon(
            'listed as practice',
            async () =>
                (await test('exercise-try-practice', runner).count()) === 1,
        );
        const said = tinker(
            `$e = ${inDb}; echo json_encode(['results' => App\\Support\\Exercise\\Results::of($e)['attempts'], 'best' => App\\Support\\Exercise\\Results::of($e)['people'][0]['best']['percent']]);`,
        );
        check(
            'their best and the results still come from the try: 33%, one try',
            said === JSON.stringify({ results: 1, best: 33 }),
            said,
        );

        // ------------------------------------------------ An average too
        await test('exercise-again', runner).click();
        await soon(
            'another try at it',
            async () => (await test('exercise-question', runner).count()) === 3,
        );
        await pick(1, 'true');
        await pick(2, 'true');
        await pick(3, 'false');
        await test('exercise-hand-in', runner).click();
        await soon(
            'two of three: 2 of 3',
            async () => /2 of 3 points/.test(await score()),
            score,
        );
        await open(page, `${base}/exercises/${ref}`);
        const best = test('exercise-best');
        await soon(
            'their best, and their average over both tries (not the practice)',
            async () =>
                /Your best: 66% · passed\s*· average 50%/.test(
                    await best.innerText(),
                ),
            () => best.innerText(),
        );
        await open(page, `${base}/exercises/${ref}?tab=results`);
        const person = test('exercise-result-person').first();
        await soon(
            'its results say each person’s best and average',
            async () => /best 66%\s*· avg 50%/.test(await person.innerText()),
            () => person.innerText(),
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
