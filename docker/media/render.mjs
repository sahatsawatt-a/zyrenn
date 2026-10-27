/**
 * An edit of a video made into one, by ffmpeg: its pieces -- stretches of
 * Drive videos, each at its own speed, muted or not -- one after another,
 * framed to one size, with words laid on between two times, the video's own
 * sound and music mixed, and faded in and out. App\Support\Drive\VideoEdit
 * says what an edit may be; it comes here whole and checked.
 */
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const FONTS = {
    latin: '/usr/share/fonts/noto/NotoSans-Regular.ttf',
    bold: '/usr/share/fonts/noto/NotoSans-Bold.ttf',
    thai: '/usr/share/fonts/noto/NotoSansThai-Regular.ttf',
    thaiBold: '/usr/share/fonts/noto/NotoSansThai-Bold.ttf',
};

const ASPECTS = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 };
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** How long a piece lasts in the edit, in seconds: its stretch at its speed. */
export const lasts = (piece) => (piece.to - piece.from) / (piece.speed || 1);

/**
 * The size the edit is made at: the first video's, cut to the aspect asked
 * for -- or, given a size, its shorter side that many pixels.
 */
export function sizeOf(edit, first) {
    const ratio = ASPECTS[edit.frame?.aspect] ?? first.width / first.height;
    let width = first.width;
    let height = first.height;

    if (width / height > ratio) {
        width = height * ratio;
    } else {
        height = width / ratio;
    }

    const short = Number(edit.frame?.size);

    if (short > 0) {
        const scale = short / Math.min(width, height);
        width *= scale;
        height *= scale;
    }

    return { width: even(width), height: even(height) };
}

/** Speeding sound up or down, in steps atempo takes (0.5 to 2 each). */
function tempo(speed) {
    const steps = [];
    let left = speed;

    while (left > 2) {
        steps.push(2);
        left /= 2;
    }

    while (left < 0.5) {
        steps.push(0.5);
        left /= 0.5;
    }

    if (Math.abs(left - 1) > 0.001) {
        steps.push(left);
    }

    return steps.map((step) => `atempo=${step.toFixed(4)}`).join(',');
}

const THAI_WORDS = new Intl.Segmenter('th', { granularity: 'word' });

/** A paragraph's words, each with what goes before it on a line: a space, or nothing between Thai words. */
function words(paragraph) {
    const found = [];
    let gap = '';

    for (const { segment } of THAI_WORDS.segment(paragraph)) {
        if (/^\s+$/.test(segment)) {
            gap = ' ';
            continue;
        }

        found.push({ word: segment, gap: found.length === 0 ? '' : gap });
        gap = '';
    }

    return found;
}

/** Words in lines no longer than `most` characters. */
export function wrapped(text, most) {
    const lines = [];

    for (const paragraph of String(text).split('\n')) {
        let line = '';

        // Thai has no spaces between words: its words are found by ICU
        for (const { word, gap } of words(paragraph)) {
            if (line && (line + gap + word).length > most) {
                lines.push(line);
                line = word;
            } else {
                line = line ? line + gap + word : word;
            }
        }

        lines.push(line);
    }

    return lines.join('\n');
}

const seconds = (n) => Number(n).toFixed(3);

/**
 * The ffmpeg arguments that make `edit` from the media at `files` (by their
 * ref) into `out`, with `probes` (by ref) saying what each is -- its size,
 * its rate, whether it has a picture and sound. With any picture among them
 * it is a video (a sound's piece in it shows black); of sounds alone, a
 * sound. Words are written into files in `work` for drawtext to read.
 */
export async function command(edit, files, probes, music, work, out) {
    const isVideo = edit.pieces.some((piece) => probes[piece.source].video);
    const first =
        probes[
            edit.pieces.find((piece) => probes[piece.source].video)?.source ??
                edit.pieces[0].source
        ];
    const { width, height } = isVideo
        ? sizeOf(edit, first)
        : { width: 0, height: 0 };
    const rate = Math.min(60, Math.max(15, Math.round(first.fps || 30)));
    const fx = edit.frame?.x ?? 0.5;
    const fy = edit.frame?.y ?? 0.5;
    const args = [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostats',
        '-progress',
        'pipe:1',
        '-y',
    ];
    const graph = [];
    const joined = [];

    // Each piece an input of its own, read from where it starts to where it ends
    for (const [at, piece] of edit.pieces.entries()) {
        args.push(
            '-ss',
            seconds(piece.from),
            '-to',
            seconds(piece.to),
            '-i',
            files[piece.source],
        );
        const speed = piece.speed || 1;
        const probe = probes[piece.source];

        if (isVideo && probe.video) {
            graph.push(
                `[${at}:v]setpts=(PTS-STARTPTS)/${speed},scale=${width}:${height}:force_original_aspect_ratio=increase,` +
                    `crop=${width}:${height}:(iw-${width})*${fx}:(ih-${height})*${fy},setsar=1,fps=${rate},format=yuv420p[v${at}]`,
            );
        } else if (isVideo) {
            // A sound in a video: black while it plays
            graph.push(
                `color=c=black:s=${width}x${height}:r=${rate}:d=${seconds(lasts(piece))},format=yuv420p,setsar=1[v${at}]`,
            );
        }

        if (probe.audio && !piece.mute) {
            const speeding = tempo(speed);
            graph.push(
                `[${at}:a]asetpts=PTS-STARTPTS,${speeding ? `${speeding},` : ''}aresample=48000,aformat=channel_layouts=stereo[a${at}]`,
            );
        } else {
            graph.push(
                `anullsrc=r=48000:cl=stereo,atrim=duration=${seconds(lasts(piece))}[a${at}]`,
            );
        }

        joined.push(isVideo ? `[v${at}][a${at}]` : `[a${at}]`);
    }

    const total = edit.pieces.reduce((sum, piece) => sum + lasts(piece), 0);
    graph.push(
        isVideo
            ? `${joined.join('')}concat=n=${edit.pieces.length}:v=1:a=1[joined][sound]`
            : `${joined.join('')}concat=n=${edit.pieces.length}:v=0:a=1[sound]`,
    );

    // Words on it, each between its two times
    let video = '[joined]';

    for (const [at, words] of (isVideo ? (edit.texts ?? []) : []).entries()) {
        const file = join(work, `words-${at}.txt`);
        const title = words.style === 'title';
        const thai = /[\u0e00-\u0e7f]/.test(words.text);
        const font = thai
            ? title
                ? FONTS.thaiBold
                : FONTS.thai
            : title
              ? FONTS.bold
              : FONTS.latin;
        const size = Math.round(Math.min(width, height) / (title ? 10 : 19));
        // Wrapped to the video's width: a narrow one upright takes fewer words a line
        await writeFile(
            file,
            wrapped(
                words.text,
                Math.max(
                    8,
                    Math.floor((width * 0.86) / (size * (title ? 0.6 : 0.56))),
                ),
            ),
        );
        const y = {
            top: `${Math.round(height * 0.07)}`,
            middle: '(h-text_h)/2',
            bottom: `h-text_h-${Math.round(height * 0.08)}`,
        }[words.place ?? 'bottom'];
        const look = title
            ? 'fontcolor=white:shadowcolor=black@0.7:shadowx=3:shadowy=3'
            : `fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=${Math.round(size * 0.55)}`;
        graph.push(
            `${video}drawtext=fontfile=${font}:textfile=${file}:fontsize=${size}:line_spacing=${Math.round(size * 0.25)}:text_align=center:${look}:x=(w-text_w)/2:y=${y}:enable='between(t,${seconds(words.from)},${seconds(words.to)})'[t${at}]`,
        );
        video = `[t${at}]`;
    }

    // From black and to black -- and the sound from and to quiet
    const fadeIn = Number(edit.fade?.in) || 0;
    const fadeOut = Number(edit.fade?.out) || 0;
    const fading = (kind) =>
        [
            fadeIn > 0 ? `${kind}=t=in:st=0:d=${seconds(fadeIn)}` : null,
            fadeOut > 0
                ? `${kind}=t=out:st=${seconds(Math.max(0, total - fadeOut))}:d=${seconds(fadeOut)}`
                : null,
        ].filter(Boolean);

    if (isVideo && fading('fade').length) {
        graph.push(`${video}${fading('fade').join(',')}[faded]`);
        video = '[faded]';
    }

    // Its own sound at its loudness, music under it
    graph.push(`[sound]volume=${edit.sound?.own ?? 1}[own]`);
    let sound = '[own]';

    if (music) {
        const input = edit.pieces.length;
        args.push('-stream_loop', '-1', '-i', music);
        graph.push(
            `[${input}:a]atrim=duration=${seconds(total)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${edit.sound?.music_volume ?? 0.5}[music]`,
            '[own][music]amix=inputs=2:duration=first:normalize=0[mixed]',
        );
        sound = '[mixed]';
    }

    if (fading('afade').length) {
        graph.push(`${sound}${fading('afade').join(',')}[soundout]`);
        sound = '[soundout]';
    }

    args.push('-filter_complex', graph.join(';'));
    args.push(
        ...(isVideo
            ? [
                  '-map',
                  video,
                  '-map',
                  sound,
                  '-c:v',
                  'libx264',
                  '-preset',
                  'veryfast',
                  '-crf',
                  '22',
                  '-pix_fmt',
                  'yuv420p',
              ]
            : ['-map', sound, '-vn']),
    );
    args.push(
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-movflags',
        '+faststart',
        '-t',
        seconds(total),
        '-f',
        'mp4',
        out,
    );

    return { args, total, width, height, kind: isVideo ? 'video' : 'audio' };
}

/**
 * Runs ffmpeg, telling `progress` how far it is (0 to 1) as it goes; throws
 * with what ffmpeg said when it fails.
 */
export function ffmpeg(args, total, progress = () => {}) {
    return new Promise((resolve, reject) => {
        const child = spawn('ffmpeg', args, {
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let said = '';

        child.stdout.on('data', (chunk) => {
            const at = /out_time_us=(\d+)/g;
            let found;

            for (const match of String(chunk).matchAll(at)) {
                found = match;
            }

            if (found && total > 0) {
                progress(Math.min(1, Number(found[1]) / 1e6 / total));
            }
        });
        child.stderr.on(
            'data',
            (chunk) => (said = (said + chunk).slice(-4000)),
        );
        child.on('error', reject);
        child.on('close', (code) =>
            code === 0
                ? resolve()
                : reject(
                      new Error(
                          said.trim().split('\n').slice(-3).join(' ') ||
                              `ffmpeg ended with ${code}`,
                      ),
                  ),
        );
    });
}
