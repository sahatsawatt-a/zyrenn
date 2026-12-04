// A saved place says what it is in a few words, and links to the notes that
// say more: found by their title, opened from its card, taken off again. And a
// map of many places is light: the photos on it and in its lists are tiny
// copies, and only those in view are asked for.
import { SHOTS, open, runBoard, steady, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const WHO = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${WHO}')->first()`;
const LIST = `Notes ${RUN}`;
const HERE = `Garden ${RUN}`;
const LONG =
    'A garden of the Ming dynasty behind a bazaar, with ponds, rocks and a bridge of nine turns. It is crowded from ten, so go when it opens. The tickets are sold at the gate and in WeChat, with a passport. The teahouse on the pond is older than the bazaar round it, and dearer than any other.';
// Near together round it, and as many far off
const NEAR = 6;
const FAR = 6;

await runBoard(
    '/maps',
    async ({ page, check, soon, afterwards }) => {
        const base = new URL(page.url()).origin;
        const byTest = (name) => page.locator(`[data-test="${name}"]`);
        tinker(
            `$u = ${user}; $l = (new App\\Models\\Map\\PlaceList)->ownedBy($u, $u); $l->fill(['name' => '${LIST}', 'color' => '#ef4444', 'icon' => 'bookmark', 'sort_order' => 99])->save();
            foreach (range(0, ${NEAR + FAR - 1}) as $n) { $file = App\\Models\\Drive\\DriveFile::store(Illuminate\\Http\\UploadedFile::fake()->image("p${RUN}-$n.jpg", 2400, 1600), $u, null, $u); $x = (new App\\Models\\Map\\Place)->ownedBy($u, $u); $x->list_id = $l->id; $far = $n >= ${NEAR}; $x->fill(['name' => $n ? "Place $n ${RUN}" : '${HERE}', 'kind' => 'place', 'lat' => ($far ? 14.3 : 13.7468) + $n * 0.0004, 'lng' => 100.4927, 'note' => $n ? '' : '${LONG}', 'photo' => "/drive/files/{$file->ref_id}"])->save(); App\\Support\\Drive\\Thumbnails::make($file, 'pin'); }
            foreach (['${HERE}', 'Tickets ${RUN}'] as $t) { $note = (new App\\Models\\Note\\Note)->ownedBy($u, $u); $note->title = $t; $note->save(); } echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Map\\PlaceList::where('name', '${LIST}')->get()->each(function ($l) { $l->places()->delete(); $l->delete(); }); App\\Models\\Drive\\DriveFile::where('name', 'like', 'p${RUN}-%')->get()->each->forceDelete(); App\\Models\\Note\\Note::where('title', 'like', '%${RUN}')->get()->each->delete(); echo 'ok';`,
            ),
        );
        const kept = () =>
            JSON.parse(
                tinker(
                    `echo json_encode(App\\Models\\Map\\Place::where('name', '${HERE}')->first()->notes()->pluck('title'));`,
                ),
            );

        const pictures = [];
        page.on('request', (request) => {
            if (/\/drive\/files\/[a-z0-9]+(\?|$)/i.test(request.url())) {
                pictures.push(request.url());
            }
        });

        // ------------------------------------------------ The photos on the map
        await open(
            page,
            `${base}/maps?place-notes=${RUN}#map=16/13.7478/100.4927`,
        );
        const pins = page.locator(`[data-test="photo-pin"][title*="${RUN}"]`);
        await soon(
            'close in, the photos in view are on the map',
            async () =>
                (await pins.count()) === NEAR &&
                (await pins
                    .locator('img')
                    .evaluateAll((all) =>
                        all.every((img) => img.naturalWidth > 0),
                    )),
            async () => String(await pins.count()),
        );
        check(
            'each a tiny copy, and none of those far off',
            pictures.length === NEAR &&
                pictures.every((url) => url.endsWith('?as=pin')) &&
                (await pins
                    .locator('img')
                    .first()
                    .evaluate((img) => img.naturalHeight)) === 132,
            `${pictures.length}: ${pictures[0]}`,
        );

        // ------------------------------------------------ What it is, in a few words
        await pins
            .filter({ has: page.locator('img') })
            .first()
            .waitFor();
        await page.locator(`[data-test="photo-pin"][title="${HERE}"]`).click();
        const about = byTest('place-about');
        await about.waitFor();
        check(
            'its description is its first lines, the rest when pressed for',
            (await about.locator('[data-test="long-text"]').innerText()) ===
                'More',
        );
        await byTest('place-describe').click();
        await soon('a long one says where the rest may go', () =>
            byTest('place-description-long').isVisible(),
        );
        await byTest('place-description-box').fill('A Ming garden with ponds.');
        await byTest('place-description-box').blur();
        await soon(
            'written over, it is kept',
            async () =>
                (await byTest('place-description').innerText()).trim() ===
                    'A Ming garden with ponds.' &&
                tinker(
                    `echo App\\Models\\Map\\Place::where('name', '${HERE}')->value('note');`,
                ) === 'A Ming garden with ponds.',
        );

        // ------------------------------------------------ The notes that say more
        await byTest('place-link-note').click();
        const choices = byTest('place-note-choices').locator('button');
        await soon(
            'the note named as the place is comes first',
            async () => (await choices.first().innerText()).trim() === HERE,
            () => byTest('place-note-choices').innerText(),
        );
        await choices.first().click();
        await soon('chosen, it is linked', () => kept().join() === HERE);
        await byTest('place-link-note').click();
        await byTest('place-note-search').fill(`tickets ${RUN}`);
        await soon(
            'any other is found by its title',
            async () =>
                (await choices.count()) === 1 &&
                (await choices.first().innerText()).trim() === `Tickets ${RUN}`,
            () => byTest('place-note-choices').innerText(),
        );
        await choices.first().click();
        await soon(
            'and linked after it',
            async () =>
                kept().join() === `${HERE},Tickets ${RUN}` &&
                (await byTest('place-note').count()) === 2,
            () => kept().join(),
        );
        await page.screenshot({ path: `${SHOTS}/place-notes.png` });
        await byTest('place-note').first().getByRole('link').click();
        await page.waitForURL(/\/notes\//);
        await soon(
            'pressed, the note opens',
            async () => (await page.title()).includes(HERE),
            () => page.title(),
        );
        await page.goBack();
        await soon('and back from it, the place is open again', () =>
            about.isVisible(),
        );
        await byTest('place-note-unlink').first().click();
        await soon(
            'taken off, the note stays a note',
            () =>
                kept().join() === `Tickets ${RUN}` &&
                tinker(
                    `echo App\\Models\\Note\\Note::where('title', '${HERE}')->count();`,
                ) === '1',
            () => kept().join(),
        );

        // ------------------------------------------------ On a phone
        await page.setViewportSize({ width: 390, height: 780 });
        // Its button is another one there: the sheet's, not the popover's
        await byTest('place-link-note')
            .and(page.locator('[aria-haspopup="dialog"]'))
            .waitFor();
        await steady(async () =>
            JSON.stringify(await byTest('place-link-note').boundingBox()),
        );
        await byTest('place-link-note').click();
        const sheet = page.getByRole('dialog');
        await sheet.waitFor();
        await choices.first().waitFor();
        await steady(async () => JSON.stringify(await sheet.boundingBox()));
        const box = await sheet.boundingBox();
        check(
            'on a phone they are chosen from a sheet as wide as the page',
            box.x === 0 && box.width === 390,
            JSON.stringify(box),
        );
        await page.screenshot({ path: `${SHOTS}/place-notes-phone.png` });
        await page.keyboard.press('Escape');
        await sheet.waitFor({ state: 'detached' });
        await page.screenshot({ path: `${SHOTS}/place-phone.png` });
    },
    { canvas: false },
);
