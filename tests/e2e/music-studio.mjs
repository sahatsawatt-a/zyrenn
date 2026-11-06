// Music Studio (#134): the third view, on a song set up behind the scenes. The
// mixer's fader and panel change the song and it saves; EQ, compressor, ducking,
// a drawn level, the room and the echo each change the rendered sound, and a song
// with none of them on is unchanged; the sound check finds a part too quiet and
// goes to it; then the same at tablet and phone widths, nothing wider than the
// screen, the console turned to cards.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    KEPT,
    SHOTS,
    open,
    runBoard,
    steady,
    tinker,
    until,
} from './harness.mjs';

// The lane's own account (run.mjs gives each lane its own)
const EMAIL = process.env.E2E_EMAIL ?? 'test@example.com';

const RUN = Date.now().toString().slice(-6);
const TITLE = `Studio ${RUN}`;

const notes = (p, every, v = 0.8, d = 0.5, bars = 8) =>
    Array.from({ length: Math.floor((bars * 4) / every) }, (_, at) => ({
        p,
        t: at * every,
        d,
        v,
    }));

const CONTENT = {
    tempo: 120,
    beats: 4,
    bars: 8,
    metronome: false,
    sections: [
        { bar: 1, name: 'Verse' },
        { bar: 5, name: 'Chorus' },
    ],
    tracks: [
        {
            id: 'kit',
            name: 'Drums',
            kind: 'drums',
            instrument: 'kit',
            notes: notes(36, 2, 0.9, 0.25),
        },
        {
            id: 'pad',
            name: 'Keys',
            kind: 'notes',
            instrument: 'piano',
            notes: notes(48, 1),
        },
        {
            id: 'faint',
            name: 'Faint bells',
            kind: 'notes',
            instrument: 'bell',
            volume: -40,
            notes: notes(84, 4, 0.2),
        },
    ],
};

const made = (content) =>
    tinker(`
        $user = App\\Models\\User::where('email', '${EMAIL}')->first();
        $song = new App\\Models\\Music\\Song(['title' => ${JSON.stringify(TITLE)}]);
        $song->user_id = $user->id;
        $song->content = App\\Support\\Music\\SongContent::clean(json_decode(${JSON.stringify(JSON.stringify(content))}, true));
        $song->save();
        echo $song->ref_id;
    `).trim();

const kept = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Music\\Song::where('ref_id', '${ref}')->first()->content);`,
        ),
    );

const REF = made(CONTENT);

// A sound file to upload: 20 seconds of a tone, longer than the song is, and a
// file that only says it is sound
const SOUND = join(KEPT, `upload-${RUN}.wav`);
const NOT_SOUND = join(KEPT, `upload-${RUN}-not.mp3`);
execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=330:duration=20',
    SOUND,
]);
writeFileSync(NOT_SOUND, 'this is not sound at all');
process.on('exit', () => {
    rmSync(SOUND, { force: true });
    rmSync(NOT_SOUND, { force: true });
});

/** Loudness measures of the song rendered with changes laid over it. */
const rendered = (page, change) =>
    page.evaluate(
        async ([content, change]) => {
            const { renderSong } =
                await import('/resources/js/features/music/engine/studio.ts');
            const song = {
                key: 'C',
                scale: 'major',
                lyrics: [],
                tempos: [],
                swing: 0,
                ...content,
                ...change.song,
                tracks: content.tracks.map((track) => ({
                    volume: 0,
                    pan: 0,
                    reverb: 0,
                    delay: 0,
                    mute: false,
                    solo: false,
                    ...track,
                    ...change.tracks?.[track.id],
                })),
            };
            const sound = await renderSong(
                song,
                async () => {
                    throw new Error('no takes');
                },
                {},
            );
            const left = sound.getChannelData(0);
            const rms = (from, to) => {
                let sum = 0;
                const [a, b] = [
                    Math.floor(from * sound.sampleRate),
                    Math.floor(to * sound.sampleRate),
                ];
                for (let at = a; at < b; at += 1) sum += left[at] * left[at];
                return 10 * Math.log10(sum / (b - a) + 1e-12);
            };
            return {
                verse: rms(0, 8),
                chorus: rms(8, 16),
                tail: rms(16, 18),
                justAfterKick: rms(2, 2.08),
                beforeKick: rms(3.8, 3.98),
                length: left.length,
            };
        },
        [CONTENT, change],
    );

const failed = await runBoard(
    '/songs',
    async ({ page, check, soon }) => {
        const saved = () =>
            until(
                async () =>
                    (await page
                        .locator('[data-test="music-save-state"]')
                        .getAttribute('data-state')) === 'saved',
                { timeout: 10000 },
            );
        const base = new URL(page.url()).origin;
        await open(page, `${base}/songs/${REF}`);
        await page.evaluate(() =>
            localStorage.removeItem('zyrenn.music.level'),
        );
        await page.reload();
        await page.locator('[data-test="music-level-studio"]').click();
        await page
            .locator('[data-test="music-mixer"][data-look="console"]')
            .waitFor();
        check(
            'a console on a computer, the panel beside it',
            await page.locator('[data-test="music-side-panel"]').isVisible(),
        );
        check(
            'a channel for every track',
            (await page.locator('[data-test="music-channel"]').count()) === 3,
        );

        // ---- the mixer and its panel save ----
        await page
            .locator('[data-test="music-channel-open"]', { hasText: 'Keys' })
            .click();
        const fader = page
            .locator('[data-test="music-channel"]', { hasText: 'Keys' })
            .locator('[data-test="music-fader"]');
        await fader.focus();
        await page.keyboard.press('PageDown');
        await soon('a fader moves its track', () =>
            page
                .locator('[data-test="music-channel"]', { hasText: 'Keys' })
                .getByText('-3 dB')
                .isVisible(),
        );
        await page.locator('[data-test="music-eq-low"]').fill('-6');
        await page.locator('[data-test="music-comp"]').fill('0.5');
        await page.locator('[data-test="music-duck"]').fill('0.5');
        // The level's own lane; a track's other settings have one further down
        const lane = page.locator('[data-test="music-level-lane"]').first();
        await lane.scrollIntoViewIfNeeded();
        const box = await steady(() => lane.boundingBox());
        await page.mouse.click(
            box.x + box.width * 0.5,
            box.y + box.height * 0.5,
        );
        await saved();
        const after = await until(() => {
            const keys = kept(REF).tracks[1];
            return keys.volume === -3 && keys.levels?.length ? keys : null;
        });
        check(
            'all of it is kept',
            after.eq.low === -6 &&
                after.comp === 0.5 &&
                after.duck === 0.5 &&
                after.levels.length === 1,
            JSON.stringify(after.eq),
        );
        await page.locator('[data-test="music-channel-mute"]').first().click();
        await soon('a mute shows', () =>
            page
                .locator('[data-test="music-channel-mute"]')
                .first()
                .evaluate((el) => el.getAttribute('aria-pressed') === 'true'),
        );
        await page.locator('[data-test="music-channel-mute"]').first().click();

        await page.locator('[data-test="music-master-open"]').click();
        await page.locator('[data-test="music-echo-time"]').click();
        await page.getByRole('option', { name: 'Dotted 1/8' }).click();
        await page.locator('[data-test="music-echo-repeats"]').fill('0.6');
        await saved();
        const song = await until(() => {
            const now = kept(REF);
            return now.fx?.repeats === 0.6 ? now : null;
        });
        check('the echo is the song’s', song.fx.echo === 0.75);

        // ---- a slider keeps the focus, and Ctrl+Z still takes it back ----
        const repeats = page.locator('[data-test="music-echo-repeats"]');
        await repeats.fill('0.3');
        await saved();
        await repeats.focus();
        await page.keyboard.press('Control+z');
        check(
            'Ctrl+Z works straight after a slider',
            await until(async () => (await repeats.inputValue()) === '0.6'),
        );

        // ---- the panel follows a track picked anywhere ----
        await page.locator('[data-test="music-view-arrange"]').click();
        await page.locator('[data-test="music-track-pick"]').nth(1).click();
        await page
            .locator(
                '[data-test="music-side-panel"] [data-test="music-inspector"]',
            )
            .waitFor();
        check('picking a track in Arrange leaves Master for that track', true);
        await page.locator('[data-test="music-view-mixer"]').click();

        // ---- a point on the lane: a dot takes the press, and never eats its neighbour ----
        await page
            .locator('[data-test="music-channel-open"]', { hasText: 'Keys' })
            .click();
        await lane.scrollIntoViewIfNeeded();
        const laneBox = await steady(() => lane.boundingBox());
        const atBar = (bar) => laneBox.x + ((bar - 1) / 8) * laneBox.width;
        const atDb = (db) => laneBox.y + ((6 - db) / 30) * laneBox.height;
        const levels = () => kept(REF).tracks[1].levels ?? [];
        await page.mouse.click(atBar(2), atDb(-6));
        await saved();
        await page.mouse.click(atBar(8), atDb(-6));
        await saved();
        await until(() => levels().length >= 3);
        const drawnBefore = levels().map((point) => point.bar);
        const middle = levels().find((point) => point.bar > 2 && point.bar < 8);
        await page.mouse.move(atBar(middle.bar), atDb(middle.db));
        await page.mouse.down();
        await page.mouse.move(atBar(9), atDb(0), { steps: 12 });
        await page.mouse.move(atBar(6), atDb(0), { steps: 6 });
        await page.mouse.up();
        await saved();
        const afterDrag = await until(() =>
            levels().length === drawnBefore.length &&
            levels().some((point) => point.bar === 6)
                ? levels()
                : null,
        );
        check(
            'a dot can be dragged, and passes no neighbour',
            !!afterDrag &&
                afterDrag.some((point) => point.bar === 8) &&
                afterDrag.some((point) => point.bar === 2),
            JSON.stringify(afterDrag ?? levels()),
        );

        // ---- it plays, and the meters move ----
        await page.locator('[data-test="music-play"]').click();
        await soon('a meter moves as it plays', () =>
            page
                .locator('[data-test="music-meter"]')
                .evaluateAll((bars) =>
                    bars.some(
                        (bar) =>
                            bar.style.transform.includes('scaleY') &&
                            !bar.style.transform.includes('(0)'),
                    ),
                ),
        );
        // Letting go of a solo while it plays brings the song back, whenever it is pressed
        // The master's loudest over a whole bar, read every frame: the kick
        // that is most of the level comes every other beat, and a shorter look
        // that fell between two kicks heard only the quiet keys
        const BAR_MS = (CONTENT.beats * 60000) / CONTENT.tempo;
        const loud = () =>
            page
                .locator('[data-test="music-meter"]')
                .last()
                .evaluate(
                    (bar, span) =>
                        new Promise((done) => {
                            const end = performance.now() + span;
                            let most = 0;
                            const look = () => {
                                most = Math.max(
                                    most,
                                    Number(
                                        bar.style.transform.match(
                                            /[\d.]+/,
                                        )?.[0] ?? 0,
                                    ),
                                );
                                if (performance.now() < end) {
                                    requestAnimationFrame(look);
                                } else {
                                    done(most);
                                }
                            };
                            look();
                        }),
                    BAR_MS,
                );
        const solo = page
            .locator('[data-test="music-channel"]', { hasText: 'Faint bells' })
            .locator('[data-test="music-channel-solo"]');
        const before = await loud();
        let silent = 0;
        for (const wait of [250, 500, 750, 1000, 1250, 1500]) {
            await solo.click();
            await page.waitForTimeout(wait); // The press lands at a different moment of the song each time
            await solo.click();
            if ((await loud()) < before * 0.6) silent += 1;
        }
        check(
            'un-soloing while it plays always brings the song back',
            silent === 0,
            `${silent} silent of 6, level ${before}`,
        );
        await page.locator('[data-test="music-stop"]').click();

        // ---- each control changes the sound; none of them on changes nothing ----
        // The part by itself, or the kick is most of what is measured
        const alone = (more = {}) => ({
            tracks: { pad: { solo: true, ...more } },
        });
        const plain = await rendered(page, {});
        const padOnly = await rendered(page, alone());
        const flat = await rendered(
            page,
            alone({
                eq: { low: 0, mid: 0, high: 0 },
                comp: 0,
                duck: 0,
                levels: [],
            }),
        );
        check(
            'all off is the same sound',
            Math.abs(padOnly.verse - flat.verse) < 0.01 &&
                Math.abs(padOnly.chorus - flat.chorus) < 0.01,
            `${padOnly.verse} ${flat.verse}`,
        );
        const cut = await rendered(
            page,
            alone({ eq: { low: -15, mid: -15, high: -15 } }),
        );
        check(
            'EQ changes it',
            padOnly.verse - cut.verse > 8,
            `${padOnly.verse} ${cut.verse}`,
        );
        const squeezed = await rendered(page, alone({ comp: 1 }));
        check(
            'the compressor changes it, without jumping in level',
            Math.abs(padOnly.verse - squeezed.verse) > 0.3 &&
                Math.abs(padOnly.verse - squeezed.verse) < 8,
            `${padOnly.verse} ${squeezed.verse}`,
        );
        const ducked = await rendered(page, alone({ duck: 1 }));
        check(
            'ducking dips under the kick',
            padOnly.verse - ducked.verse > 1 &&
                padOnly.justAfterKick - ducked.justAfterKick > 6,
            JSON.stringify([padOnly.justAfterKick, ducked.justAfterKick]),
        );
        const drawn = await rendered(
            page,
            alone({
                levels: [
                    { bar: 1, db: -18 },
                    { bar: 5, db: -18 },
                    { bar: 6, db: 0 },
                ],
            }),
        );
        check(
            'a drawn level holds the verse down and lets the chorus up',
            padOnly.verse - drawn.verse > 12 &&
                padOnly.chorus - drawn.chorus < 5,
            JSON.stringify([
                padOnly.verse,
                drawn.verse,
                padOnly.chorus,
                drawn.chorus,
            ]),
        );
        const master = await rendered(page, { song: { master: -6 } });
        check(
            'the master moves the whole song',
            Math.abs(plain.verse - master.verse - 6) < 1,
            `${plain.verse} ${master.verse}`,
        );
        const wet = { tracks: { pad: { reverb: 1 } } };
        const shortRoom = await rendered(page, {
            ...wet,
            song: { fx: { room: 0.3 } },
        });
        const longRoom = await rendered(page, {
            ...wet,
            song: { fx: { room: 8 } },
        });
        check(
            'a longer room rings longer',
            longRoom.tail - shortRoom.tail > 3,
            `${shortRoom.tail} ${longRoom.tail}`,
        );
        const echoed = { tracks: { pad: { delay: 1 } } };
        const fewEchoes = await rendered(page, {
            ...echoed,
            song: { fx: { repeats: 0 } },
        });
        const moreEchoes = await rendered(page, {
            ...echoed,
            song: { fx: { repeats: 0.8 } },
        });
        check(
            'more repeats go on longer',
            moreEchoes.tail - fewEchoes.tail > 3,
            `${fewEchoes.tail} ${moreEchoes.tail}`,
        );

        // ---- the sound check finds the faint part, and goes to it ----
        await page.locator('[data-test="music-view-check"]').click();
        await page.locator('[data-test="music-check-run"]').click();
        const faint = page.locator('[data-test="music-check-notes"] li', {
            hasText: 'Faint bells',
        });
        await faint.waitFor({ timeout: 120000 });
        check(
            'it finds the part too quiet to hear',
            (await faint.getAttribute('data-level')) === 'problem',
            await faint.innerText(),
        );
        await saved();
        const checked = await until(() => kept(REF).check ?? null);
        check(
            'the AI can read the result',
            checked.notes.some((note) => note.track === 'faint'),
        );
        check(
            'and it is true of the song as it is',
            !(await page
                .locator('[data-test="music-check-changed"]')
                .isVisible()),
        );
        await saved();
        await page.reload();
        await page.locator('[data-test="music-view-check"]').click();
        await page.locator('[data-test="music-check-notes"]').waitFor();
        check(
            'a reload changes nothing, so the check still holds',
            !(await page
                .locator('[data-test="music-check-changed"]')
                .isVisible()),
        );
        await faint.locator('[data-test="music-check-go"]').click();
        await page
            .locator('[data-test="music-side-panel"]')
            .getByText('Faint bells')
            .waitFor();
        await page.screenshot({ path: `${SHOTS}/studio-1440.png` });
        await page.locator('[data-test="music-inspector-volume"]').fill('-20');
        await page.locator('[data-test="music-view-check"]').click();
        await page.locator('[data-test="music-check-changed"]').waitFor();
        check('a change says the check is old', true);

        // ---- arrange is still the song's tracks and notes ----
        await page.locator('[data-test="music-view-arrange"]').click();
        await page.locator('[data-test="music-tracks"]').waitFor();
        check(
            'arrange keeps its panel',
            await page.locator('[data-test="music-side-panel"]').isVisible(),
        );

        // ---- a sound uploaded to a layer ----
        const uploads = async () =>
            kept(REF).tracks.flatMap((track) => track.takes ?? []).length;
        await page.locator('[data-test="music-add-track"]').click();
        await page.locator('[data-test="music-add-audio"]').click();
        await page.locator('[data-test="music-takes"]').waitFor();
        const files = page.locator(
            '[data-test="music-takes"] [data-test="music-sound-file"]',
        );
        await files.setInputFiles(NOT_SOUND);
        await page.getByText('couldn’t be read as sound').waitFor();
        check(
            'a file that isn’t sound is refused and nothing is added',
            (await uploads()) === 0,
        );
        // On the page: the layer just added may not have been saved yet
        const tracksBefore = await page
            .locator('[data-test="music-track"]')
            .count();
        // Add a track's own way in: the first of the page's file fields
        await page
            .locator('[data-test="music-sound-file"]')
            .first()
            .setInputFiles(NOT_SOUND);
        await soon(
            'its message shows again',
            async () =>
                (await page.getByText('couldn’t be read as sound').count()) >=
                1,
        );
        await page.waitForTimeout(800); // Proving no layer appears
        check(
            'and no empty layer is left behind from Add a track',
            (await page.locator('[data-test="music-track"]').count()) ===
                tracksBefore,
            `${await page.locator('[data-test="music-track"]').count()} shown, ${tracksBefore} kept`,
        );
        await files.setInputFiles(SOUND);
        await page
            .locator('[data-test="music-take"]')
            .first()
            .waitFor({ timeout: 20000 });
        await saved();
        const placed = await until(() => {
            const song = kept(REF);
            const take = song.tracks.flatMap((track) => track.takes ?? [])[0];
            return take ? { take, bars: song.bars } : null;
        });
        check(
            'it goes on the layer as a take, its whole length',
            Math.abs(placed.take.length - 20) < 0.1,
            JSON.stringify(placed.take),
        );
        check(
            'the song grows to hold it',
            placed.bars === 10,
            String(placed.bars),
        );

        await page.locator('[data-test="music-add-track"]').click();
        await page.locator('[data-test="music-add-drive"]').click();
        await page.locator('[data-test="music-sound-drive"]').waitFor();
        await page
            .locator('[data-test="music-sound-drive-file"]', {
                hasText: `upload-${RUN}`,
            })
            .first()
            .click();
        await until(
            () =>
                kept(REF).tracks.flatMap((track) => track.takes ?? [])
                    .length === 2,
            { timeout: 20000 },
        );
        const named = kept(REF).tracks.at(-1);
        check(
            'from the Drive, a new layer named for the file',
            named.name === `upload-${RUN}` && named.takes.length === 1,
            named.name,
        );

        const loudTake = await rendered(page, {});
        check('the render still works beside it', loudTake.length > 0);
        await page.locator('[data-test="music-view-mixer"]').click();
        await soon(
            'the mixer has a channel for each new layer',
            async () =>
                (await page.locator('[data-test="music-channel"]').count()) ===
                5,
        );
        await page.locator('[data-test="music-view-arrange"]').click();
        await page.locator('[data-test="music-track-pick"]').first().waitFor();

        // ---- a tablet ----
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.locator('[data-test="music-view-mixer"]').click();
        await page
            .locator('[data-test="music-mixer"][data-look="console"]')
            .waitFor();
        check(
            'a tablet has no panel in the way',
            !(await page.locator('[data-test="music-side-panel"]').isVisible()),
        );
        await page.locator('[data-test="music-channel-open"]').first().click();
        await page.locator('[data-test="music-sheet"]').waitFor();
        await steady(() =>
            page.locator('[data-test="music-sheet"]').boundingBox(),
        );
        const sheetBox = await page
            .locator('[data-test="music-sheet"]')
            .boundingBox();
        check(
            'the tablet panel is whole and on the screen',
            sheetBox.x >= 0 &&
                sheetBox.x + sheetBox.width <= 769 &&
                sheetBox.width > 300,
            JSON.stringify(sheetBox),
        );
        await page.screenshot({ path: `${SHOTS}/studio-768.png` });
        check(
            'its panel comes in over the side',
            await page.locator('[data-test="music-inspector"]').isVisible(),
        );
        await page.keyboard.press('Escape');
        await page
            .locator('[data-test="music-sheet"]')
            .waitFor({ state: 'hidden' });

        // ---- a phone ----
        await page.setViewportSize({ width: 390, height: 844 });
        await page
            .locator('[data-test="music-mixer"][data-look="cards"]')
            .waitFor();
        const sideways = () =>
            page.evaluate(
                () =>
                    document.documentElement.scrollWidth >
                    window.innerWidth + 1,
            );
        check(
            'a phone has cards, and nothing wider than the screen',
            !(await sideways()),
        );
        await page.screenshot({ path: `${SHOTS}/studio-390.png` });
        await page
            .locator('[data-test="music-channel-settings"]')
            .first()
            .click();
        await page.locator('[data-test="music-sheet"]').waitFor();
        await steady(() =>
            page.locator('[data-test="music-sheet"]').boundingBox(),
        );
        const phoneBox = await page
            .locator('[data-test="music-sheet"]')
            .boundingBox();
        check(
            'its panel takes most of the screen',
            phoneBox.height > 700 && phoneBox.y + phoneBox.height <= 845,
            JSON.stringify(phoneBox),
        );
        await page.screenshot({ path: `${SHOTS}/studio-390-sheet.png` });
        await page.keyboard.press('Escape');
        await page
            .locator('[data-test="music-sheet"]')
            .waitFor({ state: 'hidden' });
        await page.locator('[data-test="music-view-check"]').click();
        await page.locator('[data-test="music-sound-check"]').waitFor();
        check('sound check fits a phone too', !(await sideways()));
        await page.screenshot({ path: `${SHOTS}/studio-390-check.png` });
        await page.evaluate(() =>
            localStorage.removeItem('zyrenn.music.level'),
        );
    },
    { width: 1440, height: 900, canvas: false },
);
tinker(
    `App\\Models\\Music\\Song::where('title', ${JSON.stringify(TITLE)})->forceDelete(); App\\Models\\Drive\\DriveFile::where('name', 'like', 'upload-${RUN}%')->get()->each->delete();`,
);
process.exit(failed ? 1 : 0);
