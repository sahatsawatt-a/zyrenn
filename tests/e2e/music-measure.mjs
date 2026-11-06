// Measuring what the Music app makes, from outside it: a test song seeded on the
// account, its WAV exports copied out of the Drive, and ffmpeg's own EBU R128 meter.
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { KEPT, tinker } from './harness.mjs';

const APP_CONTAINER = 'zyrenn-app-1';
const email = process.env.E2E_EMAIL ?? 'test@example.com';

/** A song on the test account: its ref_id. */
export const seedSong = (title, content) => {
    const json = Buffer.from(JSON.stringify(content)).toString('base64');

    return tinker(
        `$u = App\\Models\\User::where('email', '${email}')->firstOrFail(); $s = new App\\Models\\Music\\Song(['title' => '${title}']); $s->user_id = $u->id; $s->content = App\\Support\\Music\\SongContent::clean(json_decode(base64_decode('${json}'), true)); $s->save(); echo $s->ref_id;`,
    );
};

/** Its content replaced while no page has it open. */
export const setSong = (ref, content) => {
    const json = Buffer.from(JSON.stringify(content)).toString('base64');

    return tinker(
        `$s = App\\Models\\Music\\Song::where('ref_id', '${ref}')->firstOrFail(); $s->content = App\\Support\\Music\\SongContent::clean(json_decode(base64_decode('${json}'), true)); $s->save(); echo 'ok';`,
    );
};

/** What is kept of it now. */
export const keptSong = (ref) =>
    JSON.parse(
        tinker(
            `echo json_encode(App\\Models\\Music\\Song::where('ref_id', '${ref}')->firstOrFail()->content);`,
        ),
    );

export const deleteSong = (ref) =>
    tinker(
        `App\\Models\\Music\\Song::where('ref_id', '${ref}')->first()?->delete(); echo 'ok';`,
    );

/** ffmpeg's reading of a file: its own meter, not the app's. */
export const ffmpegLoudness = (file) => {
    const { stderr } = spawnSync(
        'ffmpeg',
        [
            '-hide_banner',
            '-nostats',
            '-i',
            file,
            '-af',
            'ebur128=peak=true',
            '-f',
            'null',
            '-',
        ],
        { encoding: 'utf8' },
    );
    const summary = stderr.slice(stderr.lastIndexOf('Summary:'));
    const number = (pattern) => Number(pattern.exec(summary)?.[1]);

    return {
        integrated: number(/I:\s+(-?[\d.]+) LUFS/),
        range: number(/LRA:\s+(-?[\d.]+) LU/),
        truePeak: number(/Peak:\s+(-?[\d.]+) dBFS/),
    };
};

/**
 * Exports what the page has open as a WAV, into the Drive of this test account,
 * and copies it out to be read here. Returns the path; tidy() takes them all away.
 */
export const exporter = ({ page, soon, title, run, afterwards }) => {
    const files = `App\\Models\\Drive\\DriveFile::where('name', 'like', '${title}%')`;

    afterwards(() => tinker(`${files}->get()->each->delete(); echo 'ok';`));

    return async (name) => {
        const before = tinker(`echo ${files}->max('id') ?? 0;`);
        await page.locator('[data-test="music-export"]').click();
        await page.locator('[data-test="music-export-wav"]').click();
        await soon(
            `the ${name} export reaches the Drive`,
            async () => tinker(`echo ${files}->max('id') ?? 0;`) !== before,
            '',
            { timeout: 180000 },
        );

        // Never measure the file before this one and call that a result
        if (tinker(`echo ${files}->max('id') ?? 0;`) === before) {
            throw new Error(`the ${name} export never reached the Drive`);
        }

        const path = tinker(
            `echo Illuminate\\Support\\Facades\\Storage::disk(App\\Models\\Drive\\DriveFile::DISK)->path(${files}->latest('id')->first()->path);`,
        );
        const file = join(KEPT, `measure-${run}-${name}.wav`);
        spawnSync('docker', ['cp', `${APP_CONTAINER}:${path}`, file]);
        afterwards(() => rmSync(file, { force: true }));

        return file;
    };
};

/** The rate samplesOf gives, whatever the file's. */
export const RATE = 48000;

/** A stereo WAV's two sides, as ffmpeg decodes them. */
export const samplesOf = (file) => {
    const { stdout } = spawnSync(
        'ffmpeg',
        [
            '-hide_banner',
            '-loglevel',
            'error',
            '-i',
            file,
            '-f',
            'f32le',
            '-ac',
            '2',
            '-ar',
            String(RATE),
            '-',
        ],
        { maxBuffer: 1024 * 1024 * 1024 },
    );
    const both = new Float32Array(
        stdout.buffer.slice(
            stdout.byteOffset,
            stdout.byteOffset + (stdout.length - (stdout.length % 4)),
        ),
    );
    const left = new Float32Array(both.length / 2);
    const right = new Float32Array(both.length / 2);

    for (let at = 0; at < left.length; at++) {
        left[at] = both[at * 2];
        right[at] = both[at * 2 + 1];
    }

    return { left, right };
};

/** How loud, in dB, between two times in seconds. */
export const dbBetween = (samples, from, to) => {
    const part = samples.subarray(
        Math.round(from * RATE),
        Math.round(to * RATE),
    );
    const sum = part.reduce((all, sample) => all + sample * sample, 0);

    return 10 * Math.log10(sum / Math.max(1, part.length) + 1e-12);
};

/** The pitch, in Hz, between two times, by how often the sound crosses zero upward. */
export const pitchBetween = (samples, from, to) => {
    const part = samples.subarray(
        Math.round(from * RATE),
        Math.round(to * RATE),
    );
    const crossings = [];

    for (let at = 1; at < part.length; at++) {
        if (part[at - 1] < 0 && part[at] >= 0) {
            crossings.push(at - part[at] / (part[at] - part[at - 1]));
        }
    }

    return crossings.length < 2
        ? 0
        : ((crossings.length - 1) * RATE) / (crossings.at(-1) - crossings[0]);
};

/** When sound first rises above a level after a time, in seconds. */
export const onsetAfter = (samples, from, level = 0.02) => {
    for (let at = Math.round(from * RATE); at < samples.length; at++) {
        if (Math.abs(samples[at]) >= level) {
            return at / RATE;
        }
    }

    return null;
};
