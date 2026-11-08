// A note's own header and footer on its PDF, kept on the note: typed in the
// PDF preview's Header and footer, they are saved on the note -- without its
// edit time moving -- and come back on opening it again, from any browser
// (this one's own memory cleared first). Uses a note of E2E_EMAIL's.
import { makeNote, open, reopen, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const base = new URL(page.url()).origin;
        const test = (id) => page.locator(`[data-test="${id}"]`);
        const ref = await makeNote(ctx, `Margins ${RUN}`, 'A line to print.');
        const inDb = `App\\Models\\Note\\Note::where('ref_id', '${ref}')->first()`;
        // (keys in a fixed order: the database keeps its own)
        const kept = () =>
            tinker(
                `$m = ${inDb}->pdf_margins; echo $m === null ? 'null' : json_encode(['header' => $m['header'], 'footer' => $m['footer'], 'numbers' => $m['numbers']]);`,
            );
        const edited = tinker(`echo ${inDb}->updated_at->toIso8601String();`);

        const preview = async () => {
            await test('note-export').click();
            await test('note-export-pdf').click();
            await test('note-pdf-page').waitFor();
            await test('note-pdf-margins').click();
            await test('note-pdf-header').waitFor();
        };

        await open(page, `${base}/notes/${ref}`);
        await preview();
        await test('note-pdf-header').fill('Lab notes');
        await test('note-pdf-footer').fill('{title}: {page} of {pages}');
        await soon(
            'typed, they are kept on the note',
            () =>
                kept() ===
                JSON.stringify({
                    header: 'Lab notes',
                    footer: '{title}: {page} of {pages}',
                    numbers: true,
                }),
            kept,
            { timeout: 15000 },
        );
        check(
            'without counting as an edit of its words',
            tinker(`echo ${inDb}->updated_at->toIso8601String();`) === edited,
        );

        // As someone else's browser would: nothing of its own kept
        await page.evaluate(() => localStorage.clear());
        await reopen(page);
        await preview();
        check(
            'opened again, they come from the note',
            (await test('note-pdf-header').inputValue()) === 'Lab notes' &&
                (await test('note-pdf-footer').inputValue()) ===
                    '{title}: {page} of {pages}',
            await test('note-pdf-header').inputValue(),
        );

        await test('note-pdf-header').fill('');
        await test('note-pdf-footer').fill('');
        await soon(
            'emptied, the note keeps nothing',
            () => kept() === 'null',
            kept,
            { timeout: 15000 },
        );
    },
    { canvas: false },
);

process.exitCode = failed ? 1 : 0;
