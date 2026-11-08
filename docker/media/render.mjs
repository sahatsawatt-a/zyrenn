/**
 * An edit of a video made into one, by ffmpeg: its pieces -- stretches of
 * Drive videos, each at its own speed, muted or not -- one after another,
 * framed to one size, with words laid on between two times, the video's own
 * sound and music mixed, and faded in and out. App\Support\Drive\MediaEdit
 * says what an edit may be; it comes here whole and checked. All that an
 * expert may set is optional: an edit without it makes the same arguments as
 * ever (render.test.mjs holds them to that).
 */
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isNeutral, lutFilter } from './grade.mjs';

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
 * How long a piece and the next overlap, in seconds: its transition into the
 * next, if there is one to go into.
 */
const overlap = (pieces, at) =>
    at < pieces.length - 1 ? Number(pieces[at].transition?.duration) || 0 : 0;

/** How long the edit lasts: every piece, less what transitions overlap. */
export const totalOf = (pieces) =>
    pieces.reduce(
        (sum, piece, at) => sum + lasts(piece) - overlap(pieces, at),
        0,
    );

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

/** A title card: a piece with words and no file of its own. */
export const isCard = (piece) => !!piece?.card;

/** What a piece is, as probed -- a card is a picture with no sound. */
const probeOf = (probes, piece) =>
    isCard(piece) ? { video: true, audio: false } : probes[piece.source];

/** The background colour, as ffmpeg reads it: black unless a #rrggbb is given. */
export const backgroundOf = (edit) =>
    /^#[0-9a-f]{6}$/i.test(edit.frame?.background ?? '')
        ? `0x${edit.frame.background.slice(1)}`
        : 'black';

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

const ENCODERS = { h264: 'libx264', hevc: 'libx265' };
// x265's scale runs about four higher than x264's for the same look
const CRF = { h264: 22, hevc: 26 };

/**
 * How the picture is encoded, by the edit's `export` when it has one. H.265 is
 * tagged hvc1, or Apple's players show nothing, and told not to fill the log.
 */
function encoding(settings, thrifty) {
    const codec = settings?.codec === 'hevc' ? 'hevc' : 'h264';
    const bitrate = Number(settings?.bitrate);

    return [
        '-c:v',
        ENCODERS[codec],
        ...(codec === 'hevc'
            ? [
                  '-tag:v',
                  'hvc1',
                  '-x265-params',
                  `log-level=error${thrifty ? `:pools=${FEW_THREADS.encode}` : ''}`,
              ]
            : []),
        ...(thrifty ? ['-threads', FEW_THREADS.encode] : []),
        '-preset',
        settings?.preset ?? 'veryfast',
        ...(bitrate > 0
            ? ['-b:v', `${bitrate}k`]
            : ['-crf', String(settings?.crf ?? CRF[codec])]),
        '-pix_fmt',
        'yuv420p',
        ...(settings?.bt709
            ? [
                  '-colorspace',
                  'bt709',
                  '-color_primaries',
                  'bt709',
                  '-color_trc',
                  'bt709',
                  '-color_range',
                  'tv',
              ]
            : []),
    ];
}

// scale's names for what ffprobe says a picture's colour matrix is
const MATRICES = {
    bt709: 'bt709',
    smpte170m: 'bt601',
    bt470bg: 'bt601',
    smpte240m: 'smpte240m',
    fcc: 'fcc',
    bt2020nc: 'bt2020',
    bt2020c: 'bt2020',
};
const QUALITY = 'flags=accurate_rnd+full_chroma_int';

/**
 * A picture's colour matrix: what it says, or, saying nothing, what players
 * take it to be by its size. ffmpeg's own guess is BT.601 whatever the size,
 * which would shift an HD video's colours the moment it left YUV.
 */
const matrixOf = (probe) =>
    MATRICES[probe.matrix] ??
    (Math.max(probe.width, probe.height) >= 1280 ? 'bt709' : 'bt601');

/**
 * What a piece's picture goes through before it is made yuv420p: into RGB by
 * its own matrix for its grade, and back by the same one -- or by BT.709 when
 * the export is tagged so, so the tag tells the truth. Nothing for a piece with
 * no grade in an edit with no such tag -- but for one that says nothing of its
 * matrix beside a graded piece, which only now says what it is: joined to a
 * piece that says, ffmpeg takes it for BT.601 and shifts its colours.
 */
function colouring(piece, probe, settings, anyGraded) {
    const graded = !isNeutral(piece.grade);

    if (!graded && !settings?.bt709) {
        return anyGraded && !MATRICES[probe.matrix]
            ? `setparams=colorspace=${matrixOf(probe) === 'bt709' ? 'bt709' : 'smpte170m'},`
            : '';
    }

    const from = matrixOf(probe);
    const to = settings?.bt709 ? 'bt709' : from;

    return graded
        ? `scale=in_color_matrix=${from}:${QUALITY},format=gbrp,${lutFilter(piece.grade)},scale=out_color_matrix=${to}:out_range=tv:${QUALITY},`
        : `scale=in_color_matrix=${from}:out_color_matrix=${to}:out_range=tv:${QUALITY},`;
}

/** A piece's saturation, on the YUV it has become. */
const saturating = (piece) => {
    const amount = piece.grade?.saturation ?? 1;

    return Math.abs(amount - 1) < 1e-6 ? '' : `,eq=saturation=${amount}`;
};

/**
 * The pieces joined for an edit with any transition: those with plain cuts
 * between them joined first, then each such run crossfaded into the next, picture
 * and sound. An xfade is told where it starts in what has been joined so far,
 * which each overlap has made shorter. (A concat after an xfade, the other way
 * round, leaves x264 unable to open.)
 */
function crossed(pieces, isVideo) {
    const steps = [];
    const runs = [];

    for (const [at, piece] of pieces.entries()) {
        const last = runs.at(-1);

        if (last && overlap(pieces, at - 1) === 0) {
            last.pieces.push(at);
            last.lasts += lasts(piece);
        } else {
            runs.push({ pieces: [at], lasts: lasts(piece) });
        }
    }

    for (const [n, run] of runs.entries()) {
        const video = run.pieces.map((at) => `[v${at}]`).join('');
        const sound = run.pieces.map((at) => `[a${at}]`).join('');
        const count = run.pieces.length;

        if (isVideo) {
            steps.push(
                count > 1
                    ? `${video}concat=n=${count}:v=1:a=0,settb=AVTB[rv${n}]`
                    : `${video}null[rv${n}]`,
            );
        }

        steps.push(
            count > 1
                ? `${sound}concat=n=${count}:v=0:a=1[ra${n}]`
                : `${sound}anull[ra${n}]`,
        );
    }

    let video = '[rv0]';
    let sound = '[ra0]';
    let length = runs[0].lasts;

    for (let n = 1; n < runs.length; n++) {
        const into = overlap(pieces, runs[n].pieces[0] - 1);
        const { kind } = pieces[runs[n].pieces[0] - 1].transition;

        if (isVideo) {
            steps.push(
                `${video}[rv${n}]xfade=transition=${kind ?? 'fade'}:duration=${seconds(into)}:offset=${seconds(length - into)}[xv${n}]`,
            );
        }

        steps.push(
            `${sound}[ra${n}]acrossfade=d=${seconds(into)}:c1=tri:c2=tri[xa${n}]`,
        );
        video = `[xv${n}]`;
        sound = `[xa${n}]`;
        length += runs[n].lasts - into;
    }

    return [
        ...steps,
        ...(isVideo ? [`${video}null[joined]`] : []),
        `${sound}anull[sound]`,
    ];
}

/**
 * Whether the edit asks for anything beyond the plain edit. Only such an edit
 * has its threads capped (below); a plain one keeps the arguments it has always
 * had, whatever they cost.
 */
const expert = (edit) =>
    Boolean(edit.export) ||
    ['loudness', 'duck', 'low_cut', 'noise'].some((key) => edit.sound?.[key]) ||
    edit.pieces.some((piece) => piece.gain || piece.grade || piece.transition);

// The container allows 128 threads (pids_limit) on 12 cores it can use 3 of:
// left alone, ffmpeg starts a dozen for each input and for the filters and
// x264 then fails to open at three pieces, saying only "Generic error". These
// are enough for 3 CPUs.
const FEW_THREADS = { decode: '1', filter: '2', encode: '3' };

// Duck: the level the piece's own sound must pass, about -40 dBFS, so anything
// said counts; and the level talking usually comes to, about 20 dB above it,
// from which the ratio is worked out for how far the music should drop
const DUCK_THRESHOLD = 0.01;
const DUCK_OVER = 20;
const duckRatio = (amount) =>
    Math.min(20, 1 / Math.max(0.05, 1 - amount / DUCK_OVER)).toFixed(3);

/** The own sound's low-cut and noise reduction, before its volume. */
function cleaning(sound) {
    const lowCut = Number(sound?.low_cut) || 0;
    const noise = Number(sound?.noise) || 0;

    return (
        (lowCut > 0 ? `highpass=f=${lowCut},` : '') +
        (noise > 0 ? `afftdn=nr=${noise}:tn=1,` : '')
    );
}

// EBU R128's ceiling is -1 dBTP on the file. AAC overshoots what it is given, by
// up to 0.8 dB as measured here on sudden peaks, so loudnorm is held 1 dB under
// it. And a range wide enough that a programme's own doesn't have loudnorm fall
// back to riding the level.
const TRUE_PEAK = -2;
const LOUDNESS_RANGE = 11;

/**
 * loudnorm's second pass, from what the first found of the sound: one gain
 * throughout (linear=true) if that can hold. It has two conditions that are no
 * reason to ride the level, so they are met here: the range asked for is at
 * least the programme's, and a measured range of exactly 0 (a tone, a very short
 * piece), which it takes for not measured, is said as slightly more. Silence
 * has no loudness to bring anywhere: nothing is done to it.
 */
function levelled(target, found) {
    const before = Number(found?.input_i);

    if (!Number.isFinite(before) || before <= -70) {
        return '';
    }

    const range = Math.max(0.1, Number(found.input_lra) || 0);

    return (
        `loudnorm=I=${target}:TP=${TRUE_PEAK}:LRA=${Math.min(50, Math.max(LOUDNESS_RANGE, Math.ceil(range)))}` +
        `:measured_I=${found.input_i}:measured_LRA=${range}:measured_TP=${found.input_tp}` +
        `:measured_thresh=${found.input_thresh}:offset=${found.target_offset}:linear=true:print_format=json`
    );
}

/** The last thing loudnorm said, as it says it at the end of a run: null for none. */
function loudnormSaid(said) {
    const found = [
        ...String(said).matchAll(/\{[^{}]*"input_i"[^{}]*\}/g),
    ].pop();

    return found ? JSON.parse(found[0]) : null;
}

/**
 * The ffmpeg arguments that make `edit` from the media at `files` (by their
 * ref) into `out`, with `probes` (by ref) saying what each is -- its size,
 * its rate, whether it has a picture and sound. With any picture among them
 * it is a video (a sound's piece in it shows black); of sounds alone, a
 * sound. Words are written into files in `work` for drawtext to read.
 *
 * An edit with a loudness target is made in two passes (make(), below): with
 * `measuring`, its sound alone, only measured; with `measured`, what that found.
 */
export async function command(
    edit,
    files,
    probes,
    music,
    work,
    out,
    { measuring = false, measured = null } = {},
) {
    const isVideo =
        !measuring && edit.pieces.some((piece) => probeOf(probes, piece).video);
    // Its size and rate from the first video with a file; cards alone, 720p
    const filed = edit.pieces.filter((piece) => !isCard(piece));
    const first = probes[
        filed.find((piece) => probes[piece.source].video)?.source ??
            filed[0]?.source
    ] ?? { width: 1280, height: 720, fps: 30, video: true };
    const { width, height } = isVideo
        ? sizeOf(edit, first)
        : { width: 0, height: 0 };
    const settings = edit.export;
    const target = Number(edit.sound?.loudness) || 0;
    // As the first video is, unless the export says otherwise
    const rate =
        Number(settings?.fps) ||
        Math.min(60, Math.max(15, Math.round(first.fps || 30)));
    const fx = edit.frame?.x ?? 0.5;
    const fy = edit.frame?.y ?? 0.5;
    const args = [
        '-hide_banner',
        '-loglevel',
        // loudnorm says what it found at this level, and at no other
        target ? 'info' : 'error',
        '-nostats',
        '-progress',
        'pipe:1',
        '-y',
    ];
    const graph = [];
    const joined = [];
    const thrifty = expert(edit);
    const decoding = thrifty ? ['-threads', FEW_THREADS.decode] : [];
    const anyGraded = edit.pieces.some(
        (piece) =>
            !isCard(piece) &&
            probes[piece.source].video &&
            !isNeutral(piece.grade),
    );
    // Films of other shapes fitted whole on the background, or cut to fill it
    const contain = edit.frame?.fit === 'contain';
    const background = backgroundOf(edit);
    // Inputs are counted apart from pieces: a card has none
    let input = 0;
    const crossing = edit.pieces.some((_, at) => overlap(edit.pieces, at) > 0);
    // xfade needs both sides the same in rate, size, format and timebase, and
    // works from where it is told a piece ends: for a transition, each piece is
    // made exactly as long as it says, picture and sound, whatever its file has
    const exactly = (length) =>
        crossing
            ? `,settb=AVTB,tpad=stop_mode=clone:stop_duration=1,trim=duration=${seconds(length)},setpts=PTS-STARTPTS`
            : '';
    const exactlyHeard = (length) =>
        crossing
            ? `,apad=whole_dur=${seconds(length)},atrim=duration=${seconds(length)},asetpts=PTS-STARTPTS`
            : '';

    // Each piece an input of its own, read from where it starts to where it ends
    for (const [at, piece] of edit.pieces.entries()) {
        const speed = piece.speed || 1;
        const probe = probeOf(probes, piece);

        // A title card: its words in the middle, on the background
        if (isCard(piece)) {
            if (isVideo) {
                const file = join(work, `card-${at}.txt`);
                const text = String(piece.card.text ?? '');
                const thai = /[\u0e00-\u0e7f]/.test(text);
                const size = Math.round(Math.min(width, height) / 12);
                await writeFile(
                    file,
                    wrapped(
                        text,
                        Math.max(8, Math.floor((width * 0.8) / (size * 0.6))),
                    ),
                );
                graph.push(
                    `color=c=${background}:s=${width}x${height}:r=${rate}:d=${seconds(lasts(piece))},format=yuv420p,setsar=1,` +
                        `drawtext=fontfile=${thai ? FONTS.thaiBold : FONTS.bold}:textfile=${file}:fontsize=${size}:line_spacing=${Math.round(size * 0.25)}:text_align=center:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2${exactly(lasts(piece))}[v${at}]`,
                );
            }

            graph.push(
                `anullsrc=r=48000:cl=stereo,atrim=duration=${seconds(lasts(piece))}[a${at}]`,
            );
            joined.push(isVideo ? `[v${at}][a${at}]` : `[a${at}]`);
            continue;
        }

        args.push(
            ...decoding,
            '-ss',
            seconds(piece.from),
            '-to',
            seconds(piece.to),
            '-i',
            files[piece.source],
        );
        const from = input++;

        if (isVideo && probe.video) {
            const shaped = contain
                ? `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${background}`
                : `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}:(iw-${width})*${fx}:(ih-${height})*${fy}`;
            graph.push(
                `[${from}:v]setpts=(PTS-STARTPTS)/${speed},${shaped},` +
                    `setsar=1,fps=${rate},${colouring(piece, probe, settings, anyGraded)}format=yuv420p${saturating(piece)}${exactly(lasts(piece))}[v${at}]`,
            );
        } else if (isVideo) {
            // A sound in a video: black while it plays
            graph.push(
                `color=c=black:s=${width}x${height}:r=${rate}:d=${seconds(lasts(piece))},format=yuv420p,setsar=1${exactly(lasts(piece))}[v${at}]`,
            );
        }

        if (probe.audio && !piece.mute) {
            const speeding = tempo(speed);
            graph.push(
                `[${from}:a]asetpts=PTS-STARTPTS,${speeding ? `${speeding},` : ''}aresample=48000,aformat=channel_layouts=stereo${Number(piece.gain) ? `,volume=${piece.gain}dB` : ''}${exactlyHeard(lasts(piece))}[a${at}]`,
            );
        } else {
            graph.push(
                `anullsrc=r=48000:cl=stereo,atrim=duration=${seconds(lasts(piece))}[a${at}]`,
            );
        }

        joined.push(isVideo ? `[v${at}][a${at}]` : `[a${at}]`);
    }

    const total = totalOf(edit.pieces);
    graph.push(
        ...(crossing
            ? crossed(edit.pieces, isVideo)
            : [
                  isVideo
                      ? `${joined.join('')}concat=n=${edit.pieces.length}:v=1:a=1[joined][sound]`
                      : `${joined.join('')}concat=n=${edit.pieces.length}:v=0:a=1[sound]`,
              ]),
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

    // The encoder takes the frames' own tags over its options: the frames say it too
    if (isVideo && settings?.bt709) {
        graph.push(
            `${video}setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv[tagged]`,
        );
        video = '[tagged]';
    }

    // Its own sound at its loudness, music under it
    graph.push(
        `[sound]${cleaning(edit.sound)}volume=${edit.sound?.own ?? 1}[own]`,
    );
    let sound = '[own]';

    if (music) {
        // After every piece's file: cards have none
        const musicInput = input;
        const duck = Number(edit.sound?.duck) || 0;
        args.push(...decoding, '-stream_loop', '-1', '-i', music);
        graph.push(
            `[${musicInput}:a]atrim=duration=${seconds(total)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=${edit.sound?.music_volume ?? 0.5}[music]`,
            ...(duck > 0
                ? [
                      '[own]asplit=2[voice][key]',
                      `[music][key]sidechaincompress=threshold=${DUCK_THRESHOLD}:ratio=${duckRatio(duck)}:attack=20:release=400[ducked]`,
                      '[voice][ducked]amix=inputs=2:duration=first:normalize=0[mixed]',
                  ]
                : [
                      '[own][music]amix=inputs=2:duration=first:normalize=0[mixed]',
                  ]),
        );
        sound = '[mixed]';
    }

    if (fading('afade').length) {
        graph.push(`${sound}${fading('afade').join(',')}[soundout]`);
        sound = '[soundout]';
    }

    // Last of all, so what is measured is what is heard
    const levelling = target
        ? measuring
            ? `loudnorm=I=${target}:TP=${TRUE_PEAK}:LRA=${LOUDNESS_RANGE}:print_format=json`
            : levelled(target, measured)
        : '';

    if (levelling) {
        graph.push(`${sound}${levelling}[level]`);
        sound = '[level]';
    }

    args.push(
        ...(thrifty ? ['-filter_complex_threads', FEW_THREADS.filter] : []),
        '-filter_complex',
        graph.join(';'),
    );

    if (measuring) {
        args.push(
            '-map',
            sound,
            '-vn',
            '-t',
            seconds(total),
            '-f',
            'null',
            '-',
        );

        return { args, total };
    }

    args.push(
        ...(isVideo
            ? ['-map', video, '-map', sound, ...encoding(settings, thrifty)]
            : ['-map', sound, '-vn']),
    );
    args.push(
        '-c:a',
        'aac',
        '-b:a',
        `${Number(settings?.audio_bitrate) || 160}k`,
        // loudnorm works at 192 kHz inside, and leaves it so
        ...(target ? ['-ar', '48000'] : []),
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
 * Makes the edit: command() then ffmpeg, telling `progress` how far (0 to 1).
 * With a loudness target, two passes, as loudnorm is only accurate with what
 * was measured of the whole: the first, of the sound alone, takes a small part
 * of the time for a video and about half for a sound, and is shown as such.
 * Answers what command() did, and with a target `loudness`, what came of it:
 * `mode` is 'linear' (one gain throughout) or 'dynamic' (loudnorm fell back to
 * riding the level, because one gain would have passed the true peak limit).
 */
export async function make(
    edit,
    files,
    probes,
    music,
    work,
    out,
    progress = () => {},
) {
    const target = Number(edit.sound?.loudness) || 0;

    if (!target) {
        const made = await command(edit, files, probes, music, work, out);
        await ffmpeg(made.args, made.total, progress);

        return made;
    }

    const first = await command(edit, files, probes, music, work, out, {
        measuring: true,
    });
    const isVideo = edit.pieces.some((piece) => probeOf(probes, piece).video);
    const share = isVideo ? 0.15 : 0.5;
    const measured = loudnormSaid(
        await ffmpeg(first.args, first.total, (done) => progress(done * share)),
    );
    const made = await command(edit, files, probes, music, work, out, {
        measured,
    });
    progress(share);
    const after = loudnormSaid(
        await ffmpeg(made.args, made.total, (done) =>
            progress(share + done * (1 - share)),
        ),
    );

    return {
        ...made,
        loudness: {
            target,
            before: Number(measured?.input_i),
            after: Number(after?.output_i),
            peak: Number(after?.output_tp),
            mode: after?.normalization_type ?? 'silent',
        },
    };
}

/** What went wrong, from all ffmpeg said: at loudnorm's level it says much besides. */
function worstOf(said) {
    const lines = said.trim().split('\n');
    const bad = lines.filter((line) =>
        /error|invalid|failed|cannot|unable|nothing was written/i.test(line),
    );

    return (bad.length ? bad : lines).slice(-3).join(' ');
}

/**
 * Runs ffmpeg, telling `progress` how far it is (0 to 1) as it goes; throws
 * with what ffmpeg said when it fails, and answers with the last it said.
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
            (chunk) => (said = (said + chunk).slice(-16000)),
        );
        child.on('error', reject);
        child.on('close', (code) =>
            code === 0
                ? resolve(said)
                : reject(
                      new Error(worstOf(said) || `ffmpeg ended with ${code}`),
                  ),
        );
    });
}
