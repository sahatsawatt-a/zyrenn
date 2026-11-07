// Hear yourself can feed back, and an input can go away. On a built-in microphone
// it asks first; what is heard comes up slowly under a ceiling; an input staying
// very loud turns it off; an input gone stops the take, keeping what it had, and
// nothing records on another microphone unasked.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { KEPT, open, removeAt, runBoard, tinker } from './harness.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Mic safety ${RUN}`;

// As loud as an input gets, on and on: what a howl looks like to the page
const LOUD = join(KEPT, `loud-${RUN}.wav`);
execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=1000:duration=60',
    '-af',
    'volume=9dB,alimiter=limit=0.95',
    '-ac',
    '1',
    LOUD,
]);
process.on('exit', () => rmSync(LOUD, { force: true }));

const failed = await runBoard(
    '/songs',
    async ({ page, check, soon, afterwards }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        const hearOn = async () =>
            (await byTest('music-hear-yourself').getAttribute(
                'aria-checked',
            )) === 'true';

        // The streams opened, to end one as unplugging does, and what is sent to the speakers
        await page.addInitScript(() => {
            window.__mics = [];
            const ask = navigator.mediaDevices.getUserMedia.bind(
                navigator.mediaDevices,
            );
            navigator.mediaDevices.getUserMedia = async (asked) => {
                const stream = await ask(asked);
                window.__mics.push(stream);

                return stream;
            };
            // Each running context has its own tap: an offline one has no speakers
            const taps = new Map();
            // oxlint-disable-next-line typescript/unbound-method -- called with its own this below
            const connect = AudioNode.prototype.connect;
            AudioNode.prototype.connect = function (to, ...rest) {
                if (
                    to instanceof AudioDestinationNode &&
                    this.context instanceof AudioContext
                ) {
                    if (!taps.has(this.context)) {
                        const tap = this.context.createAnalyser();
                        tap.fftSize = 2048;
                        taps.set(this.context, tap);
                    }

                    connect.call(this, taps.get(this.context));
                }

                return connect.call(this, to, ...rest);
            };
            window.__peak = () => {
                let most = 0;

                for (const tap of taps.values()) {
                    const samples = new Float32Array(tap.fftSize);
                    tap.getFloatTimeDomainData(samples);
                    most = Math.max(most, ...samples.map(Math.abs));
                }

                return most;
            };
        });

        await open(page, `${base}/songs`);
        await page.getByRole('button', { name: 'New song' }).first().click();
        await page.waitForURL(/\/songs\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/songs/${ref}`));
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('name', 'like', '${TITLE} - %')->get()->each->forceDelete(); echo 'ok';`,
            ),
        );
        await byTest('music-title').fill(TITLE);
        await byTest('music-add-track').click();
        await byTest('music-add-audio').click();
        await byTest('music-takes').waitFor();
        await byTest('music-input-open').click();
        await byTest('music-input').waitFor();

        // ---- A built-in microphone asks first ----
        await byTest('music-hear-yourself').click();
        await byTest('music-hear-ask').waitFor();
        check(
            'a built-in microphone asks before it is heard',
            !(await hearOn()),
        );
        await byTest('music-hear-keep-off').click();
        await byTest('music-hear-ask').waitFor({ state: 'detached' });
        check('and "Keep it off" keeps it off', !(await hearOn()));

        // ---- It comes up slowly, under a ceiling, and a howl turns it off ----
        await byTest('music-hear-yourself').click();
        await byTest('music-hear-headphones').click();
        const peaks = [];
        const began = Date.now();

        while (Date.now() - began < 900) {
            peaks.push(await page.evaluate(() => window.__peak()));
            await page.waitForTimeout(100);
        }

        check(
            'what is heard starts quiet and comes up',
            peaks[0] < 0.08 && Math.max(...peaks) > peaks[0] * 2,
            peaks.map((peak) => peak.toFixed(3)).join(' '),
        );
        check(
            'and stays under the ceiling, though the input is at full level',
            Math.max(...peaks) <= 0.26,
            Math.max(...peaks).toFixed(3),
        );
        await soon(
            'an input staying very loud turns it off',
            async () => !(await hearOn()),
        );
        await page.getByText('feeding back').first().waitFor();
        check('and says why', true);
        await soon(
            'and nothing is heard after that',
            async () => (await page.evaluate(() => window.__peak())) < 0.01,
        );

        // ---- The input going away mid-take ----
        await byTest('music-song-settings').click();
        await byTest('music-count-in-0').click();
        await page.keyboard.press('Escape');
        await byTest('music-record').click();
        await soon(
            'recording begins',
            async () =>
                (await byTest('music-record').getAttribute('aria-pressed')) ===
                'true',
        );
        await page.waitForTimeout(1500);
        await page.evaluate(() =>
            window.__mics
                .at(-1)
                .getAudioTracks()[0]
                .dispatchEvent(new Event('ended')),
        );
        await soon(
            'an input going away stops the recording',
            async () =>
                (await byTest('music-record').getAttribute('aria-pressed')) ===
                'false',
        );
        await page
            .getByText('went away, so recording stopped')
            .first()
            .waitFor();
        check('and says so', true);
        await byTest('music-take').first().waitFor({ timeout: 30000 });
        check(
            'what it had is kept',
            (await byTest('music-take').count()) === 1,
        );
        await byTest('music-input-open').waitFor();
        check('and it asks for an input again', true);

        // ---- The input chosen isn't there: no recording on another, unasked ----
        await soon(
            'the take is kept with the song',
            async () =>
                tinker(
                    `echo collect(App\\Models\\Music\\Song::where('ref_id', '${ref}')->first()->content['tracks'])->sum(fn ($track) => count($track['takes'] ?? []));`,
                ) === '1',
        );
        const before = await byTest('music-take').count();
        await page.evaluate(() =>
            localStorage.setItem('zyrenn.music.input', 'not-plugged-in'),
        );
        await page.reload();
        await byTest('music-play').waitFor();
        await page.locator('[data-test="music-track-pick"]').last().click();
        await byTest('music-takes').waitFor();
        await byTest('music-song-settings').click();
        await byTest('music-count-in-0').click();
        await page.keyboard.press('Escape');
        await byTest('music-record').click();
        await page
            .getByText('Check it, then press Record again')
            .first()
            .waitFor();
        check(
            'with the input chosen gone, Record says which it found and does not record',
            (await byTest('music-record').getAttribute('aria-pressed')) ===
                'false' && (await byTest('music-take').count()) === before,
        );
        await byTest('music-record').click();
        await soon(
            'pressed again, it records on the one shown',
            async () =>
                (await byTest('music-record').getAttribute('aria-pressed')) ===
                'true',
        );
        await page.waitForTimeout(800); // Long enough to be a take
        await byTest('music-record').click();
    },
    {
        canvas: false,
        args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-audio-capture=${LOUD}`,
        ],
    },
);
process.exit(failed ? 1 : 0);
