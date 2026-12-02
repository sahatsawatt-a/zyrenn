// The Downloader app (#185, #199; the Lab's Videos tab before): one's
// downloads as they go -- how far, how fast, in the Drive once done (a post's
// photos in their own folder), what went wrong -- stopped and taken off the
// list from there; a post looked at shows its pieces, a video offers its
// cover picture; and a link that isn't on the public internet refused.
//
// Nothing here reaches the internet: the downloads are made behind the scenes
// in each state, and what a link holds is answered in the browser (the
// downloader itself, docker/video, is DownloadsTest's, faked). Needs VIDEO_URL
// set, as the page shows nothing to work with without it.
import { runBoard, tinker } from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const stamp = Date.now();
const test = (page, name) => page.locator(`[data-test="${name}"]`);

// Four downloads of the suite's own: on its way, done (a small file kept in
// the Drive's Downloads), a post done (three photos in a folder of its own),
// and failed
const made = JSON.parse(
    tinker(`
        $u = App\\Models\\User::where('email', '${EMAIL}')->firstOrFail();
        $make = function (array $a) use ($u) { $d = new App\\Models\\Downloads\\Download($a); $d->user()->associate($u); $d->save(); return $d; };
        $temp = tempnam(sys_get_temp_dir(), 'e2e'); file_put_contents($temp, str_repeat('v', 2048));
        $folder = App\\Support\\Folders::ensure($u->driveFolders(), 'Downloads', $u);
        $file = App\\Models\\Drive\\DriveFile::keep($temp, 'Done ${stamp}.mp4', $u, $folder, $u);
        $going = $make(['url' => 'https://www.youtube.com/watch?v=going', 'quality' => '720', 'title' => 'Going ${stamp}', 'status' => 'downloading', 'percent' => 40, 'progress' => ['stage' => 'video', 'speed' => 2500000, 'eta' => 75]]);
        $done = $make(['url' => 'https://www.youtube.com/watch?v=done', 'quality' => 'best', 'title' => 'Done ${stamp}', 'status' => 'done', 'percent' => 100, 'drive_file_id' => $file->id, 'drive_folder_id' => $folder->id, 'file_count' => 1, 'bytes' => 2048]);
        $postFolder = App\\Support\\Folders::ensure($u->driveFolders(), 'Downloads/Post ${stamp}', $u);
        $post = $make(['url' => 'https://www.instagram.com/p/post${stamp}/', 'quality' => 'post', 'title' => 'Post ${stamp}', 'status' => 'done', 'percent' => 100, 'drive_folder_id' => $postFolder->id, 'file_count' => 3, 'bytes' => 3 * 1024 * 1024]);
        $failed = $make(['url' => 'https://www.youtube.com/watch?v=failed', 'quality' => 'audio', 'title' => 'Failed ${stamp}', 'status' => 'failed', 'error' => 'Video unavailable']);
        echo json_encode(['going' => $going->ref_id, 'done' => $done->ref_id, 'post' => $post->ref_id, 'failed' => $failed->ref_id, 'file' => $file->id, 'folder' => $folder->ref_id, 'postFolder' => $postFolder->ref_id, 'postFolderId' => $postFolder->id]);
    `),
);

await runBoard(
    '/downloads',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;

        afterwards(() =>
            tinker(`
                App\\Models\\Downloads\\Download::whereIn('ref_id', ['${made.going}', '${made.done}', '${made.post}', '${made.failed}'])->delete();
                $f = App\\Models\\Drive\\DriveFile::withTrashed()->find(${made.file}); $f?->forceDelete();
                App\\Models\\Drive\\DriveFolder::find(${made.postFolderId})?->delete(); echo 'ok';
            `),
        );

        const row = (title) =>
            test(page, 'download-row').filter({ hasText: title });
        const state = async (title) =>
            (
                await row(title)
                    .locator('[data-test="download-state"]')
                    .innerText()
            ).trim();

        await row(`Going ${stamp}`).waitFor();

        check(
            'one on its way says how far, how fast and how long is left',
            /40%.*2\.4 MB\/s.*1:15 left/.test(await state(`Going ${stamp}`)),
            await state(`Going ${stamp}`),
        );
        check(
            'a finished one says it is in the Drive, in Downloads',
            (await state(`Done ${stamp}`)).includes(
                'In your Drive, in Downloads',
            ),
            await state(`Done ${stamp}`),
        );
        check(
            'and opens the Drive at that folder',
            (
                await row(`Done ${stamp}`)
                    .locator('[data-test="download-open"]')
                    .getAttribute('href')
            )?.endsWith(`folder=${made.folder}`),
        );
        check(
            'a post says how many files it kept, in its own folder in Downloads',
            /In your Drive, in Downloads \/ Post \d+ · 3 files · 3\.0 MB/.test(
                await state(`Post ${stamp}`),
            ),
            await state(`Post ${stamp}`),
        );
        check(
            'and opens the Drive at the post’s folder',
            (
                await row(`Post ${stamp}`)
                    .locator('[data-test="download-open"]')
                    .getAttribute('href')
            )?.endsWith(`folder=${made.postFolder}`),
        );
        check(
            'a failed one says why',
            (await state(`Failed ${stamp}`)).includes('Video unavailable'),
            await state(`Failed ${stamp}`),
        );

        await row(`Going ${stamp}`)
            .locator('[data-test="download-stop"]')
            .click();
        await soon(
            'stopped, it says so and can only be taken off the list',
            async () =>
                (await state(`Going ${stamp}`)).includes('Stopped') &&
                (await row(`Going ${stamp}`)
                    .locator('[data-test="download-forget"]')
                    .count()) === 1,
            () => state(`Going ${stamp}`),
        );

        await row(`Failed ${stamp}`)
            .locator('[data-test="download-forget"]')
            .click();
        await soon(
            'taken off the list, it is gone from it',
            async () => (await row(`Failed ${stamp}`).count()) === 0,
        );
        check(
            'and from the app, the Drive file of another kept',
            tinker(
                `echo App\\Models\\Downloads\\Download::where('ref_id', '${made.failed}')->exists() ? 'there' : 'gone', ' ', App\\Models\\Drive\\DriveFile::find(${made.file}) ? 'kept' : 'lost';`,
            ) === 'gone kept',
        );

        // What a link holds, answered here: a post of two photos and a video
        const answers = {
            post: {
                kind: 'post',
                title: `Look post ${stamp}`,
                uploader: 'Gina',
                duration: null,
                picture: null,
                site: 'Instagram',
                url: 'https://www.instagram.com/p/look/',
                heights: [],
                sizes: {},
                items: [
                    { kind: 'photo', picture: null },
                    { kind: 'photo', picture: null },
                    { kind: 'video', picture: null },
                ],
            },
            video: {
                kind: 'video',
                title: `Look reel ${stamp}`,
                uploader: 'Mai',
                duration: 42,
                picture: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
                site: 'Instagram',
                url: 'https://www.instagram.com/reel/look/',
                heights: [1080, 720],
                sizes: { 1080: 9000000, 720: 4000000, audio: 500000 },
            },
        };
        let answer = 'post';
        await page.route('**/downloads/look', (route) =>
            route.fulfill({ json: answers[answer] }),
        );
        const lookAt = async (url) => {
            await test(page, 'download-link').fill(url);
            await test(page, 'download-look').click();
            await test(page, 'download-look-result').waitFor();
        };

        await lookAt('https://www.instagram.com/p/look/');
        check(
            'a post looked at says what it holds',
            (await test(page, 'download-look-about').innerText()).includes(
                'Gina · 2 photos and 1 video · Instagram',
            ),
            await test(page, 'download-look-about').innerText(),
        );
        check(
            'shows each piece, and downloads them all with no quality to pick',
            (await test(page, 'download-pieces').locator('li').count()) === 3 &&
                (await test(page, 'download-quality').count()) === 0 &&
                (await test(page, 'download-start').innerText()).includes(
                    'Download all 3',
                ) &&
                (await test(page, 'download-cover').count()) === 0,
        );

        answer = 'video';
        await test(page, 'download-look').click();
        await soon(
            'a video offers its qualities and its cover picture',
            async () =>
                (await test(page, 'download-look-result').getAttribute(
                    'data-kind',
                )) === 'video' &&
                (await test(page, 'download-quality').count()) === 1 &&
                (await test(page, 'download-cover').count()) === 1,
        );
        await page.unroute('**/downloads/look');

        await test(page, 'download-link').fill('http://10.0.0.5/video.mp4');
        await test(page, 'download-look').click();
        await soon(
            'a link off the public internet is refused, plainly',
            async () =>
                (await test(page, 'download-problem').count()) === 1 &&
                (await test(page, 'download-problem').innerText()).includes(
                    'not on the public internet',
                ),
        );

        // Refused on purpose: the link off the public internet
        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) => !/status of 422 .*\/downloads\/look/.test(problem),
            ),
        );
    },
    { canvas: false },
);
