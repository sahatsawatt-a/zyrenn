// Regrade (#138): an exercise made behind the scenes with a wrong answer key,
// handed in twice -- by the test user, and by a guest through its link --
// then the key fixed. In Results, Regrade shows what it would do, done in an
// app dialog; the person who did it sees their new score, noted as regraded;
// then it is undone, every try back exactly as it was. Then on a phone.
import {
    SHOTS,
    makeExercise,
    open,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

// The account this lane signs in as: run.mjs gives each lane its own
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const RUN = Date.now().toString().slice(-6);
const TITLE = `Regrade ${RUN}`;
const GUEST = `Guest Mali ${RUN}`;

/** Worth 3. The key says an LED limits current, which is wrong. */
const QUESTIONS = [
    {
        id: 'q-pick',
        kind: 'choice',
        prompt: 'Which limits current?',
        points: 2,
        shuffle: false,
        options: [
            { id: 'o-res', text: 'A resistor' },
            { id: 'o-led', text: 'An LED', right: true },
        ],
    },
    {
        id: 'q-volts',
        kind: 'number',
        prompt: '2 A through 5 Ω: how many volts?',
        answer: 10,
        unit: 'V',
    },
];

const EXERCISE = (ref) =>
    `$e = App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->firstOrFail();`;

/** Two tries handed in: the test user's (a resistor) and a guest's (an LED). */
const handIn = (ref) =>
    tinker(
        `${EXERCISE(ref)}
         $u = App\\Models\\User::where('email', '${WHO}')->firstOrFail();
         foreach ([[$u, 'o-res'], [new App\\Support\\Exercise\\Guest(Illuminate\\Support\\Str::random(40), '${GUEST}'), 'o-led']] as [$who, $pick]) {
             $a = App\\Support\\Exercise\\Attempts::start($e, $who);
             $a->answers = ['q-pick' => $pick, 'q-volts' => '10'];
             $a->save();
             App\\Support\\Exercise\\Attempts::finish($a, $e);
         }
         echo 'ok';`.replace(/\n\s*/g, ' '),
    );

/** The key fixed: a resistor. */
const fixKey = (ref) =>
    tinker(
        `${EXERCISE(ref)}
         $q = $e->questions; $q[0]['options'][0]['right'] = true; $q[0]['options'][1]['right'] = false;
         $e->questions = App\\Support\\Exercise\\Questions::clean($q); $e->save(); echo 'ok';`.replace(
            /\n\s*/g,
            ' ',
        ),
    );

/** Each try as kept: its scores and its marks, keys in one order. */
const tries = (ref) =>
    tinker(
        `${EXERCISE(ref)}
         echo json_encode($e->attempts()->orderBy('id')->get()->map(function ($a) {
             $m = $a->questionMarks(); ksort($m);
             return [$a->score, $a->total, $a->percent, $a->passed, $m, $a->answers];
         }));`.replace(/\n\s*/g, ' '),
    );

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, TITLE, QUESTIONS);

        handIn(ref);
        const before = tries(ref);
        check(
            'two tries handed in against the wrong key: 1 of 3 and 3 of 3',
            /^\[\[1,3,33,false,.*\],\[3,3,100,true,/.test(before),
            before,
        );
        fixKey(ref);

        // ------------------------------------------------ The preview
        await open(page, `${base}/exercises/${ref}?tab=results`);
        await test('exercise-result-person').first().waitFor();
        await test('exercise-regrade').click();
        const dialog = test('regrade-dialog');
        await test('regrade-summary', dialog).waitFor();
        check(
            'the preview says how many change and the average before and after',
            /2 tries,\s*2 change\./.test(
                await test('regrade-summary', dialog).innerText(),
            ) &&
                /On average, 2 points become 2 \(66\.5% to 66\.5%\)\. 1 go up, 1 go down\. Passing: 1 before, 1 after\./.test(
                    await test('regrade-average', dialog).innerText(),
                ),
            await dialog.innerText(),
        );
        check(
            'and each try’s old and new score',
            /Test User\s*1 of 3 \(33%\) → 3 of 3 \(100%\)/.test(
                await test('regrade-tries', dialog).innerText(),
            ) &&
                new RegExp(
                    `${GUEST}\\s*3 of 3 \\(100%\\) → 1 of 3 \\(33%\\)`,
                ).test(await test('regrade-tries', dialog).innerText()),
            await test('regrade-tries', dialog).innerText(),
        );
        check('nothing is changed by looking', tries(ref) === before);
        await page.screenshot({ path: `${SHOTS}/regrade-preview.png` });

        // ------------------------------------------------ Regraded
        await test('regrade-confirm', dialog).click();
        await dialog.waitFor({ state: 'detached' });
        await soon(
            'regraded: each person shows what their best was',
            async () =>
                (await test('exercise-result-was').count()) === 2 &&
                /regraded, was 33%/.test(
                    await test('exercise-results').innerText(),
                ),
            () => test('exercise-results').innerText(),
        );
        const after = tries(ref);
        check(
            'kept as the preview said: 3 of 3 and 1 of 3, the answers untouched',
            after.startsWith('[[3,3,100,true,') &&
                /\],\[1,3,33,false,/.test(after) &&
                JSON.stringify(JSON.parse(after).map((one) => one[5])) ===
                    JSON.stringify(JSON.parse(before).map((one) => one[5])),
            after,
        );
        check(
            'the regrade is listed, who and how many, with Undo',
            /Test User · 2 tries changed · average 66\.5% → 66\.5%/.test(
                await test('regrade-run').first().innerText(),
            ) && (await test('regrade-undo').count()) === 1,
            await test('regrade-run').first().innerText(),
        );
        await test('regrade-run-tries').click();
        await page.screenshot({ path: `${SHOTS}/regrade-results.png` });

        // ------------------------------------------------ Their new score
        await test('tab-do').click();
        const runner = test('exercise-runner');
        await runner.waitFor();
        await soon(
            'the person who did it sees their new best, noted as regraded',
            async () =>
                /Your best: 100% · passed\s*· regraded/.test(
                    await test('exercise-best', runner).innerText(),
                ),
            () => test('exercise-best', runner).innerText(),
        );
        await test('exercise-tries', runner).click();
        check(
            'and their try in the list says so too',
            (await test('exercise-try-regraded', runner).count()) === 1,
        );
        await page.screenshot({ path: `${SHOTS}/regrade-taker.png` });

        // ------------------------------------------------ Undone
        await test('tab-results').click();
        await test('regrade-undo').click();
        const undo = test('regrade-undo-dialog');
        await undo.waitFor();
        check(
            'undo asks first, in the app',
            /The 2 tries it changed go back/.test(await undo.innerText()),
        );
        await test('regrade-undo-confirm', undo).click();
        await soon(
            'undone: kept in the list as undone, and the old scores back',
            async () =>
                (await test('regrade-undone').count()) === 1 &&
                (await test('exercise-result-was').count()) === 0,
            () => test('exercise-results').innerText(),
        );
        const back = await until(() => (tries(ref) === before ? 'same' : null));
        check(
            'every try exactly as it was before the regrade',
            back === 'same',
            tries(ref),
        );
        await page.screenshot({ path: `${SHOTS}/regrade-undone.png` });
    },
    { canvas: false },
);

// --------------------------------------------------------------- A phone

const failedPhone = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `${TITLE} phone`, QUESTIONS);

        handIn(ref);
        fixKey(ref);
        await open(page, `${base}/exercises/${ref}?tab=results`);
        await test('exercise-result-person').first().waitFor();
        await test('exercise-regrade').click();
        await test('regrade-summary').waitFor();
        const wide = () =>
            page.evaluate(() => document.documentElement.scrollWidth);
        check(
            'the preview fits a phone',
            (await wide()) <= 390,
            `${await wide()}`,
        );
        await page.screenshot({ path: `${SHOTS}/regrade-preview-phone.png` });

        await test('regrade-confirm').click();
        await test('regrade-run').waitFor();
        check('so does the list', (await wide()) <= 390, `${await wide()}`);
        await test('regrade-run').scrollIntoViewIfNeeded();
        await page.screenshot({
            path: `${SHOTS}/regrade-results-phone.png`,
            fullPage: true,
        });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
