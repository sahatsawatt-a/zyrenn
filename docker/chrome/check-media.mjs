/**
 * What ffmpeg makes for a check: its film as MP4, the waits on the site cut
 * out of it and its page's sound laid in, and a recording given as its
 * microphone as the WAV Chrome takes.
 */

import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import ffmpeg from 'ffmpeg-static';
import { CUT_FROM, CUT_KEEP } from './check-limits.mjs';
import { CHANNELS, RATE } from './sound.mjs';

/**
 * The stretches to cut from a film, from the waits noted in it: each long
 * enough, overlapping ones joined, the last moment of each kept.
 */
export function cutsOf(waits, whole = []) {
    return joinedSpans([
        ...joinedSpans(waits)
            .filter(([from, to]) => to - from >= CUT_FROM)
            .map(([from, to]) => [from, to - CUT_KEEP]),
        // Steps done but not filmed: out, all of them
        ...whole,
    ]);
}

/** Spans of a film, in order, those that meet or overlap made one. */
function joinedSpans(spans) {
    const joined = [];

    for (const [from, to] of [...spans].sort((a, b) => a[0] - b[0])) {
        const last = joined.at(-1);

        if (last && from <= last[1]) {
            last[1] = Math.max(last[1], to);
        } else {
            joined.push([from, to]);
        }
    }

    return joined;
}

/** Where a moment of a film falls once `cuts` are taken out of it. */
export const afterCuts = (at, cuts) =>
    cuts.reduce(
        (moved, [from, to]) =>
            at <= from ? moved : moved - (Math.min(at, to) - from),
        at,
    );
/**
 * How long a recording is, in ms, as its file says; null when it doesn't
 * say. ffmpeg tells it while saying it was given no output.
 */
export async function lengthOf(file) {
    const said = await run(ffmpeg, ['-hide_banner', '-i', file]).then(
        (done) => String(done.stderr),
        (failed) => String(failed.stderr ?? ''),
    );
    const found = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(said);

    return found
        ? Math.round(
              (Number(found[1]) * 3600 +
                  Number(found[2]) * 60 +
                  Number(found[3])) *
                  1000,
          )
        : null;
}

/**
 * Below this (ms) a recording shorter than the time counted is only its
 * closing; past it, its first frames came late -- a busy or cold machine --
 * and everything in it is that much earlier than counted.
 */
export const LATE_FROM = 250;

// A film bigger than this is left out of the answer rather than sent
export const MOST_VIDEO = 80 * 1024 * 1024;

const run = promisify(execFile);

/**
 * A film as MP4 (H.264), which plays everywhere it is taken -- a phone, a
 * Mac, a deck, a chat app -- where the WebM the browser records does not.
 * Given `sound` -- what its page played (sound.mjs), and how many ms after
 * the film began that recording did -- it goes in beside the picture, cut
 * where the picture is. Should the converting fail, the WebM it was.
 */
export async function asMp4(webm, timeout = 120_000, cuts = [], sound = null) {
    const mp4 = webm.replace(/\.webm$/, '') + '.mp4';
    // Waits cut out (cutsOf, in ms): the frames between kept out, and the
    // rest timed again one after another, at the 25 a second it is made at
    const between = (t) =>
        cuts
            .map(([from, to]) => `between(${t},${from / 1000},${to / 1000})`)
            .join('+');
    const kept = cuts.length
        ? `fps=25,select='not(${between('t')})',setpts=N/(25*TB),`
        : '';
    // H.264 wants even sides
    const picture = `${kept}scale=trunc(iw/2)*2:trunc(ih/2)*2`;
    // The recording laid on the film's clock -- begun after it, a silence in
    // front; before it, its start left off -- then cut as the picture is
    const late = Math.round(sound?.after ?? 0);
    const heard = sound
        ? [
              late >= 0
                  ? `adelay=${late}|${late}`
                  : `atrim=start=${-late / 1000},asetpts=PTS-STARTPTS`,
              ...(cuts.length
                  ? [`aselect='not(${between('t')})'`, 'asetpts=N/SR/TB']
                  : []),
          ].join(',')
        : null;

    try {
        await run(
            ffmpeg,
            [
                '-y',
                '-loglevel',
                'error',
                '-i',
                webm,
                ...(sound
                    ? [
                          '-f',
                          's16le',
                          '-ar',
                          String(RATE),
                          '-ac',
                          String(CHANNELS),
                          '-i',
                          sound.file,
                          '-filter_complex',
                          `[0:v]${picture}[v];[1:a]${heard}[a]`,
                          '-map',
                          '[v]',
                          '-map',
                          '[a]',
                          '-c:a',
                          'aac',
                          '-b:a',
                          '128k',
                          // The recording runs on past the closing frame
                          '-shortest',
                      ]
                    : cuts.length
                      ? ['-vf', picture, '-an']
                      : // A video of someone's own (a WebM put in the Drive)
                        // keeps whatever it says; a film recorded here has
                        // no sound, and "?" asks for none then
                        [
                            '-vf',
                            picture,
                            '-map',
                            '0:v:0',
                            '-map',
                            '0:a?',
                            '-c:a',
                            'aac',
                            '-b:a',
                            '160k',
                        ]),
                '-c:v',
                'libx264',
                '-preset',
                'veryfast',
                // A few cores, not all: the machine runs much else beside
                '-threads',
                '4',
                '-crf',
                '23',
                '-pix_fmt',
                'yuv420p',
                '-movflags',
                '+faststart',
                mp4,
            ],
            { timeout },
        );

        return {
            bytes: await readFile(mp4),
            type: 'video/mp4',
            cut: cuts.length > 0,
            sound: Boolean(sound),
        };
    } catch (e) {
        console.error('[film] kept as webm:', e && e.message ? e.message : e);

        return { bytes: await readFile(webm), type: 'video/webm' };
    }
}

// The most a microphone's recording may be: a few minutes of speech
const MOST_MICROPHONE = 25 * 1024 * 1024;

/** A recording given as a check's microphone ({name, type, data}), or null. */
export function microphoneOf(given) {
    const data = typeof given?.data === 'string' ? given.data : '';

    if (!data) {
        return null;
    }

    if (data.length > (MOST_MICROPHONE * 4) / 3 + 4) {
        throw Object.assign(
            new Error('The microphone recording is bigger than 25 MB.'),
            { status: 413 },
        );
    }

    return { name: String(given.name ?? 'microphone'), data };
}

/**
 * The recording as Chrome's pretend microphone takes it: a WAV file, one
 * channel at 48 kHz, made from whatever it was (MP3, OGG, M4A, WebM...).
 */
export async function asWav(given, dir) {
    const from = join(dir, 'microphone-given');
    const wav = join(dir, 'microphone.wav');
    await writeFile(from, Buffer.from(given.data, 'base64'));

    try {
        await run(
            ffmpeg,
            [
                '-y',
                '-loglevel',
                'error',
                '-i',
                from,
                '-ac',
                '1',
                '-ar',
                '48000',
                '-c:a',
                'pcm_s16le',
                wav,
            ],
            { timeout: 60_000 },
        );
    } catch {
        throw Object.assign(
            new Error(`"${given.name}" could not be read as a recording.`),
            { status: 422 },
        );
    }

    return wav;
}
