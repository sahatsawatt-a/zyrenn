// A demo run's films joined into one video from its page: the button, the
// making followed, the joined file linked -- and the made video measured: an
// opening card, a card and a film for each check, fitted whole at 1280×720.
// The run is made behind the scenes for E2E_EMAIL from two films of theirs:
// "Garden walk.mkv" (4 s, left as it is) and a 6 s clip put in for the run.
// The suite, the clip and the joined video are taken away again.
import { execFileSync } from 'node:child_process';
import { clip, open, runBoard, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const email = process.env.E2E_EMAIL ?? 'test@example.com';
const me = `App\\Models\\User::where('email', '${email}')->first()`;
const APP = process.env.E2E_APP_CONTAINER ?? 'zyrenn-app-1';
const title = `Join ${RUN}`;

await runBoard(
    '/checks',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const test = (name) => page.locator(`[data-test="${name}"]`);
        const lastFile = tinker(`echo ${me}->driveFiles()->max('id') ?? 0;`);
        afterwards(() =>
            tinker(
                `${me}->driveFiles()->where('id', '>', ${Number(lastFile)})->get()->each->forceDelete(); App\\Models\\Browser\\BrowserSuite::where('title', '${title}')->get()->each->delete(); echo 'ok';`,
            ),
        );

        const inside = `/tmp/film-join-${process.pid}.mp4`;
        execFileSync('docker', ['cp', clip(), `${APP}:${inside}`]);
        afterwards(() =>
            execFileSync('docker', ['exec', APP, 'rm', '-f', inside]),
        );
        const made = JSON.parse(
            tinker(
                `$u = ${me};
                 $walk = App\\Models\\Drive\\DriveFile::where('user_id', $u->id)->where('name', 'Garden walk.mkv')->firstOrFail();
                 $clip = App\\Models\\Drive\\DriveFile::store(new Illuminate\\Http\\UploadedFile('${inside}', 'join-clip-${RUN}.mp4', 'video/mp4', null, true), $u, null, $u);
                 $s = (new App\\Models\\Browser\\BrowserSuite(['title' => '${title}', 'checks' => []]))->ownedBy($u, $u);
                 $s->take(['checks' => [['title' => 'Walk', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]], ['title' => 'Clip', 'steps' => [['do' => 'open', 'url' => 'https://example.com/']]]]])->save();
                 $film = fn ($f) => ['name' => $f->name, 'url' => $f->url(), 'ref_id' => $f->ref_id];
                 $r = App\\Models\\Browser\\BrowserRun::create(['suite_id' => $s->id, 'created_by' => $u->id, 'state' => 'passed', 'started_at' => now(), 'ended_at' => now(),
                     'settings' => App\\Support\\Browser\\SuiteRun::settings('steady', captions: true, record: true),
                     'results' => [
                         ['id' => $s->checks[0]['id'], 'title' => 'Walk', 'ok' => true, 'took' => 4000, 'planned' => 1, 'refused' => [], 'steps' => [['ok' => true, 'took' => 10, 'say' => 'Open']], 'video' => $film($walk)],
                         ['id' => $s->checks[1]['id'], 'title' => 'Clip', 'ok' => true, 'took' => 4000, 'planned' => 1, 'refused' => [], 'steps' => [['ok' => true, 'took' => 10, 'say' => 'Open']], 'video' => $film($clip)],
                     ]]);
                 $media = fn ($f) => App\\Support\\Media\\Media::probe($f)['duration'];
                 echo json_encode(['suite' => $s->ref_id, 'run' => $r->ref_id, 'walk' => $media($walk), 'clip' => $media($clip)]);`.replace(
                    /\n\s*/g,
                    ' ',
                ),
            ),
        );

        // ------------------------------------------- the run, opened
        await open(page, `${new URL(page.url()).origin}/checks`);
        await page
            .locator('[data-test="suite-row"]', { hasText: title })
            .click();
        const row = page.locator(
            `[data-test="run-row"][data-run="${made.run}"]`,
        );
        await soon('the run is there under its runs', async () => {
            if (!(await row.isVisible())) {
                await page
                    .getByRole('tab', { name: /Runs/ })
                    .click({ timeout: 2000 })
                    .catch(() => {});
            }

            return row.isVisible();
        });
        await soon('opened, it is the run shown', async () => {
            await row.click({ timeout: 2000 }).catch(() => {});

            return (
                (await page
                    .locator('[data-test="check-run"]')
                    .getAttribute('data-run')
                    .catch(() => null)) === made.run
            );
        });

        // ------------------------------------------- joined
        await test('film-join-start').click();
        await soon(
            'joining says it is under way',
            async () =>
                (await test('film-join-making').count()) === 1 ||
                (await test('film-join-made').count()) === 1,
        );
        const link = await until(
            async () =>
                (await test('film-join-made').count())
                    ? test('film-join-made').getAttribute('href')
                    : null,
            { timeout: 120000, every: 500 },
        );
        check(
            'made, its video is linked on the run',
            !!link,
            `${link} ${await test('film-join-error')
                .innerText()
                .catch(() => '')}`,
        );

        const joined = JSON.parse(
            tinker(
                `$f = App\\Models\\Drive\\DriveFile::where('ref_id', '${String(link).split('/').pop()}')->first(); $p = App\\Support\\Media\\Media::probe($f); echo json_encode(['name' => $f->name, 'duration' => $p['duration'], 'width' => $p['width'], 'height' => $p['height'], 'cards' => count(array_column($f->edit['pieces'], 'card')), 'fit' => $f->edit['frame']['fit'] ?? null]);`,
            ),
        );
        const expected = 2.5 + 1.5 + made.walk + 1.5 + made.clip;
        check(
            'the joined video: an opening card, a card and a film per check, fitted whole at 1280×720',
            joined.width === 1280 &&
                joined.height === 720 &&
                joined.cards === 3 &&
                joined.fit === 'contain' &&
                Math.abs(joined.duration - expected) < 0.3,
            `${JSON.stringify(joined)} (expected ${expected.toFixed(2)} s)`,
        );
        check(
            'named for the suite',
            joined.name === `${title} (joined).mp4`,
            joined.name,
        );
    },
    { canvas: false },
);
