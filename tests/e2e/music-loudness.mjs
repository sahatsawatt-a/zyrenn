// The master chain and loudness readings, checked from outside: the app's figures
// against ffmpeg's EBU R128 meter on what it exports, and the chain's ceiling on
// real output. With it off, a song exports exactly as before.
import { SHOTS, open, removeAt, runBoard, tinker } from './harness.mjs';
import { exporter, ffmpegLoudness, seedSong } from './music-measure.mjs';

const RUN = Date.now().toString().slice(-6);
const notes = (p, every, v = 0.8, d = 0.9) =>
    Array.from({ length: Math.floor(48 / every) }, (_, at) => ({
        p: p + (at % 3) * 2,
        t: at * every,
        d,
        v,
    }));
const SONG = {
    tempo: 120,
    beats: 4,
    bars: 12,
    metronome: false,
    tracks: [
        {
            id: 'a',
            name: 'Piano',
            kind: 'notes',
            instrument: 'piano',
            volume: 0,
            notes: notes(60, 1),
        },
        {
            id: 'b',
            name: 'Bass',
            kind: 'notes',
            instrument: 'ebass',
            volume: -3,
            notes: notes(36, 2, 0.8, 1.8),
        },
    ],
};
const ref = seedSong(`Loudness ${RUN}`, SONG);
const song = (php) =>
    tinker(
        `$s = App\\Models\\Music\\Song::where('ref_id', '${ref}')->firstOrFail(); ${php}`,
    );

const failed = await runBoard(
    '/songs',
    async ({ page, check, soon, afterwards }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        afterwards(() => removeAt(page, `/songs/${ref}`));

        const exported = exporter({
            page,
            soon,
            title: `Loudness ${RUN}`,
            run: RUN,
            afterwards,
        });

        await open(page, `${base}/songs/${ref}`);
        await byTest('music-level-studio').click();

        const plain = await exported('plain');
        const plainReading = ffmpegLoudness(plain);
        check(
            'ffmpeg can read the export',
            Number.isFinite(plainReading.integrated),
            JSON.stringify(plainReading),
        );

        // ---- The sound check's figures against ffmpeg's ----
        await byTest('music-view-check').click();
        await byTest('music-check-run').click();
        await byTest('music-check-notes').waitFor({ timeout: 120000 });
        const checked = JSON.parse(
            await (async () => {
                await page.waitForTimeout(1500);

                return song(`echo json_encode($s->content['check'] ?? null);`);
            })(),
        );
        check(
            'the sound check’s LUFS matches ffmpeg’s within 0.5 LU',
            checked && Math.abs(checked.lufs - plainReading.integrated) <= 0.5,
            `app ${checked?.lufs} ffmpeg ${plainReading.integrated}`,
        );
        check(
            'its loudness range matches within 1 LU',
            checked && Math.abs(checked.range - plainReading.range) <= 1,
            `app ${checked?.range} ffmpeg ${plainReading.range}`,
        );
        check(
            'its true peak matches within 0.5 dB',
            checked &&
                Math.abs(checked.truePeak - plainReading.truePeak) <= 0.5,
            `app ${checked?.truePeak} ffmpeg ${plainReading.truePeak}`,
        );
        check(
            'and it says so',
            /LUFS/.test(await byTest('music-check-summary').innerText()),
            await byTest('music-check-summary').innerText(),
        );

        // ---- The live readings, playing it ----
        await byTest('music-view-mixer').click();
        await byTest('music-master-open').click();
        await byTest('music-loudness').waitFor();
        await byTest('music-play').click();
        await soon(
            'the readings move as it plays',
            async () =>
                /-?\d+\.\d LUFS/.test(
                    await byTest('music-loudness-i').innerText(),
                ),
            () => byTest('music-loudness-i').innerText(),
            { timeout: 15000 },
        );
        await page.waitForTimeout(10000);
        const live = Number.parseFloat(
            await byTest('music-loudness-i').innerText(),
        );
        check(
            'live, it reads near what ffmpeg reads of the export',
            Math.abs(live - plainReading.integrated) <= 2,
            `live ${live} ffmpeg ${plainReading.integrated}`,
        );
        check(
            'and says how it stands against the target',
            /LU (over|under) Spotify/.test(
                await byTest('music-loudness-against').innerText(),
            ),
        );
        await byTest('music-play')
            .click()
            .catch(() => {});

        // ---- The limiter: pushed hard, on real output ----
        const slide = (test, value) =>
            byTest(test).evaluate((slider, to) => {
                slider.value = String(to);
                slider.dispatchEvent(new Event('input', { bubbles: true }));
                slider.dispatchEvent(new Event('change', { bubbles: true }));
            }, value);

        await byTest('music-master-limit').click();
        await byTest('music-master-limit-taken').waitFor();
        await slide('music-master-limit-gain', 18);

        // Live: the limiter really is in what is heard
        await byTest('music-play').click();
        await soon(
            'live, the limiter pushed hard says what it takes off',
            async () =>
                Number.parseFloat(
                    (
                        await byTest('music-master-limit-taken').innerText()
                    ).replace('Taking off ', ''),
                ) > 3,
            () => byTest('music-master-limit-taken').innerText(),
            { timeout: 20000 },
        );
        await page.waitForTimeout(6000);
        const liveTop = Number.parseFloat(
            await byTest('music-loudness-tp').innerText(),
        );
        check(
            'and what reaches the speakers keeps within -1 dBTP, from a ceiling of -1.5',
            liveTop <= -1,
            `${liveTop} dBTP`,
        );
        const liveLoud = Number.parseFloat(
            await byTest('music-loudness-s').innerText(),
        );
        check(
            'and is much louder than without it',
            liveLoud > plainReading.integrated + 6,
            `${plainReading.integrated} → ${liveLoud}`,
        );
        await byTest('music-side-panel')
            .locator('[data-test="music-master-chain"]')
            .scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${SHOTS}/music-master-wide.png` });
        await byTest('music-play').click();

        // On the export too, under a lower ceiling
        await slide('music-master-limit-ceiling', -3);
        const limited = ffmpegLoudness(await exported('limited'));
        check(
            'the export is much louder too',
            limited.integrated > plainReading.integrated + 6,
            `${plainReading.integrated} → ${limited.integrated}`,
        );
        check(
            'and its true peak stays at the ceiling of -3 dB, as ffmpeg measures it',
            limited.truePeak <= -2.3,
            `${limited.truePeak} dBTP`,
        );

        // ---- Off again: the song it was ----
        // Every part open at phone width: names, and nothing wider than the screen
        await byTest('music-master-eq').click();
        await byTest('music-master-comp').click();
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(600);
        check(
            'on a phone nothing goes wider than the screen',
            await page.evaluate(
                () =>
                    document.documentElement.scrollWidth <=
                    document.documentElement.clientWidth,
            ),
        );
        await page.screenshot({
            path: `${SHOTS}/music-master-phone.png`,
            fullPage: true,
        });
        await page.setViewportSize({ width: 1280, height: 900 });
        await byTest('music-master-eq').click();
        await byTest('music-master-comp').click();
        await byTest('music-master-limit').click();
        const offReading = ffmpegLoudness(await exported('off'));
        check(
            'switched off, it reads as it did before, in loudness and peak',
            Math.abs(offReading.integrated - plainReading.integrated) <= 0.1 &&
                Math.abs(offReading.truePeak - plainReading.truePeak) <= 0.1,
            JSON.stringify([plainReading, offReading]),
        );
    },
    {
        width: 1280,
        height: 900,
        canvas: false,
        args: ['--disable-audio-output'],
    },
);
process.exit(failed ? 1 : 0);
