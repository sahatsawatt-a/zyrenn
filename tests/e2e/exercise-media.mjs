// A table and a picture in a question, without writing Markdown: in the
// editor, Table puts in a table of the columns chosen and Picture one from
// the computer (uploaded to the Drive), each drawn beneath as it will show;
// the same for its "why". Doing it, the question shows the table and the
// picture. Makes one picture in E2E_EMAIL's Drive and takes it away again.
import { makeExercise, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
// A 2 × 2 picture
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
    'base64',
);
const NAME = `graph-${RUN}.png`;

const failed = await runBoard(
    '/exercises',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id, within = page) =>
            within.locator(`[data-test="${id}"]`);
        const ref = makeExercise(ctx, `Media ${RUN}`, [
            {
                id: 'q-read',
                kind: 'number',
                prompt: 'Read the table: what is V when I = 2?',
                answer: 4,
            },
        ]);
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('name', '${NAME}')->get()->each->forceDelete(); echo 'ok';`,
            ),
        );
        const kept = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Exercise\\Exercise::where('ref_id', '${ref}')->first()->questions[0]);`,
                ),
            );

        await open(page, `${base}/exercises/${ref}?tab=edit`);
        await test('exercise-editor-question')
            .first()
            .locator('button[aria-expanded]')
            .first()
            .click();
        const prompt = test('question-prompt');
        await prompt.waitFor();
        const helps = test('question-words-help');

        // ------------------------------------------------ A table
        await prompt.press('End');
        await test('question-words-table', helps.first()).click();
        await page.getByRole('menuitem', { name: '3 columns' }).click();
        await soon(
            'Table puts in a table of three columns after the words',
            async () =>
                /\n\n\| Heading 1 \| Heading 2 \| Heading 3 \|\n\| --- \| --- \| --- \|/.test(
                    await prompt.inputValue(),
                ),
            () => prompt.inputValue(),
        );
        await soon(
            'drawn beneath as a table',
            async () =>
                (await test('question-drawn-prompt')
                    .locator('table')
                    .count()) === 1,
        );

        // ------------------------------------------------ A picture
        await prompt.press('Control+End');
        await test('question-words-picture', helps.first()).click();
        await page
            .getByRole('dialog')
            .locator('input[type="file"]')
            .setInputFiles({ name: NAME, mimeType: 'image/png', buffer: PNG });
        await soon(
            'Picture uploads it and puts it in',
            async () =>
                /!\[graph-\d+\.png\]\(\/drive\/files\/[A-Za-z0-9]+\)/.test(
                    await prompt.inputValue(),
                ),
            () => prompt.inputValue(),
            { timeout: 20000 },
        );
        await soon(
            'drawn beneath as a picture',
            async () =>
                (await test('question-drawn-prompt').locator('img').count()) ===
                1,
        );

        // ------------------------------------------------ Its why
        await test('question-why').click();
        await test('question-why-words-table').click();
        await page.getByRole('menuitem', { name: '2 columns' }).click();
        await soon(
            'and the same for its why',
            async () => /\| Heading 2 \|/.test(kept().why ?? ''),
            () => kept().why,
            { timeout: 15000 },
        );

        // ------------------------------------------------ Doing it
        await soon(
            'kept with the table and the picture',
            async () => {
                const words = kept().prompt;

                return /\| Heading 3 \|/.test(words) && /!\[/.test(words);
            },
            () => kept().prompt,
            { timeout: 15000 },
        );
        await open(page, `${base}/exercises/${ref}`);
        const question = page.locator('[data-question="1"]');
        await question.waitFor();
        await soon(
            'doing it, the question shows the table and the picture',
            async () =>
                (await question.locator('table').count()) === 1 &&
                (await question
                    .locator('img')
                    .evaluate((img) => img.complete && img.naturalWidth > 0)
                    .catch(() => false)),
        );
        check(
            'and its table reads as a table: three headings',
            (await question
                .locator('table tr')
                .first()
                .locator('th, td')
                .count()) === 3,
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
