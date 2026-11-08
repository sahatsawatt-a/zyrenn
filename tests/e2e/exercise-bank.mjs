// A question bank: an exercise of six questions asking two in each try. Its
// page shows the two this try drew and counts out of two; handed in, the
// score is out of two and the try keeps which it drew; tried again, two once
// more, drawn afresh. In its editor, the setting is on with its number, and
// changing it is kept. Then on a phone.
import { makeExercise, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const QUESTIONS = [1, 2, 3, 4, 5, 6].map((volts) => ({
    id: `q-${volts}`,
    kind: 'number',
    prompt: `${volts} V across 1 Ω: how many amps?`,
    answer: volts,
    unit: 'A',
    why: 'I = V / R.',
}));

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Bank ${RUN}`, QUESTIONS, {
            settings: { draw: 2, reveal: 'end' },
        });
        const inDb = `App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()`;
        const lastPicked = () =>
            tinker(
                `echo implode(',', ${inDb}->attempts()->latest('id')->first()?->choices['picked'] ?? []);`,
            );

        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner');
        await runner.waitFor();
        const questions = test('exercise-question', runner);
        const score = () => test('exercise-score', runner).innerText();
        await soon(
            'two of the six are asked, counted out of two',
            async () =>
                (await questions.count()) === 2 &&
                /0 of 2 answered/.test(await score()),
            score,
        );

        // Each answered by what its prompt asks: one right, one wrong
        const voltsOf = async (n) =>
            Number(
                (await questions.nth(n).innerText()).match(/(\d) V across/)[1],
            );
        const first = await voltsOf(0);
        const second = await voltsOf(1);
        await test('exercise-typed', questions.nth(0)).fill(String(first));
        await test('exercise-typed', questions.nth(1)).fill(String(second + 1));
        await test('exercise-hand-in', runner).click();
        await soon(
            'handed in: one of two points',
            async () => /1 of 2 points/.test(await score()),
            score,
        );
        const kept = await until(() => lastPicked() || null);
        check(
            'the try kept the two it drew',
            kept.split(',').sort().join(',') ===
                [`q-${first}`, `q-${second}`].sort().join(','),
            kept,
        );

        await test('exercise-again', runner).click();
        await soon(
            'tried again: two once more',
            async () =>
                (await questions.count()) === 2 &&
                /0 of 2 answered/.test(await score()),
            score,
        );

        // ------------------------------------------------ Its editor
        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-settings').click();
        const draw = test('exercise-draw');
        await draw.waitFor();
        check(
            'the editor shows it on, asking two',
            (await test('exercise-draw-on').getAttribute('aria-checked')) ===
                'true' && (await draw.inputValue()) === '2',
            await draw.inputValue(),
        );
        await draw.fill('3');
        await draw.press('Tab');
        await soon(
            'changed to three, it is kept',
            () => tinker(`echo ${inDb}->rules()['draw'];`) === '3',
            () => tinker(`echo ${inDb}->rules()['draw'];`),
        );
        await test('exercise-draw-on').click();
        await soon(
            'switched off, every question is asked',
            () => tinker(`echo ${inDb}->rules()['draw'] ?? 'all';`) === 'all',
        );
    },
    { canvas: false },
);

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = makeExercise(ctx, `Bank phone ${RUN}`, QUESTIONS, {
            settings: { draw: 2 },
        });
        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await page.locator('[data-test="exercise-settings"]').click();
        const draw = page.locator('[data-test="exercise-draw"]');
        await soon('the setting shows on a phone', () => draw.isVisible());
        check(
            'and the page doesn’t scroll sideways',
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
