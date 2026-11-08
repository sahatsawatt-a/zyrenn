// A bank drawn evenly from each topic: twelve questions on three topics,
// six asked in each try, two from each. Its page shows two of every topic;
// in its editor "Evenly from each topic" is on, and switching it off is kept.
import { makeExercise, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TOPICS = ['Powers', 'Angles', 'Waves'];
const QUESTIONS = TOPICS.flatMap((topic) =>
    [1, 2, 3, 4].map((at) => ({
        id: `q-${topic.toLowerCase()}-${at}`,
        kind: 'truefalse',
        prompt: `${topic} question ${at}`,
        answer: true,
        topic,
    })),
);

const failed = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Even ${RUN}`, QUESTIONS, {
            settings: { draw: 6, draw_even: true, reveal: 'end' },
        });

        await open(page, `${base}/exercises/${ref}`);
        const questions = test('exercise-question');
        await soon(
            'six are asked',
            async () => (await questions.count()) === 6,
        );
        const asked = await questions.allInnerTexts();
        const counts = TOPICS.map(
            (topic) =>
                asked.filter((text) => text.includes(`${topic} question`))
                    .length,
        );
        check(
            'two from each of the three topics',
            counts.every((count) => count === 2),
            JSON.stringify(counts),
        );

        // ------------------------------------------------ Its editor
        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-settings').click();
        const even = test('exercise-draw-even');
        await even.waitFor();
        check(
            'the editor shows it on',
            (await even.getAttribute('aria-checked')) === 'true',
        );
        await even.click();
        const kept = () =>
            tinker(
                `echo json_encode(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->rules()['draw_even']);`,
            );
        await soon('switched off, it is kept', () => kept() === 'false', kept, {
            timeout: 15000,
        });
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
