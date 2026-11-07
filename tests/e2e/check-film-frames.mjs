// A filmed run's film at a glance: folded under the film until opened, a
// picture every few seconds with the caption up then, a click playing the
// film from there, and on a phone the strip scrolling within the page. The
// run is made behind the scenes for E2E_EMAIL, filmed as a 4 s test video of
// theirs ("Garden walk.mkv", left as it is), its strip made by the real job
// (the media service draws the pictures); the suite and the strip are taken
// away again.
import { open, runBoard, SHOTS, tinker, until } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const email = process.env.E2E_EMAIL ?? 'test@example.com';
const user = `App\\Models\\User::where('email', '${email}')->first()`;
const title = `Frames ${RUN}`;
const NOTE = 'Calling a waiter: a short message says one is on the way.';

// The suite, and a run of it as a demo leaves one: its captioned step from
// 3 s to 3.9 s of the film, so the second picture (3.5 s) has the caption
const made = JSON.parse(
    tinker(
        `$u = ${user};
         $film = App\\Models\\Drive\\DriveFile::where('user_id', $u->id)->where('name', 'Garden walk.mkv')->firstOrFail();
         $s = (new App\\Models\\Browser\\BrowserSuite(['title' => '${title}', 'checks' => []]))->ownedBy($u, $u);
         $s->take(['checks' => [['title' => 'Call a waiter', 'steps' => [['do' => 'open', 'url' => 'https://example.com/'], ['do' => 'click', 'target' => 'Call a waiter', 'note' => '${NOTE}'], ['do' => 'see', 'target' => 'On the way']]]]])->save();
         $r = App\\Models\\Browser\\BrowserRun::create(['suite_id' => $s->id, 'created_by' => $u->id, 'state' => 'passed', 'started_at' => now(), 'ended_at' => now(),
             'settings' => App\\Support\\Browser\\SuiteRun::settings('steady', captions: true, record: true),
             'results' => [['id' => $s->checks[0]['id'], 'title' => 'Call a waiter', 'ok' => true, 'planned' => 3, 'refused' => [], 'took' => 4000,
                 'steps' => [['ok' => true, 'took' => 500, 'at' => 0, 'say' => 'Open'], ['ok' => true, 'took' => 900, 'at' => 3000, 'say' => 'Click'], ['ok' => true, 'took' => 20, 'at' => 3900, 'say' => 'See']],
                 'video' => ['name' => $film->name, 'url' => $film->url(), 'ref_id' => $film->ref_id]]]]);
         (new App\\Jobs\\MakeFilmFrames($r->id))->handle();
         echo json_encode(['suite' => $s->ref_id, 'run' => $r->ref_id, 'strip' => $r->refresh()->results[0]['frames']['ref_id'] ?? null]);`.replace(
            /\n\s*/g,
            ' ',
        ),
    ),
);

const cleanUp = () =>
    tinker(
        `App\\Models\\Browser\\BrowserSuite::where('ref_id', '${made.suite}')->first()?->delete(); App\\Models\\Drive\\DriveFile::where('ref_id', '${made.strip}')->first()?->forceDelete(); echo 'ok';`,
    );

/** The run, opened from its suite's runs. */
async function openRun({ page, soon }) {
    const test = (name) => page.locator(`[data-test="${name}"]`);

    await open(page, `${new URL(page.url()).origin}/checks`);
    await page.locator('[data-test="suite-row"]', { hasText: title }).click();
    await until(
        async () =>
            (await test('suite-title')
                .inputValue()
                .catch(() => '')) === title,
    );
    const row = page.locator(`[data-test="run-row"][data-run="${made.run}"]`);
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
    // A passed check starts shut: opened to its film
    const check = test('check-result').first();
    await check.locator('button').first().click();
    await test('check-video').first().waitFor();
}

await runBoard(
    '/checks',
    async (ctx) => {
        const { page, check, soon } = ctx;
        const test = (name) => page.locator(`[data-test="${name}"]`);

        check('the job made the strip', !!made.strip, JSON.stringify(made));
        await openRun(ctx);

        // ------------------------------------------- folded until opened
        check(
            'the frames are folded under the film',
            (await test('film-frames').count()) === 0 &&
                (await test('film-frames-open').innerText()).includes(
                    'The film at a glance',
                ),
        );
        await test('film-frames-open').click();
        const captions = test('film-frame-caption');
        await soon(
            'opened: a picture every few seconds, each with the caption up then',
            async () =>
                (await captions.count()) === 2 &&
                (await captions.nth(0).innerText()) === 'No caption' &&
                (await captions.nth(1).innerText()) === NOTE,
            async () => (await captions.allInnerTexts()).join(' | '),
        );
        // Each picture is its part of the one strip
        const shown = await test('film-frame-1')
            .locator('span')
            .first()
            .evaluate((el) => getComputedStyle(el).backgroundPosition);
        check(
            'the second picture is the strip’s second part',
            shown.startsWith('-160px'),
            shown,
        );
        // The strip itself: a picture two frames wide, loaded from the Drive
        const wide = await test('film-frame-1')
            .locator('span')
            .first()
            .evaluate(
                (el) =>
                    new Promise((done) => {
                        const strip = new Image();
                        strip.onload = () => done(strip.naturalWidth);
                        strip.onerror = () => done(0);
                        strip.src = getComputedStyle(el)
                            .backgroundImage.replace(/^url\("?/, '')
                            .replace(/"?\)$/, '');
                    }),
            );
        check(
            'the strip loads from the Drive, two pictures wide',
            wide === 480,
            `${wide}`,
        );
        await test('film-frames').scrollIntoViewIfNeeded();
        await page.screenshot({
            path: `${SHOTS}/film-frames.png`,
        });

        // ------------------------------------------- a click plays from there
        await test('film-frame-1').click();
        const at = () =>
            test('check-video')
                .first()
                .evaluate(
                    (el) =>
                        (el.tagName === 'VIDEO'
                            ? el
                            : el.querySelector('video')
                        )?.currentTime ?? -1,
                )
                .catch(() => -1);
        await soon(
            'a click plays the film from that picture',
            async () => (await at()) >= 3.4,
            async () => `${await at()}`,
        );
    },
    { canvas: false },
);

// The same on a phone: the strip scrolls within itself, the page doesn't
await runBoard(
    '/checks',
    async (ctx) => {
        const { page, check, afterwards } = ctx;
        afterwards(cleanUp);
        await openRun(ctx);
        await page.locator('[data-test="film-frames-open"]').click();
        await page.locator('[data-test="film-frames"]').waitFor();
        const wide = await page.evaluate(
            () => document.documentElement.scrollWidth,
        );
        check(
            'on a phone the page stays within the screen',
            wide <= 390,
            `${wide}`,
        );
    },
    { canvas: false, width: 390, height: 844 },
);
