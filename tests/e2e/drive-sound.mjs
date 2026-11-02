// A recording in the Drive: played in the dialog its words are read in. Its
// card says Play and opens the player; a piece of the transcript clicked
// plays from where it starts, and the piece being heard is marked; speed is
// set from the app's own menu. The recording is a tone made here, and its
// transcript is written behind the scenes: transcribing is not what this
// suite is about.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEPT, open, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

// Thirty seconds of a quiet tone, where the app's container reads it too
const SAMPLE = join(KEPT, `sound-${RUN}.m4a`);
execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=30',
    '-filter:a',
    'volume=0.05',
    '-c:a',
    'aac',
    '-b:a',
    '48k',
    SAMPLE,
]);

await runBoard(
    '/drive',
    async (b) => {
        const { page, check, soon, afterwards } = b;
        const base = new URL(page.url()).origin;
        const name = `Talk ${RUN}.m4a`;
        const test = (id) => page.locator(`[data-test="${id}"]`);

        // In a folder of its own -- the Drive's top level, full of pictures,
        // would keep the browser busy with their thumbnails first -- with
        // three pieces said ten seconds apart, as one run of a model heard them
        const [folder] = tinker(
            `$u = App\\Models\\User::where('email', '${WHO}')->first();
            $d = $u->driveFolders()->create(['name' => 'Sound ${RUN}']);
            $tmp = tempnam(sys_get_temp_dir(), 's'); copy(base_path('${relative(ROOT, SAMPLE)}'), $tmp);
            $f = App\\Models\\Drive\\DriveFile::keep($tmp, '${name}', $u, $d, $u);
            $heard = "[00:00:00] The first piece.\\n[00:00:10] The second piece.\\n[00:00:20] The third piece.";
            $f->transcript()->create(['state' => 'done', 'progress' => 100, 'language' => 'en', 'duration_ms' => 30000, 'text' => $heard, 'finished_at' => now()]);
            $f->transcriptRuns()->create(['model' => 'ggml-test-model-q5_0', 'language' => 'en', 'text' => $heard, 'finished_at' => now()]);
            echo $d->ref_id;`.replace(/\n\s*/g, ' '),
        ).split(' ');
        rmSync(SAMPLE, { force: true });
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFolder::where('ref_id', '${folder}')->first()?->deleteTree();
                App\\Models\\Note\\Note::where('title', 'Transcript: ${name}')->get()->each->delete(); echo 'ok';`.replace(
                    /\n\s*/g,
                    ' ',
                ),
            ),
        );

        await open(page, `${base}/drive?folder=${folder}`);
        const card = page
            .locator('.group', { hasText: name })
            .filter({ has: page.getByRole('button', { name: 'Play' }) })
            .first();
        await card.waitFor();
        check(
            "a recording's card says Play",
            (await card.getByRole('button', { name: 'Play' }).count()) === 1,
        );
        await card.getByRole('button', { name: 'Play' }).click();

        const dialog = page.getByRole('dialog');
        await test('sound-player').waitFor();
        await soon('it opens a player, which knows how long it is', async () =>
            /0:00 \/ 0:30/.test((await test('sound-time').innerText()) ?? ''),
        );
        check(
            'with the transcript under it, a piece at a time',
            (await test('transcript-line').count()) === 3,
        );

        const sound = dialog.locator('audio');
        const state = () =>
            sound.evaluate((a) => ({
                at: a.currentTime,
                paused: a.paused,
                rate: a.playbackRate,
            }));

        // ------------------------------------------- from a piece
        await test('transcript-line').nth(2).click();
        await soon(
            'a piece clicked plays from where it starts',
            async () => {
                const now = await state();

                return !now.paused && now.at >= 20 && now.at < 29;
            },
            async () => JSON.stringify(await state()),
        );
        await soon(
            'and the piece being heard is marked',
            async () =>
                (await test('transcript-line')
                    .nth(2)
                    .getAttribute('aria-current')) === 'true',
        );
        check(
            'only that one',
            (await dialog.locator('[aria-current="true"]').count()) === 1,
        );

        await test('sound-play').click();
        await soon(
            'the big button pauses it',
            async () => (await state()).paused,
        );

        // ------------------------------------------- speed, the app's own menu
        await test('sound-speed').click();
        await page.getByRole('menuitemradio', { name: '1.5×' }).click();
        await page.getByRole('menu').waitFor({ state: 'detached' });
        await soon(
            'speed is chosen from a menu, and the button says it',
            async () =>
                (await state()).rate === 1.5 &&
                (await test('sound-speed').innerText()).trim() === '1.5×',
        );
        // Remembered for whatever plays next in this browser: back as it was
        await test('sound-speed').click();
        await page.getByRole('menuitemradio', { name: 'Normal' }).click();
        await page.getByRole('menu').waitFor({ state: 'detached' });

        // ------------------------------------------- put right by hand
        await test('transcript-edit').click();
        const boxes = dialog.locator(
            '[data-test="transcript-edit-line"] textarea',
        );
        await boxes.first().waitFor();
        check(
            'Edit gives each piece its words in a box',
            (await boxes.count()) === 3 &&
                (await boxes.nth(1).inputValue()) === 'The second piece.',
        );
        await boxes.nth(1).fill('The 2nd piece, put right.');
        await boxes.nth(1).press('Enter');
        check(
            'Enter goes on to the next piece, leaving this one whole',
            (await boxes
                .nth(2)
                .evaluate((box) => box === document.activeElement)) &&
                (await boxes.nth(1).inputValue()) ===
                    'The 2nd piece, put right.',
        );

        // Not closed with corrections unsaved
        await page.keyboard.press('Escape');
        check(
            'it stays open while corrections are not saved',
            await test('transcript-save').isVisible(),
        );

        // Gone over to the end: what it is measured against can be relied on
        await test('transcript-checked').click();
        await test('transcript-save').click();
        await soon(
            'Save keeps them as its ground truth, checked',
            async () =>
                (await test('transcript-line').nth(1).innerText()).includes(
                    'The 2nd piece, put right.',
                ) &&
                /ground truth, checked/.test(
                    (await dialog.locator('p').first().innerText()) ?? '',
                ),
        );
        const kept = (column) =>
            tinker(
                `echo str_replace("\\n", ' | ', App\\Models\\Drive\\DriveFolder::where('ref_id', '${folder}')->first()->files()->first()->transcript->${column});`,
            );
        check(
            'in the app, too, with what was heard kept as it was',
            kept('truth') ===
                '[00:00:00] The first piece. | [00:00:10] The 2nd piece, put right. | [00:00:20] The third piece.' &&
                /The second piece/.test(kept('text')),
        );

        // ------------------------------------------- how well it was heard
        await test('transcript-accuracy').click();
        await soon(
            'Accuracy measures the run against the truth: 3 of 11 words',
            async () =>
                (await test('transcript-rate').first().innerText()).startsWith(
                    '27%',
                ),
            async () => test('transcript-run').first().innerText(),
            { timeout: 20000 },
        );
        await test('transcript-diff').waitFor();
        check(
            'and shows what it got wrong, not heard and heard instead',
            (
                await test('transcript-diff')
                    .locator('.diff-gone')
                    .allInnerTexts()
            ).some((part) => /put right/.test(part)) &&
                (await test('transcript-diff').locator('.diff-heard').count()) >
                    0 &&
                (await test('transcript-unchecked').count()) === 0,
        );

        // ------------------------------------- a text file, with and without times
        await test('transcript-words').click();
        const downloaded = async (item) => {
            await test('transcript-export').click();
            const [download] = await Promise.all([
                page.waitForEvent('download'),
                test(item).click(),
            ]);

            return {
                name: download.suggestedFilename(),
                text: readFileSync(await download.path(), 'utf8'),
            };
        };
        const words = await downloaded('transcript-text-words');
        const timed = await downloaded('transcript-text-times');
        check(
            'Export as a text file, the words alone or a line a piece after its time',
            words.name === `${name.replace(/\.[^.]+$/, '')}.txt` &&
                /The first piece\. The 2nd piece, put right\./.test(
                    words.text,
                ) &&
                !/00:10/.test(words.text) &&
                /^\[00:00:10\] The 2nd piece, put right\.$/m.test(timed.text),
            { words, timed },
        );

        // ------------------------------------------- a note of its words alone
        await test('transcript-export').click();
        await test('transcript-note-words').click();
        await test('transcript-export').click();
        await test('transcript-note-open').waitFor();
        check(
            'Save as a note keeps the words alone, without their times',
            /The first piece\. The 2nd piece, put right\. The third piece\./.test(
                tinker(
                    `echo App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('title', 'Transcript: ${name}')->latest('id')->first()->content);`,
                ),
            ) &&
                !/00:10/.test(
                    tinker(
                        `echo str_replace("\\n", ' ', App\\Support\\Markdown\\TiptapMarkdown::toMarkdown(App\\Models\\Note\\Note::where('title', 'Transcript: ${name}')->latest('id')->first()->content));`,
                    ),
                ),
        );

        // The menu, then the dialog
        await page.keyboard.press('Escape');
        await test('transcript-note-open').waitFor({ state: 'detached' });
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
    },
    { canvas: false },
);
