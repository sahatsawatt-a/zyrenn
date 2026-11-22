// The Lab's Videos tab (#185): one's downloads as they go -- how far, how
// fast, in the Drive once done, what went wrong -- stopped and taken off the
// list from there, and a link that isn't on the public internet refused.
//
// Nothing here reaches the internet: the downloads are made behind the scenes
// in each state (the downloader itself, docker/video, is LabVideoTest's, faked).
// Needs VIDEO_URL set, as the tab shows nothing to work with without it.
import { runBoard, tinker } from './harness.mjs';

const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';
const stamp = Date.now();
const test = (page, name) => page.locator(`[data-test="${name}"]`);

// Three downloads of the suite's own: on its way, done (a small file kept in
// the Drive's Downloads), and failed
const made = JSON.parse(
    tinker(`
        $u = App\\Models\\User::where('email', '${EMAIL}')->firstOrFail();
        $make = function (array $a) use ($u) { $d = new App\\Models\\Lab\\VideoDownload($a); $d->user()->associate($u); $d->save(); return $d; };
        $temp = tempnam(sys_get_temp_dir(), 'e2e'); file_put_contents($temp, str_repeat('v', 2048));
        $folder = App\\Support\\Folders::ensure($u->driveFolders(), 'Downloads', $u);
        $file = App\\Models\\Drive\\DriveFile::keep($temp, 'Done ${stamp}.mp4', $u, $folder, $u);
        $going = $make(['url' => 'https://www.youtube.com/watch?v=going', 'quality' => '720', 'title' => 'Going ${stamp}', 'status' => 'downloading', 'percent' => 40, 'progress' => ['stage' => 'video', 'speed' => 2500000, 'eta' => 75]]);
        $done = $make(['url' => 'https://www.youtube.com/watch?v=done', 'quality' => 'best', 'title' => 'Done ${stamp}', 'status' => 'done', 'percent' => 100, 'drive_file_id' => $file->id]);
        $failed = $make(['url' => 'https://www.youtube.com/watch?v=failed', 'quality' => 'audio', 'title' => 'Failed ${stamp}', 'status' => 'failed', 'error' => 'Video unavailable']);
        echo json_encode(['going' => $going->ref_id, 'done' => $done->ref_id, 'failed' => $failed->ref_id, 'file' => $file->id, 'folder' => $folder->ref_id]);
    `),
);

await runBoard(
    '/lab?tab=videos',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;

        afterwards(() =>
            tinker(`
                App\\Models\\Lab\\VideoDownload::whereIn('ref_id', ['${made.going}', '${made.done}', '${made.failed}'])->delete();
                $f = App\\Models\\Drive\\DriveFile::withTrashed()->find(${made.file}); $f?->forceDelete(); echo 'ok';
            `),
        );

        const row = (title) =>
            test(page, 'lab-video-row').filter({ hasText: title });
        const state = async (title) =>
            (
                await row(title)
                    .locator('[data-test="lab-video-state"]')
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
                    .locator('[data-test="lab-video-open"]')
                    .getAttribute('href')
            )?.endsWith(`folder=${made.folder}`),
        );
        check(
            'a failed one says why',
            (await state(`Failed ${stamp}`)).includes('Video unavailable'),
            await state(`Failed ${stamp}`),
        );

        await row(`Going ${stamp}`)
            .locator('[data-test="lab-video-stop"]')
            .click();
        await soon(
            'stopped, it says so and can only be taken off the list',
            async () =>
                (await state(`Going ${stamp}`)).includes('Stopped') &&
                (await row(`Going ${stamp}`)
                    .locator('[data-test="lab-video-forget"]')
                    .count()) === 1,
            () => state(`Going ${stamp}`),
        );

        await row(`Failed ${stamp}`)
            .locator('[data-test="lab-video-forget"]')
            .click();
        await soon(
            'taken off the list, it is gone from it',
            async () => (await row(`Failed ${stamp}`).count()) === 0,
        );
        check(
            'and from the app, the Drive file of another kept',
            tinker(
                `echo App\\Models\\Lab\\VideoDownload::where('ref_id', '${made.failed}')->exists() ? 'there' : 'gone', ' ', App\\Models\\Drive\\DriveFile::find(${made.file}) ? 'kept' : 'lost';`,
            ) === 'gone kept',
        );

        await test(page, 'lab-video-link').fill('http://10.0.0.5/video.mp4');
        await test(page, 'lab-video-look').click();
        await soon(
            'a link off the public internet is refused, plainly',
            async () =>
                (await test(page, 'lab-video-problem').count()) === 1 &&
                (await test(page, 'lab-video-problem').innerText()).includes(
                    'not on the public internet',
                ),
        );

        // Refused on purpose: the link off the public internet
        ctx.problems.splice(
            0,
            ctx.problems.length,
            ...ctx.problems.filter(
                (problem) =>
                    !/status of 422 .*\/lab\/videos\/look/.test(problem),
            ),
        );
    },
    { canvas: false },
);
