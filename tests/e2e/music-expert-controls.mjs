// The expert controls on the page: what a tap changes, a Scala file, cutting and
// comping takes, and all of it fitting a phone.
import { writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { KEPT, SHOTS, open, runBoard, tinker } from './harness.mjs';
import { deleteSong, keptSong, seedSong } from './music-measure.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Expert controls ${RUN}`;
const email = process.env.E2E_EMAIL ?? 'test@example.com';
const SCALA = join(KEPT, `tuning-${RUN}.scl`);
writeFileSync(
    SCALA,
    '! made up\nA made-up tuning\n 3\n!\n 400.0\n 3/2\n 2/1\n',
);
const TONE = join(KEPT, `controls-${RUN}.wav`);
execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=8',
    '-ac',
    '2',
    TONE,
]);
execFileSync('docker', ['cp', TONE, `zyrenn-app-1:/tmp/controls-${RUN}.wav`]);
const file = tinker(
    `$u = App\\Models\\User::where('email', '${email}')->firstOrFail(); $f = App\\Models\\Drive\\DriveFile::keep('/tmp/controls-${RUN}.wav', '${TITLE}.wav', $u, null, $u); echo $f->ref_id;`,
);
process.on('exit', () => {
    rmSync(SCALA, { force: true });
    rmSync(TONE, { force: true });
});

const take = (id, over = {}) => ({
    id,
    file,
    at: 0,
    offset: 0,
    length: 6,
    gain: 0,
    ...over,
});
const ref = seedSong(TITLE, {
    tempo: 120,
    beats: 4,
    bars: 4,
    metronome: false,
    tracks: [
        {
            id: 'k',
            name: 'Kit',
            kind: 'drums',
            instrument: 'kit',
            volume: 0,
            notes: [{ p: 36, t: 0, d: 0.25, v: 0.8 }],
        },
        {
            id: 'n',
            name: 'Keys',
            kind: 'notes',
            instrument: 'synth',
            volume: 0,
            notes: [{ p: 60, t: 0, d: 1, v: 0.8 }],
        },
        {
            id: 'v',
            name: 'Voice',
            kind: 'audio',
            instrument: 'audio',
            volume: 0,
            takes: [take('one'), take('two')],
        },
    ],
});

const failed = await runBoard(
    '/songs',
    async ({ page, check, soon, afterwards }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        afterwards(() => deleteSong(ref));
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('name', '${TITLE}.wav')->get()->each->forceDelete(); echo 'ok';`,
            ),
        );
        const kept = (test) =>
            soon(
                test.name,
                async () => test.ok(keptSong(ref)),
                () => JSON.stringify(test.show?.(keptSong(ref)) ?? ''),
                { timeout: 15000 },
            );
        const pick = (name) =>
            page
                .locator('[data-test="music-track"]', { hasText: name })
                .locator('[data-test="music-track-pick"]')
                .click();

        await open(page, `${base}/songs/${ref}`);
        await byTest('music-level-full').click();
        await page.waitForTimeout(300);

        // ---- What a tap changes, on a drum step ----
        await pick('Kit');
        await byTest('music-tap-does').waitFor();
        const step = page
            .locator('[data-chance], [aria-pressed="true"]')
            .first();
        await byTest('music-tap-does').click();
        await page.getByRole('option', { name: 'Change chance' }).click();
        await step.click();
        await kept({
            name: 'tapping a drum step in chance mode lowers its chance',
            ok: (song) => song.tracks[0].notes[0].chance === 0.75,
            show: (song) => song.tracks[0].notes[0],
        });
        check(
            'and the hit is still there',
            keptSong(ref).tracks[0].notes.length === 1,
        );

        // ---- And on a note ----
        await pick('Keys');
        await byTest('music-tap-does').click();
        await page
            .getByRole('option', { name: 'Change how it’s played' })
            .click();
        await page
            .locator('[data-test="music-note"]')
            .first()
            .click({ position: { x: 3, y: 3 } });
        await kept({
            name: 'tapping a note in that mode makes it staccato',
            ok: (song) => song.tracks[1].notes[0].art === 'staccato',
            show: (song) => song.tracks[1].notes[0],
        });
        check('and it isn’t moved', keptSong(ref).tracks[1].notes[0].t === 0);

        // ---- Cutting and comping takes ----
        await pick('Voice');
        // Two overlap: the one on top is the one a press reaches
        await page
            .locator('[data-test="music-take"]')
            .last()
            .click({ position: { x: 20, y: 10 } });
        await byTest('music-take-picked').waitFor();
        await byTest('music-take-only').click();
        await kept({
            name: '"Use this one" mutes what overlaps it',
            ok: (song) =>
                song.tracks[2].takes.filter((one) => one.mute).length === 1,
            show: (song) => song.tracks[2].takes,
        });
        await byTest('music-take-mute').click();
        await kept({
            name: 'and a take can be muted by itself',
            ok: (song) => song.tracks[2].takes.every((one) => one.mute),
        });
        await byTest('music-take-mute').click();
        // At the song's start there is nothing to cut: it says so
        await byTest('music-take-split').click();
        await page.getByText('inside the take').first().waitFor();
        check('splitting at its very start says where to put the song', true);

        // ---- A tuning from a file ----
        await byTest('music-level-studio').click();
        await byTest('music-view-mixer').click();
        await byTest('music-master-open').click();
        await byTest('music-tuning').waitFor();
        await byTest('music-tuning-file').setInputFiles(SCALA);
        await kept({
            name: 'a Scala file is read and kept',
            ok: (song) =>
                song.tuning?.name === 'A made-up tuning' &&
                song.tuning.cents.length === 3,
            show: (song) => song.tuning,
        });
        await page.waitForTimeout(500);
        await byTest('music-side-panel')
            .locator('[data-test="music-tuning"]')
            .scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/music-tuning.png` });

        // ---- Every control of a track ----
        await page.locator('[data-test="music-channel-open"]').nth(1).click();
        await byTest('music-track-expert').waitFor();
        await byTest('music-filter').click();
        await byTest('music-filter-freq').waitFor();
        await byTest('music-groove').click();
        await byTest('music-own-eq').click();
        await byTest('music-own-comp').click();
        await page.waitForTimeout(400);
        await byTest('music-track-expert').scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/music-track-expert.png` });

        // ---- A phone ----
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(600);
        await page
            .locator('[data-test="music-channel-settings"]')
            .nth(1)
            .click();
        await byTest('music-track-expert').waitFor();
        const box = await byTest('music-track-expert').evaluate((el) => ({
            scroll: el.scrollWidth,
            client: el.clientWidth,
            right: el.getBoundingClientRect().right,
            inner: innerWidth,
        }));
        check(
            'on a phone it all fits',
            box.scroll <= box.client && box.right <= box.inner,
            JSON.stringify(box),
        );
        await byTest('music-filter').scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
        await page.screenshot({
            path: `${SHOTS}/music-track-expert-phone.png`,
        });
    },
    {
        width: 1400,
        height: 900,
        canvas: false,
        args: ['--disable-audio-output'],
    },
);
process.exit(failed ? 1 : 0);
