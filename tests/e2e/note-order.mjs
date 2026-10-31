// A folder's notes in an order of one's own (#117): dragged into it in the
// folder list, a place at a time from the menu, and read one after another
// from each note's previous and next.
import { open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';

await runBoard(
    '/notes',
    async (b) => {
        const { page, soon, afterwards } = b;
        const base = new URL(page.url()).origin;

        // A folder and three notes, behind the scenes: made A, then B, then C
        const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
        const folder = tinker(
            `$f = new App\\Models\\Note\\NoteFolder(['name' => 'Course ${RUN}']); $f->user_id = ${user}->id; $f->save(); echo $f->ref_id;`,
        );
        const make = (title, ago) =>
            tinker(
                `$n = (new App\\Models\\Note\\Note(['title' => '${title}']))->ownedBy(${user}, ${user}); $n->folder_id = App\\Models\\Note\\NoteFolder::where('ref_id', '${folder}')->value('id'); $n->save(); $n->timestamps = false; $n->updated_at = now()->subMinutes(${ago}); $n->saveQuietly(); echo $n->ref_id;`,
            );
        const lessons = [
            make('Lesson A', 30),
            make('Lesson B', 20),
            make('Lesson C', 10),
        ];

        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::whereIn('ref_id', ${JSON.stringify(lessons)})->delete(); App\\Models\\Note\\NoteFolder::where('ref_id', '${folder}')->delete(); DB::table('list_sorts')->where('list', 'like', '%${folder}')->delete();`,
            ),
        );

        const titles = async () =>
            (
                await page
                    .locator('a[href*="/notes/"] .font-medium')
                    .allInnerTexts()
            ).filter((title) => title.startsWith('Lesson'));
        const kept = () =>
            tinker(
                `echo App\\Models\\Note\\Note::whereIn('ref_id', ${JSON.stringify(lessons)})->orderByRaw('position is null')->orderBy('position')->pluck('title')->join(',');`,
            );

        await open(page, `${base}/notes?folder=${folder}&sort=order`);
        const card = (title) =>
            page.locator('div.group', {
                has: page.getByText(title, { exact: true }),
            });
        await card('Lesson A').waitFor();

        await soon(
            '"Own order" is offered, and a folder never ordered lists the last edited first, numbered',
            async () =>
                (await titles()).join(',') === 'Lesson C,Lesson B,Lesson A' &&
                (
                    await page
                        .locator('[data-test="order-place"]')
                        .allInnerTexts()
                ).join('') === '1.2.3.',
            titles,
        );

        // A dragged before C, onto the left half of C's card. Fired as the
        // browser fires them: Playwright's own drag never lets go of a card
        // that is a link (it hangs the same with the usual sort)
        await page.evaluate(
            ([from, to]) => {
                const cardOf = (title) =>
                    [...document.querySelectorAll('div.group')].find(
                        (card) =>
                            card
                                .querySelector('.font-medium')
                                ?.textContent?.trim() === title,
                    );
                const source = cardOf(from);
                const target = cardOf(to);
                const box = target.getBoundingClientRect();
                const data = new DataTransfer();
                const at = {
                    clientX: box.left + 8,
                    clientY: box.top + box.height / 2,
                };
                const fire = (element, type) =>
                    element.dispatchEvent(
                        new DragEvent(type, {
                            bubbles: true,
                            cancelable: true,
                            dataTransfer: data,
                            ...at,
                        }),
                    );
                fire(source, 'dragstart');
                fire(target, 'dragenter');
                fire(target, 'dragover');
                fire(target, 'drop');
                fire(source, 'dragend');
            },
            ['Lesson A', 'Lesson C'],
        );
        await soon(
            'dragged before another, it goes there at once',
            async () =>
                (await titles()).join(',') === 'Lesson A,Lesson C,Lesson B',
            titles,
        );
        await soon(
            'and the order is kept for everyone',
            () => kept() === 'Lesson A,Lesson C,Lesson B',
            kept,
        );

        // Without dragging, as on a phone: one place later from its menu
        await card('Lesson A').getByRole('button', { name: 'Actions' }).click();
        await page.locator('[data-test="order-later"]').click();
        await soon(
            'a place at a time from its menu',
            () => kept() === 'Lesson C,Lesson A,Lesson B',
            kept,
        );

        // Read one after another: A is second of three
        await open(page, `${base}/notes/${lessons[0]}`);
        const where = page.locator('[data-test="note-sequence-where"]');
        await where.waitFor();
        await soon(
            'a note says where it is in the order, and the notes either side',
            async () =>
                (await where.innerText()).trim() ===
                    `2 of 3 in Course ${RUN}` &&
                (
                    await page
                        .locator('[data-test="note-sequence-previous"]')
                        .innerText()
                ).includes('Lesson C') &&
                (
                    await page
                        .locator('[data-test="note-sequence-next"]')
                        .innerText()
                ).includes('Lesson B'),
            () => where.innerText(),
        );

        await page.locator('[data-test="note-sequence-next"]').click();
        await page.waitForURL(new RegExp(lessons[1]));
        await soon(
            'next opens the next one, the last with nothing after it',
            async () =>
                (
                    await page
                        .locator('[data-test="note-sequence-where"]')
                        .innerText()
                ).startsWith('3 of 3') &&
                (await page
                    .locator('[data-test="note-sequence-next"]')
                    .count()) === 0,
        );

        // A note made in the folder goes last
        await open(page, `${base}/notes?folder=${folder}`);
        await page.getByRole('button', { name: 'New note' }).first().click();
        await page.waitForURL(/\/notes\/[a-z0-9]{10}$/);
        const made = page.url().split('/').pop();
        afterwards(() =>
            tinker(
                `App\\Models\\Note\\Note::where('ref_id', '${made}')->delete();`,
            ),
        );
        await soon('a note made in the folder goes last', async () =>
            (
                await page
                    .locator('[data-test="note-sequence-where"]')
                    .innerText()
            ).startsWith('4 of 4'),
        );

        // Moved out, it leaves the order behind
        await until(() =>
            tinker(
                `$n = App\\Models\\Note\\Note::where('ref_id', '${lessons[2]}')->first(); $n->folder_id = null; $n->save(); echo 'moved';`,
            ),
        );
        await soon(
            'a note moved out of the folder is out of its order',
            () =>
                tinker(
                    `echo App\\Models\\Note\\Note::where('ref_id', '${lessons[2]}')->value('position') ?? 'none';`,
                ) === 'none' && kept().startsWith('Lesson A,Lesson B'),
            kept,
        );
    },
    { canvas: false },
);
