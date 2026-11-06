// Fill in the blanks (#138): an author writes one in the editor -- the
// blanks in its words, the last a number with a tolerance, part marks on --
// and it is kept so. Done on its own page, Tab goes from blank to blank, a
// partly right answer earns its blanks' share and each box says whether it
// was right; its results count each blank and its spreadsheet shows what was
// typed. In a note it is done the same way. Then on a phone, where the boxes
// wrap with the words.
import {
    SHOTS,
    makeExercise,
    makeNote,
    open,
    runBoard,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Blanks ${RUN}`;
const SENTENCE =
    "Ohm's law says V = [[I | current]] × [[R]], so 2 A through 5 Ω gives [[10]] V.";

const QUESTIONS = [
    {
        id: 'q-ohm',
        kind: 'blanks',
        prompt: SENTENCE,
        points: 3,
        blanks: [
            { kind: 'text' },
            { kind: 'text' },
            { kind: 'number', tolerance: 0.5 },
        ],
        partial: true,
    },
];

const kept = (ref, php) =>
    tinker(
        `$q = collect(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->value('questions'))->values(); ${php}`,
    );

const failedDesk = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);

        // ------------------------------------------------ Writing it
        const ref = makeExercise(ctx, TITLE, []);
        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-editor').waitFor();
        await test('exercise-add-question').click();
        await test('exercise-add-blanks').click();
        await test('question-prompt').fill(SENTENCE);
        await soon(
            'each blank in the words is listed with its answers',
            async () =>
                (await test('question-blank-answers').allInnerTexts()).join(
                    '|',
                ) === 'I / current|R|10',
            async () =>
                (await test('question-blank-answers').allInnerTexts()).join(
                    '|',
                ),
        );
        check(
            'a blank of a number is taken for a number, words for words',
            (await test('question-blank-tolerance').count()) === 1,
        );
        await test('question-blank-tolerance').fill('0.5');
        await test('question-blank-tolerance').press('Tab');
        await page.getByRole('button', { name: /^More: points/ }).click();
        await page.locator('input[aria-label="Points"]').fill('3');
        await page.locator('input[aria-label="Points"]').press('Tab');
        await test('question-partial-on').click();
        await soon('part marks for blanks say what each earns', async () =>
            /Each blank right earns/.test(
                await test('question-partial').innerText(),
            ),
        );
        await page.screenshot({
            path: `${SHOTS}/blanks-editor.png`,
            fullPage: true,
        });
        const written = await until(() => {
            const now = kept(
                ref,
                `$b = $q[0] ?? null; echo $b && ! isset($b['draft']) && $b['points'] === 3 && isset($b['partial']) ? json_encode(array_column($b['blanks'], 'kind')).':'.($b['blanks'][2]['tolerance'] ?? '') : '';`,
            );

            return now || null;
        });
        check(
            'kept as written: words, words, a number give or take 0.5',
            written === '["text","text","number"]:0.5',
            written,
        );

        // ------------------------------------------------ Doing it
        await open(page, `${base}/exercises/${ref}`);
        const runner = test('exercise-runner');
        await runner.waitFor();
        const question = runner.locator('[data-question="1"]');
        const boxes = test('exercise-blank', question);
        await boxes.first().waitFor();
        check(
            'a box in each gap, in order, in the words',
            (await boxes.count()) === 3 &&
                /Ohm's law says V =\s+×\s+, so 2 A through 5 Ω gives\s+V\./.test(
                    await test('exercise-blanks', question).innerText(),
                ),
            await test('exercise-blanks', question).innerText(),
        );

        // Tab goes from one to the next
        await boxes.first().click();
        await page.keyboard.type('current');
        await page.keyboard.press('Tab');
        await page.keyboard.type('X');
        await page.keyboard.press('Tab');
        await page.keyboard.type('10.4 V');
        const typed = await Promise.all(
            [0, 1, 2].map((at) => boxes.nth(at).inputValue()),
        );
        check(
            'Tab goes from blank to blank',
            typed.join('|') === 'current|X|10.4 V',
            typed.join('|'),
        );
        await test('exercise-check', question).click();
        await soon(
            'two of three right: two of its three points',
            async () =>
                /Partly right: 2 of 3 points\./.test(
                    await question.innerText(),
                ),
            () => question.innerText(),
        );
        const looks = await Promise.all(
            [0, 1, 2].map((at) => boxes.nth(at).getAttribute('class')),
        );
        check(
            'each box says whether it was right',
            /ex-blank-right/.test(looks[0]) &&
                /ex-blank-wrong/.test(looks[1]) &&
                /ex-blank-right/.test(looks[2]),
            looks.join(' | '),
        );
        check(
            'with every answer, once marked',
            /1\. I \/ current; 2\. R; 3\. 10 \(± 0\.5\)/.test(
                await test('exercise-solution', question).innerText(),
            ),
            await question.innerText(),
        );
        check(
            'and nothing more can be typed',
            (await boxes.first().getAttribute('readonly')) !== null,
        );
        await page.screenshot({ path: `${SHOTS}/blanks-done.png` });

        // ------------------------------------------------ Results
        await test('tab-results').click();
        await test('exercise-result-blanks').waitFor();
        check(
            'results count each blank',
            /blank 1: 1 of 1 · blank 2: 0 of 1 · blank 3: 1 of 1/.test(
                await test('exercise-result-blanks').innerText(),
            ),
            await test('exercise-result-blanks').innerText(),
        );
        const sheet = await (
            await page.request.get(`${base}/exercises/${ref}/results.csv`)
        ).text();
        const [head, row] = sheet.replace(/^﻿/, '').split('\r\n');
        check(
            'the spreadsheet shows what was typed in each blank',
            head.endsWith('Q1 (of 3),Q1 blanks') &&
                row.endsWith(',2,current ✓ · X ✗ · 10.4 V ✓'),
            `${head} | ${row}`,
        );
        await page.screenshot({ path: `${SHOTS}/blanks-results.png` });

        // ------------------------------------------------ In a note
        const note = await makeNote(
            ctx,
            `Blanks lesson ${RUN}`,
            `Fill these in.\n\n\`\`\`exercise\nref: ${ref}\ntitle: ${TITLE}\n\`\`\`\n`,
        );
        await open(page, `${base}/notes/${note}`);
        const block = test('exercise-block');
        await test('exercise-runner', block).waitFor();
        const inNote = test('exercise-blank', block);
        await inNote.first().waitFor();
        await inNote.nth(0).fill('I');
        await inNote.nth(1).fill('r');
        await inNote.nth(2).fill('10');
        // Enter from the last box checks it
        await inNote.nth(2).press('Enter');
        await soon(
            'in a note it is done the same way: all right',
            async () => /Right\./.test(await block.innerText()),
            () => block.innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/blanks-note.png` });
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
        const question = runner.locator('[data-question="1"]');
        const boxes = test('exercise-blank', question);
        await boxes.first().waitFor();

        const places = await Promise.all(
            [0, 1, 2].map((at) => boxes.nth(at).boundingBox()),
        );
        check(
            'the boxes wrap with the words, each on the screen',
            places.every(
                (box) => box && box.x >= 0 && box.x + box.width <= 390,
            ) && new Set(places.map((box) => Math.round(box.y))).size > 1,
            JSON.stringify(places),
        );

        await boxes.nth(0).fill('current');
        await boxes.nth(1).fill('R');
        await boxes.nth(2).fill('11');
        await test('exercise-check', question).click();
        await soon('on a phone it is marked the same', async () =>
            /Partly right: 2 of 3 points\./.test(await question.innerText()),
        );
        const wide = () =>
            page.evaluate(() => document.documentElement.scrollWidth);
        check(
            'nothing runs off the side',
            (await wide()) <= 390,
            `${await wide()}`,
        );
        await page.screenshot({
            path: `${SHOTS}/blanks-phone.png`,
            fullPage: true,
        });

        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-editor').waitFor();
        await test('exercise-question-line').first().click();
        await test('question-blank').first().waitFor();
        check(
            'its editor’s blanks fit a phone',
            (await wide()) <= 390,
            `${await wide()}`,
        );
        await test('question-blanks').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/blanks-editor-phone.png` });
    },
    { width: 390, height: 844, canvas: false },
);

process.exitCode = failedDesk || failedPhone ? 1 : 0;
