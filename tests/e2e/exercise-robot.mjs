// Robot challenges as questions (#165): an author picks one in the editor
// and it is kept so. Done, a program is handed in and run on the server --
// the app's own browser playing it in the physics, never this page -- each
// try listed with what came of it, one at a time; the best counts when the
// exercise is handed in. The empty program first, then the one that stops
// the car short of the wall (tests/fixtures/robot-answers.json), put in as
// a try behind the scenes rather than built block by block.
import { readFileSync } from 'node:fs';
import {
    SHOTS,
    makeExercise,
    open,
    reopen,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const ANSWER = JSON.parse(
    readFileSync(new URL('../fixtures/robot-answers.json', import.meta.url)),
).stop;
const STOP = {
    id: 'q-stop',
    kind: 'robot',
    prompt: 'Park the car short of the wall.',
    points: 2,
    challenge: { from: 'stop', title: 'Park by the wall', seconds: 20 },
};

const failed = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const questionsOf = (ref) =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->value('questions'));`,
                ),
            );

        // ------------------------------------------------ Writing one
        const written = makeExercise(ctx, `Robot written ${RUN}`, []);
        await open(page, `${base}/exercises/${written}?tab=edit`);
        await test('exercise-editor').waitFor();
        await test('exercise-add-question').click();
        await test('exercise-add-robot').click();
        await test('question-robot').waitFor();
        await test('question-prompt').fill('Park it.');
        await test('question-robot-within').fill('3');
        await test('question-robot-within').press('Tab');
        await until(
            () => {
                const [question] = questionsOf(written);

                return (
                    question?.kind === 'robot' &&
                    question.challenge?.from === 'stop' &&
                    question.challenge?.within === 3
                );
            },
            { timeout: 10000 },
        );
        check('an author picks a challenge, and it is kept so', true);

        // ------------------------------------------------ Doing one
        const ref = makeExercise(ctx, `Robot ${RUN}`, [STOP]);
        await open(page, `${base}/exercises/${ref}`);
        await test('robot-question').waitFor();
        await soon('it says what to do', async () =>
            ((await test('robot-challenge').textContent()) ?? '').includes(
                'stop no more than 5 cm',
            ),
        );

        // Handed in with nothing under its start: run on the server, not passed
        await test('robot-hand-in').click();
        await soon(
            'a program handed in is run on the server, said to be running',
            async () =>
                (await test('robot-try')
                    .first()
                    .getAttribute('data-checking')) === 'true',
        );
        await soon(
            'and what came of it comes back: nothing to run, not passed',
            async () =>
                (await test('robot-try')
                    .first()
                    .getAttribute('data-passed')) === 'false' &&
                (
                    (await test('robot-try').first().textContent()) ?? ''
                ).includes('Put blocks under'),
            async () => (await test('robot-try').first().textContent()) ?? '',
            { timeout: 90000 },
        );

        // The program that does it, put in as a try behind the scenes
        tinker(
            `$e = App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first();
             $a = App\\Models\\Exercise\\ExerciseAttempt::where('exercise_id', $e->id)->latest('id')->first();
             $answers = $a->answers;
             $answers['q-stop']['tries'][] = ['blocks' => json_decode(base64_decode('${Buffer.from(JSON.stringify(ANSWER)).toString('base64')}'), true), 'at' => now()->toIso8601String(), 'checking' => false, 'outcome' => ['passed' => false, 'score' => 0, 'story' => 'Put in by the test.', 'at' => 0, 'failed' => true]];
             $a->answers = $answers;
             $a->save();
             echo 'ok';`,
        );
        await reopen(page);
        await soon(
            'opened again, its tries are as they were',
            async () => (await test('robot-try').count()) === 2,
        );
        await test('robot-hand-in').click();
        await soon(
            'handed in again, the program that stops short of the wall passes',
            async () =>
                (await test('robot-try').nth(2).getAttribute('data-passed')) ===
                    'true' &&
                /Stopped \d+\.\d cm from the wall at \d+\.\d s\./.test(
                    (await test('robot-try').nth(2).textContent()) ?? '',
                ),
            async () => (await test('robot-tries').textContent()) ?? '',
            { timeout: 90000 },
        );
        check(
            'and its best is said',
            (await test('robot-best').getAttribute('data-passed')) === 'true',
        );
        await page.screenshot({ path: `${SHOTS}/exercise-robot.png` });

        // ------------------------------------------------ Handed in
        await test('exercise-hand-in').click();
        await soon(
            'the exercise handed in, its best try counts: all its points',
            async () =>
                /\b2 of 2 points\b/.test(
                    (await test('exercise-score').innerText()) ?? '',
                ),
            async () => (await test('exercise-score').innerText()) ?? '',
            { timeout: 20000 },
        );

        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) => !/WebSocket is closed/.test(problem),
            ),
        );
    },
    { width: 1400, height: 900, canvas: false },
);

process.exitCode = failed ? 1 : 0;
