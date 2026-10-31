// Exercises (#126): one made behind the scenes, done on its own page -- a
// right answer and a wrong one, each marked with why, the right answer shown
// beside the wrong one -- and handed in, scored against its pass mark; a
// question added in its editor and kept; then shown in a note by a
// ```exercise fence and done there, and put in a note with /exercise; a
// written question, checked against its model answer by whoever does it.
// Then on a phone.
import {
    SHOTS,
    makeNote,
    open,
    runBoard,
    saved,
    slash,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const TITLE = `Ohm ${RUN}`;

/** Three questions, one point each. */
const OHM = [
    {
        id: 'q-law',
        kind: 'choice',
        prompt: 'What does $V = I \\times R$ give?',
        options: [
            { id: 'o-volts', text: 'The voltage across it', right: true },
            { id: 'o-power', text: 'The power it gives off' },
        ],
        why: 'V is the voltage: current times resistance.',
    },
    {
        id: 'q-volts',
        kind: 'number',
        prompt: '2 A through 5 Ω: how many volts?',
        answer: 10,
        unit: 'V',
        why: 'Two times five is ten.',
    },
    {
        id: 'q-led',
        kind: 'truefalse',
        prompt: 'An LED wants a resistor in series.',
        answer: true,
    },
];

/** An exercise of the test account's, answers after each. */
const makeExercise = ({ afterwards }, title = TITLE, asked = OHM) => {
    const questions = JSON.stringify(asked)
        // As PHP reads a string in single quotes
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'");
    const ref = tinker(
        `$u = App\\Models\\User::where('email', '${EMAIL}')->first();
         $e = (new App\\Models\\Exercise\\Exercise(['title' => '${title}', 'intro' => 'Use Ohm\\'s law.']))->ownedBy($u, $u);
         $e->questions = App\\Support\\Exercise\\Questions::clean(json_decode('${questions}', true));
         $e->save(); echo $e->ref_id;`.replace(/\n\s*/g, ' '),
    );
    afterwards(() =>
        tinker(
            `App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
        ),
    );

    return ref;
};

const questionsKept = (ref) =>
    Number(
        tinker(
            `echo count(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->value('questions') ?? []);`,
        ),
    );

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx);

        // ------------------------------------------------ On its own page
        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner');
        await runner.waitFor();
        const question = (n) => runner.locator(`[data-question="${n}"]`);
        const score = () => test('exercise-score', runner).innerText();

        check(
            'it opens to be done, its formula drawn',
            await until(
                async () => (await question(1).locator('.katex').count()) > 0,
            ),
        );

        await question(1)
            .locator('[data-test="exercise-option"]', {
                hasText: 'voltage across',
            })
            .click();
        await soon(
            'a right answer comes back marked right, with why',
            async () =>
                /Right\./.test(await question(1).innerText()) &&
                /current times resistance/.test(await question(1).innerText()),
            () => question(1).innerText(),
        );

        await test('exercise-typed', question(2)).fill('12');
        await test('exercise-check', question(2)).click();
        await soon(
            'a wrong one is marked wrong, with the right answer and why',
            async () => {
                const text = await question(2).innerText();

                return (
                    /Not quite\./.test(text) &&
                    /Answer:\s*10 V/.test(text) &&
                    /Two times five/.test(text)
                );
            },
            () => question(2).innerText(),
        );
        check(
            'and it can no longer be answered again',
            !(await test('exercise-typed', question(2)).isEditable()),
        );

        await test('exercise-true', question(3)).click();
        await soon(
            'the last answered, it is handed in and scored against its pass mark',
            async () =>
                /2 of 3 points/.test(await score()) &&
                (await test('exercise-not-passed', runner).count()) === 1,
            score,
        );
        const kept = await until(() => {
            const now = tinker(
                `$a = App\\Models\\Exercise\\ExerciseAttempt::whereHas('exercise', fn ($q) => $q->where('ref_id', '${ref}'))->whereNotNull('finished_at')->first(); echo $a ? $a->score.'/'.$a->total : '';`,
            );

            return now || null;
        });
        check('the try is kept on the server', kept === '2/3', kept);
        await page.screenshot({ path: `${SHOTS}/exercise-done.png` });

        // ------------------------------------------------ Its editor
        await test('tab-edit').click();
        await test('exercise-editor').waitFor();
        await test('exercise-add-question').click();
        await test('exercise-add-truefalse').click();
        await test('question-prompt').fill('A diode lets current one way.');
        await soon(
            'a question added in the editor is saved',
            async () =>
                (await test('exercise-save-status').innerText()) === 'Saved',
            () => test('exercise-save-status').innerText(),
        );
        const counted = await until(() =>
            questionsKept(ref) === 4 ? 4 : null,
        );
        check('and kept with the others', counted === 4, `${counted}`);
        await page.screenshot({ path: `${SHOTS}/exercise-editor.png` });

        // ------------------------------------------------ In a note
        const note = await makeNote(
            ctx,
            `Lesson ${RUN}`,
            `Try this.\n\n\`\`\`exercise\nref: ${ref}\ntitle: ${TITLE}\n\`\`\`\n`,
        );
        await open(page, `${base}/notes/${note}`);
        const block = test('exercise-block');
        await test('exercise-runner', block).waitFor();
        const inNote = (n) => block.locator(`[data-question="${n}"]`);
        check(
            'a fence in a note shows it, the question added there too',
            (await block.locator('[data-test="exercise-question"]').count()) ===
                4,
        );
        await test('exercise-false', inNote(3)).click();
        await soon(
            'and it is done in the note: a wrong answer marked so',
            async () => /Not quite\./.test(await inNote(3).innerText()),
            () => inNote(3).innerText(),
        );
        check(
            'with the way to its own page',
            (
                await test('exercise-block-open', block).getAttribute('href')
            )?.endsWith(`/exercises/${ref}`),
        );

        // ------------------------------------------------ /exercise
        await page.locator('.ProseMirror p').first().click();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await slash(page, 'exercise', 'Exercise');
        await test('exercise-block-choose').click();
        await test('exercise-picker-search').fill(TITLE);
        await test('exercise-picker-item').first().click();
        await soon(
            '/exercise picks one by its title and shows it',
            async () => (await test('exercise-runner').count()) === 2,
        );
        await saved(page);
        const fences = await until(() => {
            const now = Number(
                tinker(
                    `echo substr_count(json_encode(App\\Models\\Note\\Note::where('ref_id', '${note}')->value('content')), 'ref: ${ref}');`,
                ),
            );

            return now === 2 ? now : null;
        });
        check('kept in the note as its fence', fences === 2, `${fences}`);
        await page.screenshot({
            path: `${SHOTS}/exercise-note.png`,
            fullPage: true,
        });

        // ------------------------------------------------ Through a public link
        const token = tinker(
            `$n = App\\Models\\Note\\Note::where('ref_id', '${note}')->first(); $n->forceFill(['share_token' => Illuminate\\Support\\Str::random(40)])->saveQuietly(); echo $n->share_token;`,
        );
        await open(page, `${base}/shared/notes/${token}`);
        const shared = test('exercise-block').first();
        await test('exercise-runner', shared).waitFor();
        await test(
            'exercise-true',
            shared.locator('[data-question="3"]'),
        ).click();
        await soon(
            'a public link does it too: checked, and nothing kept',
            async () =>
                /Right\./.test(
                    await shared.locator('[data-question="3"]').innerText(),
                ) &&
                /nothing is kept/.test(
                    await test('exercise-best', shared).innerText(),
                ),
            () => shared.innerText(),
        );

        // ------------------------------------------------ A written question
        const written = makeExercise(ctx, `${TITLE} written`, [
            {
                id: 'q-lift',
                kind: 'written',
                prompt: 'In a lift, what senses, what thinks, what acts?',
                answer: 'Sense: the floor buttons. Think: its controller. Act: the motor.',
            },
        ]);
        await open(page, `${base}/exercises/${written}`);
        const lift = test('exercise-runner').locator('[data-question="1"]');
        await test('exercise-written', lift).fill(
            'The buttons, a controller and the motor',
        );
        check(
            'a written question gives nothing of its answer before it is checked',
            !/floor buttons/.test(await lift.innerText()),
        );
        await test('exercise-check', lift).click();
        await soon(
            'checked, its model answer is shown and they are asked',
            async () =>
                /floor buttons/.test(
                    await test('exercise-model', lift).innerText(),
                ) && (await test('exercise-had', lift).isEnabled()),
            () => lift.innerText(),
        );
        await test('exercise-had', lift).click();
        await soon(
            'and "I had it" counts it right',
            async () =>
                /1 of 1 point/.test(
                    await test('exercise-score', page).innerText(),
                ) && (await test('exercise-passed', page).count()) === 1,
            () => test('exercise-score', page).innerText(),
        );
        check(
            'said, it is said',
            (await test('exercise-had-not', lift).isDisabled()) &&
                !(await test('exercise-written', lift).isEditable()),
        );
        await page.screenshot({ path: `${SHOTS}/exercise-written.png` });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const ref = makeExercise(ctx, `${TITLE} phone`);

        await open(page, `${base}/exercises/${ref}`);
        const runner = page.locator('[data-test="exercise-runner"]');
        await runner.waitFor();
        await runner
            .locator('[data-question="1"] [data-test="exercise-option"]')
            .first()
            .click();
        await soon('on a phone it is done the same', async () =>
            /Right\.|Not quite\./.test(
                await runner.locator('[data-question="1"]').innerText(),
            ),
        );
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check('nothing runs off the side', wide <= 390, `${wide}`);
        await page.screenshot({ path: `${SHOTS}/exercise-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
