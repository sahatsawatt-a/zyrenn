// A note's Export menu, Markdown (.md): the file on its own when nothing goes
// with it, a zip with its pictures when something does, its diagrams pictured
// by the real printer. Each is opened and read from outside. Needs the
// `chrome` service, and unzip on the machine running the suite.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
    SHOTS,
    makeNote,
    open,
    removeAt,
    runBoard,
    saved,
    steady,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
// A 1x1 PNG
const PICTURE = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/n4ZcKwAAAABJRU5ErkJggg==',
    'base64',
);
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

const upload = (page, name, bytes) =>
    page.evaluate(
        async ({ name, bytes }) => {
            const token = decodeURIComponent(
                document.cookie.match(/XSRF-TOKEN=([^;]+)/)?.[1] ?? '',
            );
            const body = new FormData();
            body.append('files[]', new File([new Uint8Array(bytes)], name));
            const response = await fetch('/drive/files', {
                method: 'POST',
                body,
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': token,
                },
            });

            return (await response.json()).files[0];
        },
        { name, bytes: [...bytes] },
    );

/** Export > Markdown (or Word), the file it hands over kept on disk. */
const exported = async (page, as, item = 'note-export-markdown') => {
    await page.locator('[data-test="note-export"]').click();
    const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 60000 }),
        page.locator(`[data-test="${item}"]`).click(),
    ]);
    const file = `${SHOTS}/${as}`;
    await download.saveAs(file);

    return { name: download.suggestedFilename(), file };
};

const inZip = (file) =>
    execFileSync('unzip', ['-Z1', file], { encoding: 'utf8' })
        .trim()
        .split('\n');
const fromZip = (file, name) =>
    execFileSync('unzip', ['-p', file, name], { maxBuffer: 1 << 26 });

const failed = await runBoard(
    '/notes',
    async (ctx) => {
        const { browser, page, check, soon, afterwards } = ctx;
        const base = new URL(page.url()).origin;

        // ------------------------------------------ Nothing to go with it
        const title = `ราคา Markdown ${RUN}`;
        const plain = await makeNote(
            ctx,
            title,
            [
                '```toc\nlevels: 1-2\n```',
                '## ค่าเดินทาง',
                'Some **words**, [a link](https://example.com/x) and a picture from elsewhere.',
                '![Elsewhere](https://example.com/far.png)',
                ':::callout 💡\nMind the step.\n:::',
                'Last.',
            ].join('\n\n'),
        );
        await open(page, `${base}/notes/${plain}`);
        const last = page.locator('.ProseMirror p', { hasText: 'Last.' });
        await last.waitFor();
        await saved(page);

        // Typed just before: what is handed over has it
        await last.click();
        await page.keyboard.press('End');
        await page.keyboard.type(` Typed ${RUN}.`);

        await page.locator('[data-test="note-export"]').click();
        await page.locator('[data-test="note-export-markdown"]').waitFor();
        await page.screenshot({ path: `${SHOTS}/md-menu.png` });
        await page.keyboard.press('Escape');
        await page
            .locator('[data-test="note-export-markdown"]')
            .waitFor({ state: 'hidden' });

        const alone = await exported(page, `md-alone-${RUN}.md`);
        const bytes = readFileSync(alone.file);
        const words = bytes.toString('utf8');
        check(
            'a note with nothing to pack comes as a .md, under its own name',
            alone.name === `${title}.md`,
            alone.name,
        );
        check(
            'its bytes are the Markdown, in UTF-8, with no zip or mark before it',
            words.startsWith('- [ค่าเดินทาง](#ค่าเดินทาง)\n\n## ค่าเดินทาง\n') &&
                bytes[0] === 0x2d,
            words.slice(0, 60),
        );
        check(
            'with what was typed a moment before',
            words.includes(`Last. Typed ${RUN}.`),
        );
        check(
            'a callout as a quote, and a picture from elsewhere still a link',
            words.includes('> 💡 Mind the step.') &&
                words.includes('![Elsewhere](https://example.com/far.png)'),
            words,
        );

        // ------------------------------------------------ With a picture
        const stored = await upload(page, `photo-${RUN}.png`, PICTURE);
        afterwards(() => removeAt(page, `/drive/files/${stored.ref_id}`));
        const pictured = await makeNote(
            ctx,
            `Pictured ${RUN}`,
            `Above.\n\n![The photo](/drive/files/${stored.ref_id})\n\nBelow.`,
        );
        await open(page, `${base}/notes/${pictured}`);
        await page.locator('.ProseMirror img').waitFor();
        await saved(page);
        const zip = await exported(page, `md-pictured-${RUN}.zip`);
        check(
            'a note with a picture comes as a zip',
            zip.name === `Pictured ${RUN}.zip`,
            zip.name,
        );
        await soon(
            'and says why',
            async () =>
                (await page
                    .locator('[data-sonner-toast]', { hasText: 'zip' })
                    .count()) > 0,
        );
        const inside = inZip(zip.file);
        const png = inside.find((name) => name.startsWith('assets/'));
        check(
            'of the file and its picture',
            inside.length === 2 &&
                inside.includes(`Pictured ${RUN}.md`) &&
                !!png,
            inside.join(', '),
        );
        check(
            'whose bytes are the ones put in the Drive',
            hash(fromZip(zip.file, png)) === hash(PICTURE),
        );
        check(
            'and the file points at it from beside it',
            fromZip(zip.file, `Pictured ${RUN}.md`)
                .toString('utf8')
                .includes(`![The photo](${png})`),
        );
        await soon(
            'and no longer says it is making it',
            async () =>
                (await page
                    .locator('[data-sonner-toast]', { hasText: 'Making' })
                    .count()) === 0,
        );
        await page.screenshot({ path: `${SHOTS}/md-zip-toast.png` });

        // ------------------------------------------------ With a diagram
        const circuit = await makeNote(
            ctx,
            `Wired ${RUN}`,
            'A circuit.\n\n```circuit\nV1: 12V\nR1: 10k\nV1 -- R1 -- gnd\nV1.- -- gnd\n```',
        );
        await open(page, `${base}/notes/${circuit}`);
        await page
            .locator('.ProseMirror p', { hasText: 'A circuit.' })
            .waitFor();
        await saved(page);
        const wired = await exported(page, `md-wired-${RUN}.zip`);
        const shot = inZip(wired.file).find((name) => name.endsWith('.png'));
        check(
            'a diagram goes as its picture, taken by the real printer',
            wired.name === `Wired ${RUN}.zip` && !!shot,
            inZip(wired.file).join(', '),
        );
        const drawn = fromZip(wired.file, shot);
        check(
            'a real PNG, and more than a blank',
            drawn.subarray(1, 4).toString() === 'PNG' && drawn.length > 2000,
            `${drawn.length} bytes`,
        );

        // ------------------------------------------------------- As Word
        // With the header and footer this note's PDF has, kept in this browser
        await page.evaluate(
            (ref) =>
                localStorage.setItem(
                    `zyrenn.pdfMargins.${ref}`,
                    JSON.stringify({
                        header: 'Lab sheet',
                        footer: '{title}: {page} of {pages}',
                        numbers: true,
                    }),
                ),
            circuit,
        );
        await page.reload();
        await page
            .locator('.ProseMirror p', { hasText: 'A circuit.' })
            .waitFor();
        const wordWired = await exported(
            page,
            `word-wired-${RUN}.docx`,
            'note-export-word',
        );
        const wiredParts = inZip(wordWired.file);
        const wiredBody = fromZip(wordWired.file, 'word/document.xml').toString(
            'utf8',
        );
        const diagram = fromZip(wordWired.file, 'word/media/image1.png');
        check(
            'as Word, a .docx under its own name, the diagram a picture inside it',
            wordWired.name === `Wired ${RUN}.docx` &&
                wiredParts.includes('word/numbering.xml') &&
                diagram.subarray(1, 4).toString() === 'PNG' &&
                diagram.length > 2000 &&
                wiredBody.includes('A circuit.') &&
                wiredBody.includes('<wp:inline'),
            `${wordWired.name}: ${wiredParts.join(', ')}; ${diagram.length} bytes`,
        );
        const wiredFooter = fromZip(
            wordWired.file,
            'word/footer1.xml',
        ).toString('utf8');
        check(
            'with the note’s own header and footer, its pages counted by Word',
            fromZip(wordWired.file, 'word/header1.xml')
                .toString('utf8')
                .includes('Lab sheet') &&
                wiredFooter.includes(`Wired ${RUN}`) &&
                wiredFooter.includes('w:instr=" NUMPAGES "'),
            wiredFooter.slice(0, 300),
        );
        await open(page, `${base}/notes/${pictured}`);
        await page.locator('.ProseMirror img').waitFor();
        const wordPictured = await exported(
            page,
            `word-pictured-${RUN}.docx`,
            'note-export-word',
        );
        const pictureBody = fromZip(
            wordPictured.file,
            'word/document.xml',
        ).toString('utf8');
        check(
            'a Drive picture goes inside it, its bytes the ones put in the Drive, between its words',
            hash(fromZip(wordPictured.file, 'word/media/image1.png')) ===
                hash(PICTURE) &&
                pictureBody.indexOf('Above.') <
                    pictureBody.indexOf('<wp:inline') &&
                pictureBody.indexOf('<wp:inline') <
                    pictureBody.indexOf('Below.'),
            pictureBody.slice(0, 300),
        );
        await soon(
            'and it no longer says it is making it',
            async () =>
                (await page
                    .locator('[data-sonner-toast]', { hasText: 'Making' })
                    .count()) === 0,
        );

        // ------------------------------------------------------ On a phone
        const phone = await browser.newContext({
            viewport: { width: 390, height: 844 },
            isMobile: true,
            hasTouch: true,
            storageState: await page.context().storageState(),
        });
        afterwards(() => phone.close());
        const small = await phone.newPage();
        await open(small, `${base}/notes/${plain}`);
        await small
            .locator('.ProseMirror p', { hasText: 'Mind the step.' })
            .waitFor();
        await small.locator('[data-test="note-export"]').click();
        const item = small.locator('[data-test="note-export-markdown"]');
        await item.waitFor();
        // Its fade in over, for the picture's sake
        await steady(() =>
            item.evaluate(
                (el) => getComputedStyle(el.closest('[role="menu"]')).opacity,
            ),
        );
        check(
            'on a phone the menu has it, inside the screen',
            await item.evaluate((el) => {
                const box = el.getBoundingClientRect();

                return box.left >= 0 && box.right <= window.innerWidth;
            }),
        );
        await small.screenshot({ path: `${SHOTS}/md-menu-phone.png` });
    },
    { width: 1280, height: 800, canvas: false },
);

process.exit(failed ? 1 : 0);
