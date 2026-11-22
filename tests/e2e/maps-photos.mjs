// A saved place's own photo (#186): a thumbnail on its row, a round photo pin
// over its dot once close in (switched off and on from the list), across the
// top of its card and larger when clicked; added from the computer with the
// picker and taken off again. On a phone the card's photo fits. A project's
// viewer sees the photos and has nothing to change them with. Makes its own
// lists, places, pictures and project, and takes them away again.
import { open, runBoard, signIn, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const MEMBER = process.env.E2E_MEMBER ?? 'e2e-member@example.com';
const user = `App\\Models\\User::where('email', '${EMAIL}')->first()`;
const LIST = `Photos ${RUN}`;
const WITH = `Pagoda ${RUN}`;
const WITHOUT = `Teahouse ${RUN}`;
const PROJECT = `E2E Map photos ${RUN}`;

// A picture in a Drive, made behind the scenes: its address
const picture = (owner) =>
    `'/drive/files/'.App\\Models\\Drive\\DriveFile::store(Illuminate\\Http\\UploadedFile::fake()->image('p${RUN}.jpg', 480, 320), ${owner}, null, ${user})->ref_id`;
// A list of the owner's with a place in it, at Bangkok's river
const placeIn = (owner, name, photo) =>
    `$l = App\\Models\\Map\\PlaceList::firstOrNew(['name' => '${LIST}', '${owner === user ? 'user_id' : 'project_id'}' => ${owner}->id]); if (! $l->exists) { $l->ownedBy(${owner}, ${user}); $l->fill(['color' => '#ef4444', 'icon' => 'bookmark', 'sort_order' => 99])->save(); } $p = (new App\\Models\\Map\\Place)->ownedBy(${owner}, ${user}); $p->list_id = $l->id; $p->fill(['name' => '${name}', 'kind' => 'place', 'lat' => 13.7468, 'lng' => 100.4927, 'photo' => ${photo}])->save();`;
const photoOf = (name) =>
    tinker(
        `echo App\\Models\\Map\\Place::where('name', '${name}')->value('photo') ?? 'none';`,
    );

// One white-and-red PNG, 2x2, sent as though chosen on the computer
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==',
    'base64',
);

await runBoard(
    '/maps',
    async ({ page, browser, check, soon, afterwards }) => {
        tinker(
            `$u = ${user}; ${placeIn(user, WITH, picture(user))} ${placeIn(user, WITHOUT, 'null')} echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Map\\PlaceList::where('name', '${LIST}')->get()->each(function ($l) { $l->places()->delete(); $l->delete(); }); App\\Models\\Drive\\DriveFile::where('name', 'like', '%${RUN}%')->get()->each->forceDelete(); App\\Models\\Project::where('name', '${PROJECT}')->get()->each->delete(); echo 'ok';`,
            ),
        );

        const base = new URL(page.url()).origin;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const loaded = (locator) =>
            locator
                .first()
                .evaluate((img) => img.complete && img.naturalWidth > 0)
                .catch(() => false);

        await open(page, `${base}/maps#map=12/13.7468/100.4927`);

        // ---------------------------------------------------- in its list
        await byTest(`list-${LIST}`).click();
        const row = byTest('place-row').filter({ hasText: WITH });
        await soon('a place with a photo shows it on its row', () =>
            loaded(row.locator('[data-test="place-row-photo"]')),
        );
        check(
            'a place without one shows none',
            (await byTest('place-row')
                .filter({ hasText: WITHOUT })
                .locator('[data-test="place-row-photo"]')
                .count()) === 0,
        );
        check(
            'too far out, no photo pins pile up on the map',
            (await byTest('photo-pin').count()) === 0,
        );

        // ------------------------------------------- its card, and the map
        await row.click();
        await soon('opened, its card shows the photo across the top', () =>
            loaded(byTest('place-photo')),
        );
        await soon('close in, its photo is a pin over its dot', () =>
            loaded(byTest('photo-pin').locator('img')),
        );
        await page.screenshot({ path: `/tmp/zyrenn-e2e/maps-photos-card.png` });

        await byTest('place-photo').click();
        const viewer = page.locator('[role="dialog"][aria-modal="true"]');
        await soon('clicked, the photo opens larger in the viewer', () =>
            viewer.locator('img').first().isVisible(),
        );
        await page.keyboard.press('Escape');
        await soon(
            'and Escape puts it away',
            async () => !(await viewer.isVisible()),
        );

        // ------------------------------------------------ the switch
        await byTest('place-card')
            .getByRole('button', { name: 'Close', exact: true })
            .click();
        const toggle = byTest('photos-on-map').getByRole('switch');
        await toggle.click();
        await soon(
            'switched off, the photo pins leave the map',
            async () => (await byTest('photo-pin').count()) === 0,
        );
        await toggle.click();
        await soon(
            'switched on, they come back',
            async () => (await byTest('photo-pin').count()) === 1,
        );

        // --------------------------------------- added, then taken off
        await byTest('place-row').filter({ hasText: WITHOUT }).click();
        await byTest('add-photo').click();
        await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
            name: `added-${RUN}.png`,
            mimeType: 'image/png',
            buffer: PNG,
        });
        await soon(
            'a photo chosen on the computer is uploaded and kept on the place',
            () => photoOf(WITHOUT).startsWith('/drive/files/'),
            () => photoOf(WITHOUT),
            { timeout: 15000 },
        );
        await soon('and shows across the top of its card', () =>
            loaded(byTest('place-photo')),
        );
        await byTest('remove-photo').click();
        await soon(
            'taken off, the place has none',
            () => photoOf(WITHOUT) === 'none',
            () => photoOf(WITHOUT),
        );
        check(
            'and its card offers to add one again',
            await byTest('add-photo').isVisible(),
        );

        // ------------------------------------------------------ a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, `${base}/maps#map=15/13.7468/100.4927`);
        await byTest(`list-${LIST}`).click();
        await byTest('place-row').filter({ hasText: WITH }).click();
        await soon('on a phone, the card’s photo fits the screen', async () => {
            const box = await byTest('place-photo').boundingBox();

            return (
                box && box.width > 200 && box.x >= 0 && box.x + box.width <= 390
            );
        });
        await page.screenshot({
            path: `/tmp/zyrenn-e2e/maps-photos-phone.png`,
        });
        await page.setViewportSize({ width: 1500, height: 950 });

        // ----------------------------------------- a project's viewer
        const project = tinker(
            `$u = ${user}; $p = App\\Models\\Project::start($u, '${PROJECT}'); $p->members()->attach(App\\Models\\User::where('email', '${MEMBER}')->firstOrFail(), ['role' => 'viewer']); ${placeIn('$p', WITH, picture('$p'))} echo $p->getRouteKey();`,
        );
        const { context, page: viewerPage } = await signIn(
            browser,
            base,
            MEMBER,
        );
        afterwards(() => context.close());
        const theirs = (id) => viewerPage.locator(`[data-test="${id}"]`);

        await open(
            viewerPage,
            `${base}/p/${project}/maps#map=15/13.7468/100.4927`,
        );
        await theirs(`list-${LIST}`).click();
        await theirs('place-row').filter({ hasText: WITH }).click();
        await soon('a project’s viewer sees its places’ photos', () =>
            theirs('place-photo')
                .evaluate((img) => img.complete && img.naturalWidth > 0)
                .catch(() => false),
        );
        check(
            'and has nothing to change or take them off with',
            (await theirs('change-photo').count()) +
                (await theirs('remove-photo').count()) +
                (await theirs('add-photo').count()) ===
                0,
        );
    },
    { canvas: false },
);
