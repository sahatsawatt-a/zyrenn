// Music (#132): a new song has drums and a piano; steps tapped are hits, the
// song plays and its place moves on, notes are put on the roll and drawn
// out, a note tapped goes, the computer's keys play the piano at once, and
// what is played while recording is written into the track; undo takes the
// last change back; it all saves, and goes to the Drive as a WAV. Then on a
// phone: nothing wider than the screen, pads for the drums. Then a take
// recorded from the (pretend) microphone, placed, moved, trimmed, deleted.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
    KEPT,
    SHOTS,
    makeNote,
    open,
    removeAt,
    runBoard,
    steady,
    tinker,
    until,
} from './harness.mjs';

const RUN = Date.now().toString().slice(-6);

// What the pretend microphone sings, round and round: A4, a rest, C5, a rest
const TUNE = join(KEPT, `tune-${RUN}.wav`);
execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    "aevalsrc='0.3*between(mod(t,1.6),0,0.6)*sin(2*PI*440*t)+0.3*between(mod(t,1.6),0.8,1.4)*sin(2*PI*523.25*t)':s=48000:d=16",
    '-ac',
    '1',
    TUNE,
]);
process.on('exit', () => rmSync(TUNE, { force: true }));
const TITLE = `Groove ${RUN}`;

const contentOf = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Music\\Song::where('ref_id', '${ref}')->value('content'));`,
        ),
    );

const failedDesk = await runBoard(
    '/songs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const savedHere = () =>
            until(
                async () =>
                    (await byTest('music-save-state').getAttribute(
                        'data-state',
                    )) === 'saved',
                { timeout: 10000 },
            );

        // ------------------------------------------------------ A new one
        await page.getByRole('button', { name: 'New song' }).first().click();
        await page.waitForURL(/\/songs\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/songs/${ref}`));
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('name', '${TITLE}.wav')->get()->each->forceDelete(); echo 'ok';`,
            ),
        );

        // The recorded instruments' notes, as the page fetches them
        const samples = [];
        page.on('response', (response) => {
            if (response.url().includes('/music-samples/')) {
                samples.push(response.status());
            }
        });

        await byTest('music-title').fill(TITLE);

        // ------------------------------------------------- Simple, to begin
        await page.evaluate(() =>
            localStorage.removeItem('zyrenn.music.guide'),
        );
        await byTest('music-level-simple').click();
        check(
            'Simple shows a guide, its first step to make a beat, and hides the finer settings',
            (await byTest('music-guide').isVisible()) &&
                (await byTest('music-guide-show-beat').isVisible()) &&
                (await byTest('music-parts').count()) === 0,
        );
        check(
            'a new song has a drum kit and a piano, the drums open on their steps',
            (await byTest('music-track').count()) === 2 &&
                (await byTest('music-steps').isVisible()) &&
                (await byTest('music-pads').isVisible()),
        );

        // ---------------------------------------------------------- Steps
        const step = (drum, at) =>
            page.locator(
                `[data-test="music-step"][data-drum="${drum}"][data-step="${at}"]`,
            );
        for (const at of [0, 8]) {
            await step(36, at).click();
        }
        await step(38, 4).click();
        await step(38, 12).click();
        await step(42, 2).click();
        await step(42, 2).click();
        check(
            'a step tapped is a hit, tapped again it goes',
            (await step(36, 0).getAttribute('aria-pressed')) === 'true' &&
                (await step(42, 2).getAttribute('aria-pressed')) === 'false',
        );

        // ---------------------------------------------------------- Playing
        await byTest('music-play').click();
        await soon(
            'it plays: its place moves on and the playhead is drawn',
            async () =>
                (await byTest('music-position').innerText()) !== '1.1' &&
                (await byTest('music-playhead').count()) > 0,
            async () => byTest('music-position').innerText(),
        );
        await soon(
            'the piano is the recorded grand: its notes are fetched and found',
            async () =>
                samples.length >= 1 &&
                samples.every((status) => status === 200),
            () =>
                `${samples.length} fetched: ${[...new Set(samples)].join(', ')}`,
        );
        await soon(
            'the device says how long from a key to the sound',
            async () =>
                /\d+ ms/.test(await byTest('music-latency').innerText()),
            async () => byTest('music-latency').innerText(),
        );
        await page.screenshot({ path: `${SHOTS}/music-playing.png` });

        // Pause holds the place; Play carries on from it; Stop goes back
        await byTest('music-play').click();
        const held = await byTest('music-position').innerText();
        check(
            'paused, it holds its place',
            (await byTest('music-play').getAttribute('aria-pressed')) ===
                'false' && held !== '1.1',
            held,
        );
        await byTest('music-play').click();
        await soon('Play carries on from where it was paused', async () => {
            const [bar, beat] = (await byTest('music-position').innerText())
                .split('.')
                .map(Number);
            const [heldBar, heldBeat] = held.split('.').map(Number);

            return bar * 4 + beat > heldBar * 4 + heldBeat || bar < heldBar;
        });
        await byTest('music-stop').click();
        check(
            'stopped, it goes back to the start',
            (await byTest('music-position').innerText()) === '1.1' &&
                (await byTest('music-stop').isDisabled()),
        );

        // ------------------------------------------------------ The roll
        await page
            .locator('[data-test="music-track"][data-track="piano"]')
            .locator('[data-test="music-track-pick"]')
            .click();
        const surface = byTest('music-roll-surface');
        await surface.waitFor();
        const notes = byTest('music-note');
        const box = await surface.boundingBox();
        // A row for C5 (72) is the 25th from the top, at 14 px each
        const rowY = (p) => box.y + (96 - p) * 14 + 7;

        // Pressed and drawn out over two beats, from the second beat
        await page.mouse.move(box.x + 64 + 4, rowY(72));
        await page.mouse.down();
        await page.mouse.move(box.x + 64 + 120, rowY(72), { steps: 6 });
        await page.mouse.up();
        const drawn = notes.first();
        check(
            'a note pressed on the roll is put there and drawn out on the grid',
            (await notes.count()) === 1 &&
                (await drawn.getAttribute('data-pitch')) === '72' &&
                (await drawn.getAttribute('data-start')) === '1' &&
                Math.round((await drawn.boundingBox()).width) === 128,
            `${await notes.count()} notes, ${Math.round((await drawn.boundingBox())?.width ?? 0)} px`,
        );

        await page.mouse.click(box.x + 4 * 64 + 4, rowY(67));
        await notes.nth(1).waitFor();
        await notes.nth(1).click({ position: { x: 4, y: 5 } });
        await soon(
            'a note tapped is taken away',
            async () => (await notes.count()) === 1,
        );

        // ------------------------------------------------ The computer's keys
        const key = (p) =>
            page.locator(`[data-test="music-key"][data-pitch="${p}"]`);
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.down('d');
        await soon('the computer’s D plays E4 at once', async () =>
            ((await key(64).getAttribute('class')) ?? '').includes(
                'bg-primary',
            ),
        );
        await page.keyboard.up('d');

        // ------------------------------------------------- Tapping a tempo
        const tempoBefore = contentOf(ref).tempo;
        await byTest('music-song-settings').click();
        await byTest('music-tap-tempo').waitFor();
        // Five taps half a second apart, in the page: the rhythm is the input
        await page.evaluate(async () => {
            const button = document.querySelector(
                '[data-test="music-tap-tempo"]',
            );

            for (let n = 0; n < 5; n++) {
                button.click();
                await new Promise((done) => setTimeout(done, 500));
            }
        });
        const tapTempo = Number(await byTest('music-tempo').inputValue());
        check(
            'five taps half a second apart set the song to 120 a minute',
            Math.abs(tapTempo - 120) <= 2 &&
                /1[12]\d bpm/.test(await byTest('music-tap-tempo').innerText()),
            `${tapTempo} (${await byTest('music-tap-tempo').innerText()})`,
        );
        await savedHere();
        check(
            'and the song keeps it',
            Math.abs(contentOf(ref).tempo - 120) <= 2,
            String(contentOf(ref).tempo),
        );
        await page.keyboard.press('Escape');
        await byTest('music-tempo').fill(String(tempoBefore));
        await byTest('music-tempo').press('Tab');
        await savedHere();

        // ------------------------------------------------- Counting in
        // How long after Record the song starts moving: the count-in's bars,
        // then a beat for the place to read 1.2
        const untilMoving = async (bars) => {
            await byTest('music-song-settings').click();
            await byTest(`music-count-in-${bars}`).click();
            await page.keyboard.press('Escape');
            const began = Date.now();
            await byTest('music-record').click();
            await until(
                async () =>
                    (await byTest('music-position').innerText()) !== '1.1',
                { timeout: 20000 },
            );
            const took = (Date.now() - began) / 1000;
            await byTest('music-record').click();
            await until(
                async () =>
                    (await byTest('music-record').getAttribute(
                        'aria-pressed',
                    )) === 'false' &&
                    (await byTest('music-position').innerText()) === '1.1',
                { timeout: 10000 },
            );

            return took;
        };
        const oneBar = await untilMoving(1);
        const twoBars = await untilMoving(2);
        const song = contentOf(ref);
        const bar = (song.beats * 60) / song.tempo;
        check(
            'two bars of clicks before recording take one bar longer than one',
            Math.abs(twoBars - oneBar - bar) < 0.4,
            `1 bar ${oneBar.toFixed(2)} s, 2 bars ${twoBars.toFixed(2)} s, a bar at ${song.tempo} bpm in ${song.beats} is ${bar.toFixed(2)} s`,
        );

        // ------------------------------------------------ The click's volume
        // Chosen in the song's settings and kept in this browser
        await byTest('music-song-settings').click();
        await byTest('music-click-level-loud').click();
        await page.keyboard.press('Escape');
        await byTest('music-song-settings').click();
        check(
            'a louder click is chosen and kept in this browser',
            (await byTest('music-click-level-loud').getAttribute(
                'aria-pressed',
            )) === 'true' &&
                (await page.evaluate(() =>
                    localStorage.getItem('music.clickLevel'),
                )) === '6',
        );
        await byTest('music-click-level-normal').click();
        await page.keyboard.press('Escape');

        // How loud the click itself comes out at each step, rendered with
        // the app's own click (the dev server's modules: not on a build)
        if (!process.env.APP_URL) {
            const peaks = await page.evaluate(async () => {
                const path =
                    '/resources/js/features/music/engine/instruments.ts';
                const source = await (await fetch(path)).text();
                const tonePath = source.match(
                    /from\s+["'](\/node_modules\/\.vite\/deps\/tone\.js[^"']*)["']/,
                )?.[1];
                const Tone = await import(tonePath);
                const { makeClick } = await import(path);
                const peakAt = async (db) => {
                    const sound = await Tone.Offline(() => {
                        const click = makeClick();
                        click.output.toDestination();
                        click.level(db);
                        click.click(0.01, true);
                    }, 0.1);
                    const wave = sound.getChannelData(0);

                    return wave.reduce(
                        (most, x) => Math.max(most, Math.abs(x)),
                        0,
                    );
                };

                return {
                    quiet: await peakAt(-12),
                    soft: await peakAt(-6),
                    normal: await peakAt(0),
                    loud: await peakAt(6),
                };
            });
            const db = (a, b) => 20 * Math.log10(a / b);
            check(
                'each step is 6 dB from the next in the click itself',
                [
                    db(peaks.soft, peaks.quiet),
                    db(peaks.normal, peaks.soft),
                    db(peaks.loud, peaks.normal),
                ].every((step) => Math.abs(step - 6) < 0.5),
                `peaks ${Object.entries(peaks)
                    .map(([name, peak]) => `${name} ${peak.toFixed(4)}`)
                    .join(', ')}`,
            );
        }

        // ----------------------------------------------------- Recording
        await byTest('music-song-settings').click();
        await byTest('music-count-in-0').click();
        await page.keyboard.press('Escape');
        await byTest('music-record').click();
        await until(
            async () => (await byTest('music-position').innerText()) !== '1.1',
        );
        await page.keyboard.down('g');
        await page.waitForTimeout(400);
        await page.keyboard.up('g');
        await byTest('music-record').click();
        await soon(
            'what is played while recording is written into the track',
            async () =>
                (await notes.count()) === 2 &&
                (await page
                    .locator('[data-test="music-note"][data-pitch="67"]')
                    .count()) === 1,
            async () => `${await notes.count()} notes`,
        );

        // --------------------------------------------------- Undo, saving
        await page.keyboard.press('ControlOrMeta+z');
        await soon(
            'undo takes the recorded note back',
            async () => (await notes.count()) === 1,
        );
        await savedHere();
        await soon(
            'it saves: the title, the hits and the note',
            async () => {
                const content = contentOf(ref);
                const [drums, piano] = content.tracks;

                return (
                    tinker(
                        `echo App\\Models\\Music\\Song::where('ref_id', '${ref}')->value('title');`,
                    ) === TITLE &&
                    drums.notes.length === 4 &&
                    piano.notes.length === 1 &&
                    piano.notes[0].p === 72 &&
                    piano.notes[0].d === 2
                );
            },
            async () =>
                JSON.stringify(contentOf(ref).tracks.map((t) => t.notes)),
            { timeout: 10000 },
        );

        // ---------------------------------------------------------- Export
        await byTest('music-export').click();
        await byTest('music-export-wav').click();
        await soon(
            'Export puts a WAV of it in the Drive',
            async () =>
                (await page.getByText(`Saved “${TITLE}.wav”`).count()) > 0,
            '',
            { timeout: 20000 },
        );
        check(
            'the WAV is the whole song and a little after',
            Number(
                tinker(
                    `echo App\\Models\\Drive\\DriveFile::where('name', '${TITLE}.wav')->latest('id')->value('size');`,
                ),
            ) >
                44100 * 2 * 2 * 9,
        );

        // ------------------------------------------------- Background sound
        await byTest('music-add-track').click();
        await byTest('music-add-noise').click();
        await soon(
            'a background track offers its sound, its level and a switch, and no keys',
            async () =>
                (await byTest('music-noise').count()) === 1 &&
                (await byTest('music-noise-on').count()) === 1 &&
                (await byTest('music-roll').count()) === 0,
        );
        await byTest('music-noise-kind').click();
        await page
            .getByRole('option', { name: 'Brown noise, deepest' })
            .click();
        await byTest('music-noise-on').click();
        await soon(
            'its sound and its switch are kept with the song',
            async () => {
                const noise = contentOf(ref).tracks.find(
                    (one) => one.kind === 'noise',
                );

                return noise?.instrument === 'brown' && noise.mute === true;
            },
            '',
            { timeout: 10000 },
        );

        // ------------------------------------------- Recordings that won't load
        // Nothing the browser can read, so the instrument falls back to its
        // stand-in; said, on Play and on Export, rather than just sounding worse
        const unreadable = (route) =>
            route.fulfill({ status: 200, body: 'not sound' });
        await page.route('**/music-samples/**', unreadable);
        await page.reload();
        await byTest('music-play').click();
        await soon(
            'Play says when an instrument’s recordings couldn’t load',
            async () =>
                (await page.getByText('couldn’t load, so a simpler').count()) >
                0,
            '',
            { timeout: 15000 },
        );
        await byTest('music-stop').click();
        // (afresh, so what Export says isn't what Play left on the screen)
        await page.reload();
        await byTest('music-export').click();
        await byTest('music-export-wav').click();
        await soon(
            'so does Export',
            async () =>
                (await page.getByText('couldn’t load, so a simpler').count()) >
                0,
            '',
            { timeout: 20000 },
        );
        await soon(
            'and the song still exports',
            async () =>
                (await page.getByText(`Saved “${TITLE}.wav”`).count()) > 0,
            '',
            { timeout: 20000 },
        );
        await page.unroute('**/music-samples/**', unreadable);
        await page.reload();
        await page.screenshot({ path: `${SHOTS}/music.png` });

        // ------------------------------------------------------ In a note
        const note = await makeNote(
            ctx,
            `Song note ${RUN}`,
            `The groove:\n\n\`\`\`song\nref: ${ref}\ntitle: ${TITLE}\n\`\`\`\n`,
        );
        await open(page, `${new URL(page.url()).origin}/notes/${note}`);
        const block = byTest('song-block');
        await block.waitFor();
        await soon(
            'a song shown in a note says what it is',
            async () =>
                (await block.innerText()).includes(TITLE) &&
                (await block.innerText()).includes('3 tracks'),
            () => block.innerText(),
        );
        await byTest('song-block-play').click();
        await soon(
            'it plays there, its place moving along',
            async () =>
                Number(
                    /width:\s*([\d.]+)%/.exec(
                        (await byTest('song-block-progress').getAttribute(
                            'style',
                        )) ?? '',
                    )?.[1] ?? 0,
                ) > 0,
        );
        await byTest('song-block-play').click();
        await soon(
            'and stops',
            async () =>
                (await byTest('song-block-play').getAttribute(
                    'aria-pressed',
                )) === 'false',
        );

        // ------------------------------------------- Patterns and chords
        await open(page, `${new URL(page.url()).origin}/songs/${ref}`);
        await byTest('music-steps').waitFor();
        await byTest('music-pattern').click();
        await page
            .locator('[data-test="music-pattern-pick"][data-pattern="Rock"]')
            .click();
        await soon(
            'a rock pattern fills every bar, the last a fill',
            async () => {
                const [drums] = contentOf(ref).tracks;
                const kicks = drums.notes
                    .filter((note) => note.p === 36 && note.t < 4)
                    .map((note) => note.t);

                return (
                    JSON.stringify(kicks) === '[0,1.5,2]' &&
                    drums.notes.filter((note) => note.p === 38 && note.t >= 14)
                        .length > 3
                );
            },
            async () => `${contentOf(ref).tracks[0].notes.length} hits`,
            { timeout: 10000 },
        );

        await page
            .locator('[data-test="music-track"][data-track="piano"]')
            .locator('[data-test="music-track-pick"]')
            .click();
        await page.locator('[data-test="music-chord"][data-chord="C"]').hover();
        await page.mouse.down();
        await soon('a chord pad plays its notes at once, all held', async () =>
            (
                await Promise.all(
                    [60, 64, 67].map(async (p) =>
                        (
                            (await page
                                .locator(
                                    `[data-test="music-key"][data-pitch="${p}"]`,
                                )
                                .getAttribute('class')) ?? ''
                        ).includes('bg-primary'),
                    ),
                )
            ).every(Boolean),
        );
        await page.mouse.up();

        await byTest('music-write-chords').click();
        await byTest('music-write-chords-go').click();
        await soon(
            'Write chords puts I – V – vi – IV and a bass under it into new tracks',
            async () => {
                const tracks = contentOf(ref).tracks;
                const chords = tracks.find((track) => track.name === 'Chords');
                const bass = tracks.find((track) => track.name === 'Bass');
                const first = chords?.notes
                    ?.filter((note) => note.t === 0)
                    .map((note) => note.p);

                return (
                    JSON.stringify(first) === '[60,64,67]' &&
                    chords.notes.some(
                        (note) => note.t === 4 && note.p === 55,
                    ) &&
                    bass?.notes?.[0]?.p === 36
                );
            },
            async () =>
                JSON.stringify(
                    contentOf(ref).tracks.map((track) => [
                        track.name,
                        track.notes?.length,
                    ]),
                ),
            { timeout: 10000 },
        );
        await page.screenshot({ path: `${SHOTS}/music-chords.png` });

        // ------------------------------------------- Strummed, as a guitar plays
        await byTest('music-write-chords').click();
        await byTest('music-played').first().click();
        await page.getByRole('option', { name: /^Ballad\s*D-DU-UDU/ }).click();
        await soon(
            'a strum shows its steps on a grid',
            async () => (await byTest('music-strum-cell').count()) === 8,
        );
        // Its second step tapped from a rest to a down: D D DU-UDU
        await byTest('music-strum-cell').nth(1).click();
        check(
            'a step tapped changes the pattern’s text',
            (await byTest('music-pattern-text').first().inputValue()) ===
                'DDDU-UDU',
            await byTest('music-pattern-text').first().inputValue(),
        );
        await page.getByPlaceholder('Name it').first().fill(`Push ${RUN}`);
        await byTest('music-pattern-save').first().click();
        await soon(
            'it is kept in My patterns',
            async () =>
                tinker(
                    `echo App\\Models\\Music\\SongPattern::where('name', 'Push ${RUN}')->value('text');`,
                ) === 'DDDU-UDU',
        );
        afterwards(() =>
            tinker(
                `App\\Models\\Music\\SongPattern::where('name', 'Push ${RUN}')->delete(); echo 'ok';`,
            ),
        );
        const tracksBefore = contentOf(ref).tracks.length;
        await byTest('music-write-chords-go').click();
        await soon(
            'written in, the chords are strummed on a guitar, down and up',
            async () => {
                const tracks = contentOf(ref).tracks;
                const guitar =
                    tracks.length > tracksBefore ? tracks[tracksBefore] : null;
                const starts = new Set(
                    guitar?.notes?.map((note) => Math.floor(note.t * 2) / 2),
                );

                return (
                    guitar?.instrument === 'guitar' &&
                    starts.has(0) &&
                    starts.has(0.5) &&
                    starts.has(1.5)
                );
            },
            async () =>
                JSON.stringify(
                    contentOf(ref).tracks.at(-2)?.notes?.slice(0, 8),
                ),
            { timeout: 10000 },
        );

        await page.screenshot({ path: `${SHOTS}/music-strummed.png` });

        // ------------------------------------------- Fingerstyle, as tab
        await byTest('music-write-chords').click();
        await byTest('music-played').first().click();
        await page
            .getByRole('option', { name: /^Folk fingerpicking\s*T1 3 2 1/ })
            .click();
        await soon(
            'a picking pattern shows as tab, a row a string',
            async () => (await byTest('music-pick-cell').count()) === 8 * 7,
        );
        // The high E added to its second step: played with the G
        await byTest('music-pick-cell').nth(1).click();
        check(
            'a string tapped joins the step',
            (await byTest('music-pattern-text').first().inputValue()) ===
                'T1 3+1 2 1 T2 3 2 1',
            await byTest('music-pattern-text').first().inputValue(),
        );
        await byTest('music-write-chords').click();
        await soon(
            'Write chords closes again',
            async () => (await byTest('music-pick-grid').count()) === 0,
        );

        // ------------------------------------------- Where to start, going round
        const ruler = byTest('music-ruler').first();
        await ruler.scrollIntoViewIfNeeded();
        const across = await ruler.boundingBox();
        const barWide = across.width / 4;
        await page.mouse.click(
            across.x + barWide * 2.5,
            across.y + across.height / 2,
        );
        await soon(
            'a tap on the ruler starts from that bar',
            async () => (await byTest('music-position').innerText()) === '3.1',
        );
        await byTest('music-play').click();
        await until(
            async () => (await byTest('music-position').innerText()) !== '3.1',
        );
        await byTest('music-stop').click();
        await soon(
            'stopped, it is back where it starts',
            async () => (await byTest('music-position').innerText()) === '3.1',
        );

        // Measured again: clicking Play may have scrolled the page
        await ruler.scrollIntoViewIfNeeded();
        const here = await ruler.boundingBox();
        await page.mouse.move(here.x + barWide * 1.5, here.y + here.height / 2);
        await page.mouse.down();
        await page.mouse.move(
            here.x + barWide * 2.5,
            here.y + here.height / 2,
            { steps: 4 },
        );
        await page.mouse.up();
        await soon(
            'dragged across bars 2 and 3, they go round',
            async () =>
                (await byTest('music-loop-clear').innerText()).replace(
                    /\s/g,
                    '',
                ) === '2–3' &&
                (await byTest('music-position').innerText()) === '2.1',
        );
        await byTest('music-loop-clear').click();

        await byTest('music-position').click();
        await byTest('music-position-input').fill('4');
        await page.keyboard.press('Enter');
        await soon(
            'a bar typed is where it starts',
            async () => (await byTest('music-position').innerText()) === '4.1',
        );
        await byTest('music-position').click();
        await byTest('music-position-input').fill('1');
        await page.keyboard.press('Enter');

        // ------------------------------------------------- Words to sing
        await byTest('music-level-full').click();
        await byTest('music-lyrics-edit').click();
        await byTest('music-lyrics-text').fill(
            'Line one\nLine two\nLine three',
        );
        await byTest('music-lyrics-place').click();
        for (let i = 0; i < 3; i++) {
            await page.waitForTimeout(700);
            await byTest('music-lyrics-tap').dispatchEvent('pointerdown');
        }
        await soon(
            'each line tapped along is placed where it was heard, in order',
            async () => {
                const lyrics = contentOf(ref).lyrics ?? [];

                return (
                    lyrics.length === 3 &&
                    lyrics.every((line) => line.t !== null) &&
                    lyrics[0].t < lyrics[1].t &&
                    lyrics[1].t < lyrics[2].t
                );
            },
            async () => JSON.stringify(contentOf(ref).lyrics),
            { timeout: 10000 },
        );
        // Each line where it is: typed, nudged, or all spread evenly
        const lyricsOf = () => contentOf(ref).lyrics ?? [];
        await byTest('music-lyrics-place-at').nth(2).fill('3.1');
        await byTest('music-lyrics-place-at').nth(2).press('Tab');
        await byTest('music-lyrics-later').nth(2).click();
        await soon(
            'a line’s place typed as bar and beat, then nudged, is kept',
            async () => lyricsOf()[2]?.t === 8.25,
            async () => JSON.stringify(lyricsOf()),
            { timeout: 10000 },
        );
        await byTest('music-lyrics-spread').click();
        await byTest('music-lyrics-spread-every').fill('1');
        await byTest('music-lyrics-spread-go').click();
        await soon(
            'spread evenly, the lines go a bar apart without a tap',
            async () =>
                JSON.stringify(lyricsOf().map((line) => line.t)) === '[0,4,8]',
            async () => JSON.stringify(lyricsOf()),
            { timeout: 10000 },
        );
        // Parts written in, the lines kept keeping their places
        await byTest('music-lyrics-tab-write').click();
        await byTest('music-lyrics-text').fill(
            '[Verse]\nLine one\n\n[Chorus]\nLine two\nLine three',
        );
        await byTest('music-lyrics-tab-place').click();
        await soon(
            'written in parts, each line is in its part and keeps its place',
            async () =>
                JSON.stringify(
                    lyricsOf().map((line) => [line.part, line.t]),
                ) === '[["Verse",0],["Chorus",4],["Chorus",8]]',
            async () => JSON.stringify(lyricsOf()),
            { timeout: 10000 },
        );
        check(
            'and the parts show by name',
            (await byTest('music-lyrics-part-name').allInnerTexts()).join() ===
                'Verse,Chorus',
        );
        // Tapped from a line, a tap taken back
        await byTest('music-lyrics-tap-from').nth(1).click();
        await byTest('music-lyrics-tap').dispatchEvent('pointerdown');
        await soon('tapping from a line starts at that line', async () =>
            (await byTest('music-lyrics-tap').innerText()).includes('2 of 3'),
        );
        await byTest('music-lyrics-undo-tap').click();
        await soon('a tap taken back goes back a line', async () =>
            (await byTest('music-lyrics-tap').innerText()).includes('1 of 3'),
        );
        await page.getByRole('button', { name: 'Stop here' }).click();
        // One press, for someone who doesn't know any of that: pasted, fitted
        const barsBefore = contentOf(ref).bars;
        tinker(
            `$song = App\\Models\\Music\\Song::where('ref_id', '${ref}')->first(); $content = $song->content; $content['bars'] = 16; $content['sections'] = [['bar' => 1, 'name' => 'Intro'], ['bar' => 3, 'name' => 'Verse'], ['bar' => 7, 'name' => 'Chorus'], ['bar' => 11, 'name' => 'Verse 2'], ['bar' => 13, 'name' => 'Chorus']]; $song->update(['content' => $content]); echo 'ok';`,
        );
        await page.reload();
        await byTest('music-lyrics-edit').click();
        await byTest('music-lyrics-tab-write').click();
        await byTest('music-lyrics-text').fill(
            'First\nSecond\n\nSame\nAgain\n\nThird\n\nSame\nAgain',
        );
        await byTest('music-lyrics-fit').click();
        await soon(
            'one press puts each part in its section, the ones sung again in the choruses',
            async () =>
                JSON.stringify(
                    (contentOf(ref).lyrics ?? []).map((line) => [
                        line.part,
                        line.t,
                    ]),
                ) ===
                JSON.stringify([
                    ['Verse', 8],
                    ['Verse', 16],
                    ['Chorus', 24],
                    ['Chorus', 32],
                    ['Verse 2', 40],
                    ['Chorus', 48],
                    ['Chorus', 56],
                ]),
            async () => JSON.stringify(contentOf(ref).lyrics),
            { timeout: 10000 },
        );
        check(
            'it says where each part went, in bars',
            /Bars 3–6/.test(
                await byTest('music-lyrics-plan-note').first().innerText(),
            ),
            await byTest('music-lyrics-plan-note').first().innerText(),
        );
        await byTest('music-lyrics-listen-go').click();
        await soon(
            'listening, the line sung shows, and can be put right by ear',
            async () => (await byTest('music-lyrics-too-early').count()) > 0,
        );
        await byTest('music-lyrics-too-early').click();
        await soon('it says where the line went', async () =>
            /Moved later/.test(await byTest('music-lyrics-moved').innerText()),
        );
        await byTest('music-lyrics-listen-go').click();
        // A line fixed by ear isn't lost to Fit again without asking
        const fixedAt = () => contentOf(ref).lyrics?.map((line) => line.t);
        await until(
            async () =>
                fixedAt()?.includes(24.5) ||
                fixedAt()?.includes(16.5) ||
                fixedAt()?.includes(8.5),
            { timeout: 10000 },
        );
        const fixed = JSON.stringify(fixedAt());
        await byTest('music-lyrics-fit-again').click();
        await soon(
            'Fit again says what it would move, and asks',
            async () => (await byTest('music-lyrics-refit').count()) === 1,
        );
        await byTest('music-lyrics-refit-no').click();
        await steady(async () => JSON.stringify(fixedAt()));
        check(
            'kept, the line fixed by ear stays',
            JSON.stringify(fixedAt()) === fixed,
            JSON.stringify(fixedAt()),
        );
        await byTest('music-lyrics-fit-again').click();
        await byTest('music-lyrics-refit-yes').click();
        await soon(
            'told yes, the lines go back to the fit',
            async () => JSON.stringify(fixedAt()) !== fixed,
            async () => JSON.stringify(fixedAt()),
            { timeout: 10000 },
        );
        await byTest('music-lyrics-done').click();
        // The song as it was, for what comes after
        tinker(
            `$song = App\\Models\\Music\\Song::where('ref_id', '${ref}')->first(); $content = $song->content; $content['bars'] = ${barsBefore}; $content['sections'] = []; $song->update(['content' => $content]); echo 'ok';`,
        );
        await page.reload();
        await byTest('music-play').click();
        await soon(
            'playing, the line being sung shows, the next under it',
            async () =>
                /First|Second|Same|Again|Third/.test(
                    await byTest('music-lyrics-now').innerText(),
                ),
        );
        await byTest('music-stop').click();
        check(
            'the words have their own lane, a mark a line',
            (await byTest('music-lyric').count()) === 7,
        );

        await byTest('music-level-simple').click();

        // ---------------------------------- Full: every setting, for the practised
        // The guide ticked off what was done -- a beat, chords -- and is on the tune
        await soon(
            'the guide ticks off the beat and the chords, and is on to a tune',
            async () =>
                (await byTest('music-guide-step')
                    .nth(0)
                    .getAttribute('data-done')) === 'true' &&
                (await byTest('music-guide-step')
                    .nth(1)
                    .getAttribute('data-done')) === 'true' &&
                (await byTest('music-guide-show-tune').isVisible()),
        );
        await byTest('music-guide-show-tune').click();
        await soon('its "show me" picks an instrument to play', async () =>
            (
                await page
                    .locator('[data-test="music-track"][aria-current="true"]')
                    .innerText()
            ).includes('Piano'),
        );
        await byTest('music-level-full').click();
        await byTest('music-parts').click();
        await byTest('music-section-add').click();
        await page.keyboard.press('Escape');
        await soon(
            'a section named shows on the ruler',
            async () =>
                (
                    await byTest('music-section-mark').first().innerText()
                ).trim() === 'Intro',
        );

        await byTest('music-parts').click();
        await byTest('music-copy-from').fill('1');
        await byTest('music-copy-to').fill('2');
        await byTest('music-copy-target').fill('5');
        await byTest('music-copy-go').click();
        await page.keyboard.press('Escape');
        await soon(
            'bars copied onto bar 5 make the song longer, notes and all',
            async () => {
                const content = contentOf(ref);
                const [drums] = content.tracks;

                return (
                    content.bars === 6 &&
                    drums.notes.some((note) => note.t >= 16)
                );
            },
            async () => `${contentOf(ref).bars} bars`,
            { timeout: 10000 },
        );

        await byTest('music-song-settings').click();
        await byTest('music-tempo-add').click();
        await page.keyboard.press('Escape');
        await soon(
            'a tempo change is kept from its bar',
            async () => (contentOf(ref).tempos ?? []).length === 1,
            '',
            { timeout: 10000 },
        );

        const [midi] = await Promise.all([
            page.waitForEvent('download'),
            (async () => {
                await byTest('music-export').click();
                await byTest('music-export-midi').click();
            })(),
        ]);
        const midiPath = await midi.path();
        check(
            'Export gives a MIDI file of the notes',
            midi.suggestedFilename() === `${TITLE}.mid` &&
                readFileSync(midiPath).subarray(0, 4).toString() === 'MThd',
            midi.suggestedFilename(),
        );
        const before = contentOf(ref).tracks.length;
        await byTest('music-midi-file').setInputFiles(midiPath);
        await soon(
            'a MIDI file read back adds its tracks',
            async () => contentOf(ref).tracks.length > before,
            '',
            { timeout: 10000 },
        );

        // ------------------------------------- A long song: how far, and stop
        tinker(
            `$song = App\\Models\\Music\\Song::where('ref_id', '${ref}')->first(); $content = $song->content; $content['bars'] = 64; $content['tempo'] = 137; $content['tempos'] = [['bar' => 5, 'bpm' => 123.5, 'ramp' => true]]; $content['tracks'][1]['notes'] = array_map(fn ($beat) => ['p' => 60, 't' => $beat, 'd' => 1, 'v' => 0.8], range(0, 255)); $song->update(['content' => $content]); echo 'ok';`,
        );
        await page.reload();
        await byTest('music-export').click();
        await byTest('music-export-wav').click();
        await soon(
            'an export says how far it is, past pieces at any tempo',
            async () =>
                parseInt(
                    await byTest('music-export-progress').innerText(),
                    10,
                ) >= 8,
            '',
            { timeout: 60000 },
        );
        await byTest('music-export-stop').click();
        await soon(
            'stopped, it is ready to export again',
            async () => (await byTest('music-export').count()) === 1,
            '',
            { timeout: 20000 },
        );
        check(
            'and what was stopped is not saved',
            (await page.getByText('Saved “', { exact: false }).count()) === 0,
        );
    },
    { canvas: false },
);

const failedPhone = await runBoard(
    '/songs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);

        await page.getByRole('button', { name: 'New song' }).first().click();
        await page.waitForURL(/\/songs\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/songs/${ref}`));
        await byTest('music-steps').waitFor();

        // The very first play of the page from a later bar: it plays on
        await byTest('music-position').click();
        await byTest('music-position-input').fill('3');
        await page.keyboard.press('Enter');
        await byTest('music-play').click();
        await soon(
            'played first from bar 3, it plays on from there',
            async () =>
                /^3\.[2-4]$/.test(await byTest('music-position').innerText()),
            () => byTest('music-position').innerText(),
        );
        await byTest('music-stop').click();

        const wide = await steady(() =>
            page.evaluate(() => document.documentElement.scrollWidth),
        );
        check(
            'on a phone nothing is wider than the screen',
            wide <= 390,
            `${wide}px`,
        );
        check(
            'the drums are pads a finger can hit',
            (await byTest('music-pad').first().boundingBox()).height >= 48,
        );
        await byTest('music-step').first().click();
        check(
            'a step is tapped on',
            (await byTest('music-step')
                .first()
                .getAttribute('aria-pressed')) === 'true',
        );
        await page.screenshot({
            path: `${SHOTS}/music-phone.png`,
            fullPage: true,
        });
    },
    { width: 390, height: 844, canvas: false },
);

// ------------------------------------------------------------- Recording
// Chrome's own pretend microphone, which beeps: a take of it recorded into
// an audio track, saved to the Drive, placed on the song, moved and trimmed
const failedTakes = await runBoard(
    '/songs',
    async (ctx) => {
        const { page, check, soon, afterwards } = ctx;
        const byTest = (id) => page.locator(`[data-test="${id}"]`);
        const title = `Take ${RUN}`;

        await page.getByRole('button', { name: 'New song' }).first().click();
        await page.waitForURL(/\/songs\/[A-Za-z0-9]+$/);
        const ref = page.url().split('/').pop();
        afterwards(() => removeAt(page, `/songs/${ref}`));
        afterwards(() =>
            tinker(
                `App\\Models\\Drive\\DriveFile::where('name', 'like', '${title} - %')->get()->each->forceDelete(); echo 'ok';`,
            ),
        );
        await byTest('music-title').fill(title);

        await byTest('music-add-track').click();
        await byTest('music-add-audio').click();
        await byTest('music-takes').waitFor();
        await byTest('music-input-open').click();
        await soon(
            'the microphone is opened and named',
            async () => (await byTest('music-input').count()) > 0,
        );

        // Lined up: what the device says, until measured
        await byTest('music-calibrate').click();
        check(
            'it says how far takes are moved back, and that it is a guess until measured',
            /\d+ ms[\s\S]*a guess/.test(
                await byTest('music-round-trip').innerText(),
            ),
            await byTest('music-round-trip').innerText(),
        );
        await page.keyboard.press('Escape');

        // Four bars at 100 a minute: under ten seconds, once through
        await byTest('music-song-settings').click();
        await byTest('music-count-in-0').click();
        await page.keyboard.press('Escape');
        await byTest('music-record').click();
        await soon(
            'recording plays the song once through and stops at its end',
            async () =>
                (await byTest('music-record').getAttribute('aria-pressed')) ===
                'false',
            '',
            { timeout: 20000 },
        );
        const take = byTest('music-take');
        await soon(
            'the take is saved to the Drive and put on the track, drawn by its loudness',
            async () =>
                (await take.count()) === 1 &&
                ((await take.locator('path').getAttribute('d')) ?? '').length >
                    100,
            async () => `${await take.count()} takes`,
            { timeout: 20000 },
        );

        const before = Number(await take.getAttribute('data-at'));
        const box = await take.boundingBox();
        // Taken near its start: a whole song's take is wider than its box
        await page.mouse.move(box.x + 40, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 40 + 64, box.y + box.height / 2, {
            steps: 5,
        });
        await page.mouse.up();
        check(
            'a take dragged moves a beat along, on the sixteenths',
            Number(await take.getAttribute('data-at')) ===
                Math.round((before + 1) * 4) / 4,
            `${before} → ${await take.getAttribute('data-at')}`,
        );

        const end = byTest('music-take-end');
        await end.scrollIntoViewIfNeeded();
        const edge = await end.boundingBox();
        await page.mouse.move(edge.x + 2, edge.y + 10);
        await page.mouse.down();
        await page.mouse.move(edge.x - 126, edge.y + 10, { steps: 5 });
        await page.mouse.up();
        await until(
            async () =>
                (await byTest('music-save-state').getAttribute(
                    'data-state',
                )) === 'saved',
            { timeout: 10000 },
        );
        await soon(
            'its end dragged in leaves the end out, and it is kept',
            async () => {
                const [, , audio] = contentOf(ref).tracks;
                const kept = audio?.takes?.[0];

                return (
                    !!kept &&
                    kept.at === Number(await take.getAttribute('data-at')) &&
                    kept.length > 0.5 &&
                    kept.length < (box.width / 64) * 0.6 &&
                    tinker(
                        `echo App\\Models\\Drive\\DriveFile::where('ref_id', '${kept.file}')->value('mime');`,
                    ).includes('wav')
                );
            },
            async () => JSON.stringify(contentOf(ref).tracks[2]?.takes),
            { timeout: 10000 },
        );
        await page.screenshot({ path: `${SHOTS}/music-takes.png` });

        // The tune it sang, heard as notes in a new track
        await take.scrollIntoViewIfNeeded();
        await take.click({ position: { x: 40, y: 20 } });
        await byTest('music-take-notes').click();
        const tuneOf = () =>
            contentOf(ref).tracks.find((track) =>
                track.name.startsWith('Tune from'),
            );
        await soon(
            'Turn into notes hears A4 and C5 in what was sung, in a new track',
            async () => {
                const pitches = new Set(tuneOf()?.notes?.map((note) => note.p));

                return pitches.has(69) && pitches.has(72) && pitches.size <= 3;
            },
            async () => JSON.stringify(tuneOf()?.notes?.slice(0, 6)),
            { timeout: 15000 },
        );
        await page
            .locator('[data-test="music-track"]')
            .filter({ hasText: /^Recording/ })
            .locator('[data-test="music-track-pick"]')
            .click();
        await take.scrollIntoViewIfNeeded();
        await take.click({ position: { x: 40, y: 20 } });
        await byTest('music-take-delete').click();
        check('a take picked can be deleted', (await take.count()) === 0);
    },
    {
        canvas: false,
        args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-audio-capture=${TUNE}`,
        ],
    },
);

process.exitCode = failedDesk || failedPhone || failedTakes ? 1 : 0;
