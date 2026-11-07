// An exercise question's formulas written in the shared formula box: its
// values as chips, a name mistyped put right in a click, what the answer comes
// to on one draw of the values (and on another), "Only when" kept to, values
// put into the question's words from chips with a slip there caught, and the
// words picked out made a blank. Then the box on a phone. Makes an exercise for
// E2E_EMAIL, and takes it away again.
import { SHOTS, makeExercise, open, runBoard, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

const START = {
    id: 'q-start',
    kind: 'truefalse',
    prompt: 'A diode lets current one way.',
    answer: true,
};

const test = (id, within) => within.locator(`[data-test="${id}"]`);

// "With R = 4, a = 6: 1.5" read into its numbers
const drawn = (text) => {
    const found = /With (.*?):\s*(\S+)/.exec(text);

    if (!found) {
        return null;
    }

    const values = Object.fromEntries(
        found[1].split(', ').map((pair) => {
            const [name, value] = pair.split(' = ');

            return [name, Number(value)];
        }),
    );

    return { values, value: found[2] };
};

await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = makeExercise(ctx, `Formulas ${RUN}`, [START]);
        const result = () =>
            test('question-number-result', page)
                .innerText()
                .catch(() => '');

        await open(page, `${base}/exercises/${ref}`);
        await test('tab-edit', page).click();
        await test('exercise-editor', page).waitFor();
        await test('exercise-add-question', page).click();
        await test('exercise-add-number', page).click();

        // ------------------------------------------- its values
        await test('question-values-add', page).click();
        const row = test('question-value', page);
        await test('question-value-add', page).click();
        await test('question-value-name', row.nth(1)).fill('R');
        await test('question-value-kind', row.nth(1)).click();
        await page.getByRole('option', { name: 'One of' }).click();
        await test('question-value-pick', row.nth(1)).fill('4, 8');

        // ------------------------------------------- into its words
        const prompt = test('question-prompt', page);
        await prompt.fill('A ');
        await prompt.focus();
        await prompt.press('End');
        await test('question-words-value-a', page).click();
        await prompt.press('End');
        await prompt.pressSequentially(' V battery across ');
        await test('question-words-value-R', page).click();
        await soon(
            'a value’s chip puts {{a}} in the question where the cursor is',
            async () =>
                (await prompt.inputValue()) ===
                'A {{a}} V battery across {{R}}',
            () => prompt.inputValue(),
        );

        // ------------------------------------------- the answer, with a slip
        const box = test('question-number-formula', page);
        await soon('the answer’s box offers the values as chips', async () =>
            /a[\s\S]*R/.test(
                await test('formula-chips', page)
                    .first()
                    .innerText()
                    .catch(() => ''),
            ),
        );
        await box.fill('a / Rr');
        await soon(
            'a name it hasn’t is caught, with the value it likely meant',
            async () =>
                /did you mean\s*R/.test(
                    await test('formula-slips', page)
                        .innerText()
                        .catch(() => ''),
                ),
            () =>
                test('formula-slips', page)
                    .innerText()
                    .catch(() => ''),
        );
        await page.screenshot({ path: `${SHOTS}/exercise-formula-slip.png` });
        await test('formula-fix-0', page).click();
        await soon(
            'one click puts it right, and it is worked out on drawn values',
            async () => {
                const one = drawn(await result());

                return (
                    (await box.inputValue()) === 'a / R' &&
                    one !== null &&
                    Math.abs(Number(one.value) - one.values.a / one.values.R) <
                        1e-6
                );
            },
            result,
        );

        // ------------------------------------------- other values
        // Each click waited on: a draw can come out the same by chance
        const first = await result();
        let other = first;

        for (let tries = 0; tries < 4 && other === first; tries++) {
            await test('question-number-result-again', page).click();
            other =
                (await until(
                    async () => {
                        const now = await result();

                        return now !== first && drawn(now) !== null && now;
                    },
                    { timeout: 3000 },
                )) || first;
        }

        check(
            'Other values draws again',
            other !== first,
            `${first} | ${other}`,
        );

        // ------------------------------------------- only when
        await test('question-where', page).fill('a > 8');
        await soon('“Only when” says what it comes to on a draw', async () =>
            /With .*: true/.test(
                await test('question-where-result', page)
                    .innerText()
                    .catch(() => ''),
            ),
        );
        await soon(
            'and the answer is worked out only on values it lets through',
            async () => (drawn(await result())?.values.a ?? 0) > 8,
            result,
        );

        // ------------------------------------------- a slip in its words
        await prompt.fill('A {{aa}} V battery across {{R}}');
        await soon(
            'a name inside {{ }} that isn’t a value is caught in the words too',
            async () =>
                /did you mean\s*a\b/.test(
                    await test('question-words-slips', page)
                        .innerText()
                        .catch(() => ''),
                ),
        );
        await test('question-words-fix-0', page).click();
        await soon(
            'and put right in a click',
            async () =>
                (await prompt.inputValue()) ===
                    'A {{a}} V battery across {{R}}' &&
                (await test('question-words-slips', page).count()) === 0,
            () => prompt.inputValue(),
        );

        // ------------------------------------------- on a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await box.scrollIntoViewIfNeeded();
        const right = await box.evaluate(
            (el) => el.getBoundingClientRect().right,
        );
        check(
            'on a phone the answer’s box fits the screen',
            right <= 390,
            `${right}`,
        );
        await page.screenshot({ path: `${SHOTS}/exercise-formula-phone.png` });
        // ------------------------------------------- a blank made
        await test('exercise-add-question', page).click();
        await test('exercise-add-blanks', page).click();
        const words = test('question-prompt', page).last();
        await words.fill('V = I × R');
        await words.evaluate((el) => el.setSelectionRange(4, 5));
        await test('question-words-blank', page).last().click();
        await soon(
            'the words picked out are made a blank',
            async () => (await words.inputValue()) === 'V = [[I]] × R',
            () => words.inputValue(),
        );
    },
    { canvas: false },
);
