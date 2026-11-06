// A track's filter and drawn settings, groove, chance and way of playing, tuning,
// its own synth and sample, and a take's fades: all measured on the exported sound,
// with ffmpeg decoding it, rather than on anything the page says of itself.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { KEPT, open, runBoard, tinker } from './harness.mjs';
import {
    RATE,
    dbBetween,
    deleteSong,
    exporter,
    ffmpegLoudness,
    keptSong,
    onsetAfter,
    pitchBetween,
    samplesOf,
    seedSong,
    setSong,
} from './music-measure.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Expert ${RUN}`;
const email = process.env.E2E_EMAIL ?? 'test@example.com';

// At 120 a minute a beat is half a second
const SECONDS = (beat) => beat / 2;
const synthTrack = (over = {}) => ({
    id: 'a',
    name: 'Synth',
    kind: 'notes',
    instrument: 'synth',
    volume: 0,
    synth: {
        wave: 'sine',
        attack: 0.005,
        decay: 0.01,
        sustain: 1,
        release: 0.02,
        cutoff: 12000,
        resonance: 0.5,
        sweep: 0,
    },
    notes: [{ p: 69, t: 0, d: 8, v: 0.9 }],
    ...over,
});
const song = (tracks, over = {}) => ({
    tempo: 120,
    beats: 4,
    bars: 4,
    metronome: false,
    tracks,
    ...over,
});

// A file for the sampler and a take: a steady A at 440 Hz
const TONE = join(KEPT, `expert-${RUN}.wav`);
execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=8',
    '-af',
    'volume=0.5',
    '-ac',
    '2',
    TONE,
]);
execFileSync('docker', ['cp', TONE, `zyrenn-app-1:/tmp/expert-${RUN}.wav`]);
const file = tinker(
    `$u = App\\Models\\User::where('email', '${email}')->firstOrFail(); $f = App\\Models\\Drive\\DriveFile::keep('/tmp/expert-${RUN}.wav', '${TITLE} tone.wav', $u, null, $u); echo $f->ref_id;`,
);
process.on('exit', () => rmSync(TONE, { force: true }));
const ref = seedSong(TITLE, song([synthTrack()]));

const failed = await runBoard(
    '/songs',
    async ({ page, check, soon, afterwards }) => {
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const base = new URL(page.url()).origin;
        afterwards(() => deleteSong(ref));
        const exported = exporter({
            page,
            soon,
            title: TITLE,
            run: RUN,
            afterwards,
        });

        const measure = async (content, name) => {
            await page.goto('about:blank');
            setSong(ref, content);
            await open(page, `${base}/songs/${ref}`);
            await byTest('music-play').waitFor();
            const path = await exported(name);

            return { ...samplesOf(path), path };
        };
        const near = (value, wanted, within) =>
            Math.abs(value - wanted) <= within;

        // ---- Its own synth, and tuning ----
        const a = await measure(song([synthTrack()]), 'synth-sine');
        check(
            'your own synth plays the pitch asked for',
            near(pitchBetween(a.left, 0.5, 3), 440, 2),
            pitchBetween(a.left, 0.5, 3).toFixed(1),
        );

        const at432 = await measure(
            song([synthTrack()], { tuning: { a4: 432 } }),
            'a432',
        );
        check(
            'A at 432 Hz sounds at 432 Hz',
            near(pitchBetween(at432.left, 0.5, 3), 432, 2),
            pitchBetween(at432.left, 0.5, 3).toFixed(1),
        );

        const just = await measure(
            song([synthTrack({ notes: [{ p: 64, t: 0, d: 8, v: 0.9 }] })], {
                tuning: {
                    name: 'Just',
                    root: 60,
                    cents: [
                        111.73, 203.91, 315.64, 386.31, 498.04, 590.22, 701.96,
                        813.69, 884.36, 996.09, 1088.27, 1200,
                    ],
                },
            }),
            'just-third',
        );
        // Middle C is 261.63; a just major third is 5/4 of it
        check(
            'a just major third is 5/4 of C, not an equal one',
            near(pitchBetween(just.left, 0.5, 3), 327.03, 2),
            pitchBetween(just.left, 0.5, 3).toFixed(1),
        );

        const sampled = await measure(
            song([
                {
                    id: 'a',
                    name: 'Sampler',
                    kind: 'notes',
                    instrument: 'sampler',
                    volume: 0,
                    sampler: { file, root: 69, attack: 0.002, release: 0.05 },
                    notes: [{ p: 81, t: 0, d: 4, v: 0.9 }],
                },
            ]),
            'sampler',
        );
        check(
            'your own sample an octave above its root plays at twice the pitch',
            near(pitchBetween(sampled.left, 0.2, 1.5), 880, 4),
            pitchBetween(sampled.left, 0.2, 1.5).toFixed(1),
        );

        // ---- Filter ----
        const high = { notes: [{ p: 93, t: 0, d: 15, v: 0.9 }] };
        const open1 = await measure(song([synthTrack(high)]), 'filter-off');
        const shut = await measure(
            song([
                synthTrack({
                    ...high,
                    filter: { on: true, type: 'lowpass', freq: 100, q: 1 },
                }),
            ]),
            'filter-low',
        );
        const openDb = dbBetween(open1.left, 0.5, 3);
        const shutDb = dbBetween(shut.left, 0.5, 3);
        check(
            'a low-pass at 100 Hz takes away a note at 1760 Hz',
            shutDb < openDb - 30,
            `${openDb.toFixed(1)} → ${shutDb.toFixed(1)} dB`,
        );

        // ---- Drawn over the song ----
        const panned = await measure(
            song([
                synthTrack({
                    notes: [{ p: 69, t: 0, d: 15, v: 0.9 }],
                    auto: {
                        pan: [
                            { bar: 1, db: -1 },
                            { bar: 2, db: -1 },
                            { bar: 3, db: 1 },
                        ],
                    },
                }),
            ]),
            'pan-drawn',
        );
        const leftEarly =
            dbBetween(panned.left, 0.2, 1.5) -
            dbBetween(panned.right, 0.2, 1.5);
        const rightLate =
            dbBetween(panned.right, 4.2, 5.5) -
            dbBetween(panned.left, 4.2, 5.5);
        check(
            'left or right drawn over the song moves it across',
            leftEarly > 20 && rightLate > 20,
            `${leftEarly.toFixed(1)} / ${rightLate.toFixed(1)} dB`,
        );

        const swept = await measure(
            song([
                synthTrack({
                    ...high,
                    filter: { on: true, type: 'lowpass', freq: 100, q: 1 },
                    auto: {
                        filter: [
                            { bar: 1, db: 100 },
                            { bar: 2, db: 100 },
                            { bar: 3, db: 18000 },
                        ],
                    },
                }),
            ]),
            'filter-drawn',
        );
        check(
            'a filter drawn opening lets the note through later, and not before',
            dbBetween(swept.left, 4.5, 5.5) >
                dbBetween(swept.left, 0.2, 1.5) + 20,
            `${dbBetween(swept.left, 0.2, 1.5).toFixed(1)} → ${dbBetween(swept.left, 4.5, 5.5).toFixed(1)} dB`,
        );

        // ---- Groove ----
        const clicks = (over = {}) =>
            synthTrack({
                notes: [0, 0.5, 1, 1.5].map((t) => ({
                    p: 69,
                    t,
                    d: 0.1,
                    v: 0.9,
                })),
                ...over,
            });
        const swung = await measure(
            song([clicks({ groove: { swing: 2 / 3, grid: 8 } })]),
            'swing',
        );
        const off = onsetAfter(swung.left, SECONDS(0.2));
        check(
            'swing at 66% puts the off-beat two thirds through the beat',
            near(off, SECONDS(2 / 3), 0.01),
            `${off?.toFixed(3)} s, wanted ${SECONDS(2 / 3).toFixed(3)}`,
        );
        const straight = await measure(song([clicks()]), 'straight');
        check(
            'without it, on the half',
            near(onsetAfter(straight.left, SECONDS(0.2)), SECONDS(0.5), 0.01),
        );

        // ---- A note's chance and way of being played ----
        const never = await measure(
            song([
                synthTrack({
                    notes: [{ p: 69, t: 0, d: 8, v: 0.9, chance: 0 }],
                }),
            ]),
            'chance-none',
        );
        check(
            'a note with no chance doesn’t sound',
            dbBetween(never.left, 0.2, 3) < -80,
            dbBetween(never.left, 0.2, 3).toFixed(1),
        );
        const shortened = await measure(
            song([
                synthTrack({
                    notes: [{ p: 69, t: 0, d: 4, v: 0.9, art: 'staccato' }],
                }),
            ]),
            'staccato',
        );
        check(
            'staccato ends a four-beat note at about 1.6 beats',
            dbBetween(shortened.left, 0.2, 0.7) > -30 &&
                dbBetween(shortened.left, 1.2, 1.9) < -60,
            `${dbBetween(shortened.left, 0.2, 0.7).toFixed(1)} / ${dbBetween(shortened.left, 1.2, 1.9).toFixed(1)}`,
        );
        const pedalled = await measure(
            song([
                synthTrack({
                    notes: [{ p: 69, t: 0, d: 1, v: 0.9 }],
                    pedal: [[0, 4]],
                }),
            ]),
            'pedal',
        );
        check(
            'a pedal down holds a one-beat note for the four it’s down',
            dbBetween(pedalled.left, 1, 1.8) > -30,
            dbBetween(pedalled.left, 1, 1.8).toFixed(1),
        );

        // ---- A take's fades, and muting it ----
        const take = (over = {}) => ({
            id: 't',
            file,
            at: 0,
            offset: 0,
            length: 6,
            gain: 0,
            ...over,
        });
        const audio = (takes) => ({
            id: 'v',
            name: 'Voice',
            kind: 'audio',
            instrument: 'audio',
            volume: 0,
            takes,
        });
        const faded = await measure(
            song([audio([take({ fadeIn: 1, fadeOut: 1 })])]),
            'fades',
        );
        check(
            'a one-second fade in starts quiet and comes up',
            dbBetween(faded.left, 0, 0.1) < dbBetween(faded.left, 1.5, 2) - 15,
            `${dbBetween(faded.left, 0, 0.1).toFixed(1)} → ${dbBetween(faded.left, 1.5, 2).toFixed(1)}`,
        );
        check(
            'and a fade out goes down by its end',
            dbBetween(faded.left, 5.9, 5.98) <
                dbBetween(faded.left, 1.5, 2) - 15,
            `${dbBetween(faded.left, 5.9, 5.98).toFixed(1)}`,
        );
        const mutedTake = await measure(
            song([audio([take({ mute: true })])]),
            'take-muted',
        );
        check(
            'a muted take isn’t heard',
            dbBetween(mutedTake.left, 0.2, 3) < -80,
        );

        // ---- Live reads what the export reads, with all of it on ----
        const everything = song(
            [
                synthTrack({
                    notes: Array.from({ length: 32 }, (_, at) => ({
                        p: 57 + (at % 5),
                        t: at / 2,
                        d: 0.4,
                        v: 0.8,
                    })),
                    filter: { on: true, type: 'lowpass', freq: 4000, q: 1 },
                    groove: { swing: 0.6, grid: 8 },
                }),
            ],
            { bars: 8 },
        );
        const whole = await measure(everything, 'everything');
        const reading = ffmpegLoudness(whole.path);
        await byTest('music-level-studio').click();
        await byTest('music-view-mixer').click();
        await byTest('music-master-open').click();
        await byTest('music-loudness').waitFor();
        await byTest('music-play').click();
        await page.waitForTimeout(14000);
        const live = Number.parseFloat(
            await byTest('music-loudness-i').innerText(),
        );
        check(
            'live reads what the export reads',
            near(live, reading.integrated, 1.5),
            `live ${live}, export ${reading.integrated}`,
        );
        await byTest('music-play').click();

        // ---- The controls ----
        await page.locator('[data-test="music-channel-open"]').first().click();
        await byTest('music-track-expert').waitFor();
        check(
            'your own synth shows its settings',
            await byTest('music-synth').isVisible(),
        );
        // It has a groove already, from the song above
        await byTest('music-swing').waitFor();
        await page.getByRole('button', { name: '62%' }).click();
        await soon(
            'a groove chosen is kept',
            async () =>
                Math.abs((keptSong(ref).tracks[0].groove?.swing ?? 0) - 0.62) <
                0.001,
            () => JSON.stringify(keptSong(ref).tracks[0].groove),
            { timeout: 15000 },
        );
        await byTest('music-tuning').count();
        await page.waitForTimeout(200);
        void RATE;
    },
    {
        width: 1400,
        height: 900,
        canvas: false,
        args: ['--disable-audio-output'],
    },
);
tinker(
    `App\\Models\\Drive\\DriveFile::where('name', '${TITLE} tone.wav')->get()->each->forceDelete(); echo 'ok';`,
);
process.exit(failed ? 1 : 0);
