// A saved place's own photo (#186): a thumbnail on its row, a round photo pin
// over its dot once close in (switched off and on from the list), across the
// top of its card and larger when clicked; added from the computer with the
// picker and taken off again. On a phone the card's photo fits. A project's
// viewer sees the photos and has nothing to change them with. A place has
// several photos: arrows between them, one made the cover. Lists named with a
// shared prefix ("IG …: Cafés") fold under it, shown and hidden together.
// A place has videos too, after its photos: a YouTube link in YouTube's
// player (answered here, nothing reaches YouTube), a Drive video in the app's.
// Makes its own lists, places, pictures and project, and takes them away again.
import { noYouTube, open, runBoard, signIn, tinker } from './harness.mjs';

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
    `$l = App\\Models\\Map\\PlaceList::firstOrNew(['name' => '${LIST}', '${owner === user ? 'user_id' : 'project_id'}' => ${owner}->id]); if (! $l->exists) { $l->ownedBy(${owner}, ${user}); $l->fill(['color' => '#ef4444', 'icon' => 'bookmark', 'sort_order' => 99])->save(); } $x = (new App\\Models\\Map\\Place)->ownedBy(${owner}, ${user}); $x->list_id = $l->id; $x->fill(['name' => '${name}', 'kind' => 'place', 'lat' => 13.7468, 'lng' => 100.4927, 'photo' => ${photo}])->save();`;
const photoOf = (name) =>
    tinker(
        `echo App\\Models\\Map\\Place::where('name', '${name}')->value('photo') ?? 'none';`,
    );
const photoCount = (name) =>
    Number(
        tinker(
            `echo count(App\\Models\\Map\\Place::where('name', '${name}')->first()->photos ?? []);`,
        ),
    );
// Its videos, one a line
const videosOf = (name) =>
    tinker(
        `echo implode(",", App\\Models\\Map\\Place::where('name', '${name}')->first()->videos ?? []);`,
    );
// An id of the right shape that no test needs to exist
const CLIP = `zzzzz${RUN}`;
const GROUP = `IG ${RUN}`;

// One white-and-red PNG, 2x2, sent as though chosen on the computer
const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==',
    'base64',
);

await runBoard(
    '/maps',
    async ({ page, browser, check, soon, afterwards }) => {
        await noYouTube(page);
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

        // The last place opened comes back with the page: close it, back
        // to the lists
        const toLists = async () => {
            const card = byTest('place-card');
            await soon(
                'the page is up',
                async () =>
                    (await card.isVisible()) ||
                    (await byTest('places').isVisible()),
            );
            if (await card.isVisible()) {
                await card
                    .getByRole('button', { name: 'Close', exact: true })
                    .click();
            }
        };

        // An address of its own: from /maps to /maps#… is no reload, and the
        // map's style, asked for once, can be lost between them
        await open(
            page,
            `${base}/maps?photos-suite=${RUN}#map=12/13.7468/100.4927`,
        );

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
        const first = photoOf(WITHOUT);
        await byTest('add-more-photos').click();
        await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
            name: `second-${RUN}.png`,
            mimeType: 'image/png',
            buffer: PNG,
        });
        await soon(
            'another one is added after it',
            () => photoCount(WITHOUT) === 2,
            () => String(photoCount(WITHOUT)),
            { timeout: 15000 },
        );
        await soon(
            'the card shows the new one, second of two',
            async () =>
                (await byTest('photo-count').innerText()).replace(/\s/g, '') ===
                '2/2',
        );
        await byTest('cover-photo').click();
        await soon(
            'made the cover, it is the one the map and the list draw',
            () => photoOf(WITHOUT) !== first && photoOf(WITHOUT) !== 'none',
            () => photoOf(WITHOUT),
        );
        await byTest('photo-next').click();
        await soon(
            'the arrows go round to the other',
            async () =>
                (await byTest('photo-count').innerText()).replace(/\s/g, '') ===
                '2/2',
        );
        await byTest('remove-photo').click();
        await soon(
            'one taken off, one is left',
            () => photoCount(WITHOUT) === 1,
            () => String(photoCount(WITHOUT)),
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

        // ------------------------------------------------------ videos
        await byTest('add-photo').click();
        await page.getByRole('button', { name: 'Link', exact: true }).click();
        await page
            .getByPlaceholder('https://example.com/picture.png')
            .fill(`https://youtu.be/${CLIP}`);
        await byTest('picker-youtube').waitFor();
        await page.getByRole('button', { name: /^Insert/ }).click();
        await soon(
            'a YouTube link is kept as one of the place’s videos',
            () => videosOf(WITHOUT) === `https://youtu.be/${CLIP}`,
            () => videosOf(WITHOUT),
        );
        await soon(
            'and plays across the top of its card in YouTube’s player',
            async () =>
                (
                    (await byTest('place-youtube').getAttribute('src')) ?? ''
                ).includes(`youtube-nocookie.com/embed/${CLIP}?`),
        );
        check(
            'a video is no cover: the map and the list still draw no photo',
            photoOf(WITHOUT) === 'none',
        );
        await byTest('add-more-photos').click();
        await page.locator('[role="dialog"] input[type="file"]').setInputFiles({
            name: `before-${RUN}.png`,
            mimeType: 'image/png',
            buffer: PNG,
        });
        await soon(
            'a photo added goes before the videos, and is shown',
            async () =>
                photoCount(WITHOUT) === 1 &&
                (await loaded(byTest('place-photo'))) &&
                (await byTest('photo-count').innerText()).replace(/\s/g, '') ===
                    '1/2',
            () => String(photoCount(WITHOUT)),
            { timeout: 15000 },
        );
        await byTest('photo-next').click();
        await soon(
            'the arrows go on to the video',
            async () =>
                (await byTest('place-youtube').isVisible()) &&
                (await byTest('cover-photo').count()) === 0,
        );
        await byTest('remove-photo').click();
        await soon(
            'taken off, the video goes and the photo stays',
            () => videosOf(WITHOUT) === '' && photoCount(WITHOUT) === 1,
            () => `${videosOf(WITHOUT)} ${photoCount(WITHOUT)}`,
        );

        // A video in the Drive plays in the app's own player
        tinker(
            `$x = App\\Models\\Map\\Place::where('name', '${WITHOUT}')->first(); $x->videos = ['/drive/files/'.App\\Models\\Drive\\DriveFile::store(Illuminate\\Http\\UploadedFile::fake()->create('clip-${RUN}.mp4', 20, 'video/mp4'), ${user}, null, ${user})->ref_id]; $x->save(); echo 'ok';`,
        );
        await open(page, `${base}/maps#map=15/13.7468/100.4927`);
        await toLists();
        if (
            !(await byTest('place-row')
                .filter({ hasText: WITHOUT })
                .isVisible())
        ) {
            await byTest(`list-${LIST}`).click();
        }
        await byTest('place-row').filter({ hasText: WITHOUT }).click();
        await byTest('photo-next').click();
        await soon('a Drive video is played by the app’s player', async () =>
            /\/drive\/files\/\w+/.test(
                (await byTest('place-video').getAttribute('src')) ?? '',
            ),
        );
        await page.screenshot({
            path: `/tmp/zyrenn-e2e/maps-photos-video.png`,
        });
        await byTest('remove-photo').click();
        await byTest('remove-photo').click();
        await soon(
            'both taken off, the place has neither',
            () => videosOf(WITHOUT) === '' && photoOf(WITHOUT) === 'none',
            () => `${videosOf(WITHOUT)} ${photoOf(WITHOUT)}`,
        );

        // ------------------------------------- lists under a shared prefix
        tinker(
            `$u = ${user}; foreach (['Cafés', 'Shops'] as $i => $n) { $l = (new App\\Models\\Map\\PlaceList)->ownedBy($u, $u); $l->fill(['name' => '${GROUP}: '.$n, 'color' => '#22c55e', 'icon' => 'bookmark', 'sort_order' => 100 + $i])->save(); $p = (new App\\Models\\Map\\Place)->ownedBy($u, $u); $p->list_id = $l->id; $p->fill(['name' => '${GROUP} '.$n, 'kind' => 'place', 'lat' => 13.75, 'lng' => 100.49])->save(); } echo 'ok';`,
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Map\\PlaceList::where('name', 'like', '${GROUP}:%')->get()->each(function ($l) { $l->places()->delete(); $l->delete(); }); echo 'ok';`,
            ),
        );
        await open(page, `${base}/maps#map=12/13.7468/100.4927`);
        await toLists();
        await soon(
            'lists sharing a prefix are one folded row',
            async () =>
                (await byTest(`group-${GROUP}`).isVisible()) &&
                (await byTest(`list-${GROUP}: Cafés`).count()) === 0,
        );
        await byTest(`group-${GROUP}`).click();
        await soon(
            'opened, its lists go by the rest of their names',
            async () =>
                (await byTest(`list-${GROUP}: Cafés`).innerText()).startsWith(
                    'Cafés',
                ),
        );
        await byTest(`toggle-group-${GROUP}`).click();
        await soon(
            'one eye hides them all',
            async () =>
                (
                    await byTest(`toggle-${GROUP}: Cafés`).getAttribute(
                        'aria-label',
                    )
                )?.startsWith('Show') &&
                (
                    await byTest(`toggle-${GROUP}: Shops`).getAttribute(
                        'aria-label',
                    )
                )?.startsWith('Show'),
        );
        await byTest(`toggle-group-${GROUP}`).click();
        await soon('and shows them all again', async () =>
            (
                await byTest(`toggle-${GROUP}: Shops`).getAttribute(
                    'aria-label',
                )
            )?.startsWith('Hide'),
        );

        // ------------------------------------------------------ a phone
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, `${base}/maps#map=15/13.7468/100.4927`);
        await toLists();
        // open lists stay open, the page's way back to them
        if (
            !(await byTest('place-row').filter({ hasText: WITH }).isVisible())
        ) {
            await byTest(`list-${LIST}`).click();
        }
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
