// Buses, sends, a compressor's sidechain and a track's own EQ, measured on what is
// exported by ffmpeg, and live against the export.
import { open, runBoard, tinker } from './harness.mjs';
import {
    deleteSong,
    exporter,
    ffmpegLoudness,
    keptSong,
    seedSong,
    setSong,
} from './music-measure.mjs';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Routing ${RUN}`;
const notes = (p, every, v = 0.8, d = 0.9) =>
    Array.from({ length: Math.floor(32 / every) }, (_, at) => ({
        p: p + (at % 3) * 2,
        t: at * every,
        d,
        v,
    }));
const piano = {
    id: 'a',
    name: 'Piano',
    kind: 'notes',
    instrument: 'piano',
    volume: -3,
    notes: notes(60, 1),
};
const bass = {
    id: 'b',
    name: 'Bass',
    kind: 'notes',
    instrument: 'ebass',
    volume: -3,
    notes: notes(36, 2, 0.8, 1.8),
};
const song = (over) => ({
    tempo: 120,
    beats: 4,
    bars: 8,
    metronome: false,
    tracks: [piano, bass],
    ...over,
});
const ref = seedSong(TITLE, song());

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

        // Measured as this song says, with no page holding an older one
        const measure = async (over, name) => {
            await page.goto('about:blank');
            setSong(ref, song(over));
            await open(page, `${base}/songs/${ref}`);
            await byTest('music-play').waitFor();

            return ffmpegLoudness(await exported(name));
        };

        const plain = await measure({}, 'plain');
        check(
            'the plain song can be read',
            Number.isFinite(plain.integrated),
            JSON.stringify(plain),
        );

        // ---- A bus's fader moves what goes to it ----
        const bus = (over = {}) => ({
            id: 'x',
            name: 'Group',
            volume: 0,
            pan: 0,
            ...over,
        });
        const allIn = (over) => ({
            buses: [bus(over)],
            tracks: [
                { ...piano, output: 'x' },
                { ...bass, output: 'x' },
            ],
        });
        const through = await measure(allIn(), 'through-a-bus');
        check(
            'both tracks through a flat bus read the same as without it',
            Math.abs(through.integrated - plain.integrated) <= 0.3,
            `${plain.integrated} → ${through.integrated}`,
        );
        const quieter = await measure(allIn({ volume: -12 }), 'bus-down');
        check(
            'a bus 12 dB down is 12 LU quieter',
            Math.abs(plain.integrated - quieter.integrated - 12) <= 0.5,
            `${plain.integrated} → ${quieter.integrated}`,
        );
        const muted = await measure(
            {
                buses: [bus({ mute: true })],
                tracks: [{ ...piano, output: 'x' }, bass],
            },
            'bus-muted',
        );
        const bassAlone = await measure({ tracks: [bass] }, 'bass-alone');
        check(
            'a muted bus takes away what goes to it, and nothing else',
            Math.abs(muted.integrated - bassAlone.integrated) <= 0.3,
            `${muted.integrated} / ${bassAlone.integrated}`,
        );

        // ---- A send adds a copy; going straight on as well ----
        const sent = await measure(
            {
                buses: [bus()],
                tracks: [
                    { ...piano, sends: [{ bus: 'x', level: 1 }] },
                    { ...bass, sends: [{ bus: 'x', level: 1 }] },
                ],
            },
            'send-full',
        );
        check(
            'a full send of everything to a flat bus doubles it, 6 dB',
            Math.abs(sent.integrated - plain.integrated - 6) <= 0.5,
            `${plain.integrated} → ${sent.integrated}`,
        );

        // ---- A chain on a bus: parallel compression ----
        const parallel = await measure(
            {
                buses: [
                    bus({
                        chain: {
                            comp: {
                                on: true,
                                threshold: -40,
                                ratio: 20,
                                knee: 0,
                                attack: 1,
                                release: 50,
                                makeup: 0,
                            },
                        },
                    }),
                ],
                tracks: [{ ...piano, sends: [{ bus: 'x', level: 1 }] }, bass],
            },
            'parallel',
        );
        check(
            'a hard compressor on the send adds less than the same send untouched',
            parallel.integrated < sent.integrated - 1 &&
                parallel.integrated > plain.integrated - 0.1,
            `plain ${plain.integrated}, parallel ${parallel.integrated}, sent ${sent.integrated}`,
        );

        // ---- A track's own EQ and limiter ----
        const shelved = await measure(
            {
                tracks: [
                    piano,
                    {
                        ...bass,
                        chain: {
                            eq: {
                                on: true,
                                low: -12,
                                lowFreq: 300,
                                mid: 0,
                                midFreq: 1000,
                                midQ: 1,
                                high: 0,
                                highFreq: 8000,
                            },
                        },
                    },
                ],
            },
            'eq-on-bass',
        );
        check(
            'cutting the bass track’s lows lowers the song',
            shelved.integrated < plain.integrated - 0.3,
            `${plain.integrated} → ${shelved.integrated}`,
        );
        const capped = await measure(
            {
                tracks: [
                    piano,
                    {
                        ...bass,
                        chain: { limit: { on: true, gain: 24, ceiling: -20 } },
                    },
                ],
            },
            'limit-on-bass',
        );
        check(
            'a limiter on one track changes the mix',
            Math.abs(capped.integrated - plain.integrated) > 0.1,
            `${plain.integrated} → ${capped.integrated}`,
        );

        // ---- Sidechain: bass under the piano, measured on the bass alone ----
        const sidechained = await measure(
            {
                tracks: [
                    { ...piano, mute: true },
                    {
                        ...bass,
                        chain: {
                            comp: {
                                on: true,
                                key: 'a',
                                threshold: -40,
                                ratio: 20,
                                knee: 0,
                                attack: 1,
                                release: 50,
                                makeup: 0,
                            },
                        },
                    },
                ],
            },
            'sidechain',
        );
        const ownComp = await measure(
            {
                tracks: [
                    { ...piano, mute: true },
                    {
                        ...bass,
                        chain: {
                            comp: {
                                on: true,
                                threshold: -90,
                                ratio: 1,
                                knee: 0,
                                attack: 1,
                                release: 50,
                                makeup: 0,
                            },
                        },
                    },
                ],
            },
            'no-key',
        );
        check(
            'a compressor told to listen to the piano pulls the bass down, though the piano is muted',
            sidechained.integrated < ownComp.integrated - 3,
            `${ownComp.integrated} → ${sidechained.integrated}`,
        );

        // ---- Live, the same routing ----
        await page.goto('about:blank');
        setSong(ref, song(allIn({ volume: -12 })));
        await open(page, `${base}/songs/${ref}`);
        await byTest('music-level-studio').click();
        await byTest('music-view-mixer').click();
        await byTest('music-master-open').click();
        await byTest('music-loudness').waitFor();
        await byTest('music-play').click();
        await page.waitForTimeout(12000);
        const live = Number.parseFloat(
            await byTest('music-loudness-i').innerText(),
        );
        check(
            'live, a bus 12 dB down reads what its export reads',
            Math.abs(live - quieter.integrated) <= 1.5,
            `live ${live}, export ${quieter.integrated}`,
        );
        await byTest('music-play').click();

        // ---- In the mixer ----
        check('the bus has a strip', (await byTest('music-bus').count()) === 1);
        await byTest('music-add-bus').click();
        await byTest('music-bus-inspector').waitFor();
        check(
            'Add a bus makes one, and opens it',
            (await byTest('music-bus').count()) === 2,
        );
        await byTest('music-bus-name').fill('Drums bus');
        await page.locator('[data-test="music-channel-open"]').first().click();
        await byTest('music-inspector').waitFor();
        await byTest('music-goes-to').click();
        await page.getByRole('option', { name: 'Drums bus' }).click();
        await soon(
            'a track sent to it by its panel is kept that way',
            async () => {
                const kept = keptSong(ref);
                const made = kept.buses?.find(
                    (one) => one.name === 'Drums bus',
                );

                return made && kept.tracks[0].output === made.id;
            },
            () => JSON.stringify(keptSong(ref).tracks[0].output),
            { timeout: 15000 },
        );
        await byTest('music-own-comp').click();
        await page.locator('[data-test="music-chain-key"]').waitFor();
        check('its own compressor can listen to another track', true);
        await page.locator('[data-test="music-bus-open"]').last().click();
        await byTest('music-bus-delete').click();
        await soon(
            'removing a bus sends what went to it to the master',
            async () => {
                const kept = keptSong(ref);

                return (
                    kept.buses?.every((one) => one.name !== 'Drums bus') &&
                    (kept.tracks[0].output !== undefined) === false
                );
            },
            () => JSON.stringify(keptSong(ref).tracks[0].output),
            { timeout: 15000 },
        );
        tinker(`echo 'ok';`);
    },
    {
        width: 1400,
        height: 900,
        canvas: false,
        args: ['--disable-audio-output'],
    },
);
process.exit(failed ? 1 : 0);
