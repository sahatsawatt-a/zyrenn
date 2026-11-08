/**
 * The video service, asked only by the app on the compose network
 * (App\Support\Media\Media). A video is given as its place in the Drive
 * (`path`, read where the Drive is mounted, never copied) and, for a Drive
 * not mounted here, where to fetch it -- a signed link into the app -- and a
 * key that changes when it does; fetched, it is kept a while for the next ask.
 * Read from disk, nothing asked of the service waits on the app, whose PHP
 * workers may all be waiting on the service.
 *
 *   GET  /healthz
 *   POST /probe    {video}: how long it is, its size and rate, whether it has sound
 *   POST /frames   {video, times, width}: a picture of it at each time
 *   POST /wave     {video, from, to, width, height}: a picture of its sound between two times
 *   POST /render   {id, videos, music?, edit}: the edit made, answered as the MP4 itself
 *   POST /playable {id, video, keep_size?}: a copy every browser plays (H.264), answered as the MP4 itself
 *   POST /poster   {video, width?}: a frame from near its start as a JPEG, read without fetching
 *                  the whole video (posters wait for each other, not for renders)
 *   GET  /render/<id>: how far a render or a copy is, 0 to 1
 *
 * A video is {key, path?, url}. One render or copy at a time: the next waits its turn.
 */
import { execFile } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import {
    mkdir,
    mkdtemp,
    readdir,
    rename,
    rm,
    stat,
    utimes,
} from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ffmpeg, make } from './render.mjs';

const PORT = 3000;
const ORIGIN = (process.env.APP_ORIGIN || 'http://web:8080').replace(/\/$/, '');
// The app's Drive (storage/app/private/drive), mounted read-only
const DRIVE = process.env.DRIVE_ROOT || '/drive';
const KEPT = join(tmpdir(), 'videos');
// The most kept videos take before the oldest go
const KEPT_MOST = 3 * 1024 ** 3;

await mkdir(KEPT, { recursive: true });

// ------------------------------------------------------------------ Videos kept

const fetching = new Map();

/**
 * Where the video is in the mounted Drive, if it is there: its `path` is the
 * app's ("drive/55/abc.mp4"). Null when it is not, and it is fetched instead.
 */
async function onDisk(video) {
    const path = video?.path;

    if (
        typeof path !== 'string' ||
        !/^drive\/[\w-]+(\/[\w.-]+)+$/.test(path) ||
        path.split('/').includes('..')
    ) {
        return null;
    }

    const there = join(DRIVE, path.slice('drive/'.length));

    try {
        return (await stat(there)).isFile() ? there : null;
    } catch {
        return null;
    }
}

/**
 * The video on this disk: where it is in the Drive, or fetched the first time
 * it is asked for -- written as it comes, not held whole in memory.
 */
async function local(video) {
    if (
        !video ||
        !/^[\w.-]{1,120}$/.test(String(video.key)) ||
        typeof video.url !== 'string' ||
        !video.url.startsWith('/')
    ) {
        throw Object.assign(
            new Error('A video is {key, url}: its url a path in the app.'),
            { status: 422 },
        );
    }

    const there = await onDisk(video);

    if (there) {
        return there;
    }

    const path = join(KEPT, video.key);

    if (!fetching.has(path)) {
        fetching.set(
            path,
            (async () => {
                try {
                    const now = new Date();
                    await utimes(path, now, now);

                    return path;
                } catch {
                    const got = await fetch(`${ORIGIN}${video.url}`);

                    if (!got.ok || !got.body) {
                        throw Object.assign(
                            new Error(
                                `The video could not be fetched (${got.status}).`,
                            ),
                            { status: 422 },
                        );
                    }

                    // Under another name until whole: a cut-off fetch is never kept
                    const coming = `${path}.part`;

                    try {
                        await pipeline(
                            Readable.fromWeb(got.body),
                            createWriteStream(coming),
                        );
                        await rename(coming, path);
                    } finally {
                        await rm(coming, { force: true });
                    }

                    await tidy();

                    return path;
                }
            })().finally(() => fetching.delete(path)),
        );
    }

    return fetching.get(path);
}

/** The oldest kept videos let go, while they take more than they may. */
async function tidy() {
    const kept = await Promise.all(
        (await readdir(KEPT)).map(async (name) => {
            const { size, mtimeMs } = await stat(join(KEPT, name));

            return { path: join(KEPT, name), size, mtimeMs };
        }),
    );
    let size = kept.reduce((sum, one) => sum + one.size, 0);

    for (const one of kept.sort((a, b) => a.mtimeMs - b.mtimeMs)) {
        if (size <= KEPT_MOST) {
            break;
        }

        await rm(one.path, { force: true });
        size -= one.size;
    }
}

// ------------------------------------------------------------------ Reading one

function run(file, args, binary = false) {
    return new Promise((resolve, reject) =>
        execFile(
            file,
            args,
            {
                encoding: binary ? 'buffer' : 'utf8',
                maxBuffer: 64 * 1024 * 1024,
                timeout: 120000,
            },
            (error, stdout, stderr) =>
                error
                    ? reject(
                          new Error(
                              String(stderr).trim().split('\n').pop() ||
                                  error.message,
                          ),
                      )
                    : resolve(stdout),
        ),
    );
}

/** What a video is: how long, its size as it is shown (turned), its rate, and whether it has sound. */
async function probe(path) {
    const said = JSON.parse(
        await run('ffprobe', [
            '-v',
            'error',
            '-print_format',
            'json',
            '-show_format',
            '-show_streams',
            path,
        ]),
    );
    const video = said.streams.find((one) => one.codec_type === 'video');
    const audio = said.streams.find((one) => one.codec_type === 'audio');
    const turned =
        Math.abs(
            Number(
                video?.tags?.rotate ??
                    video?.side_data_list?.find(
                        (one) => one.rotation !== undefined,
                    )?.rotation ??
                    0,
            ),
        ) %
            180 ===
        90;
    const [num, den] = String(
        video?.avg_frame_rate || video?.r_frame_rate || '30/1',
    )
        .split('/')
        .map(Number);

    return {
        duration: Number(said.format.duration) || Number(video?.duration) || 0,
        width: video ? (turned ? video.height : video.width) : 0,
        height: video ? (turned ? video.width : video.height) : 0,
        fps: den ? Math.round((num / den) * 100) / 100 : 30,
        video: Boolean(video),
        audio: Boolean(audio),
        codec: video?.codec_name ?? audio?.codec_name ?? null,
        size: Number(said.format.size) || 0,
        matrix: video?.color_space ?? null,
    };
}

/** A picture of a sound between two times, as a PNG data URL: its wave, in the app's blue. */
async function wave(path, from, to, width, height) {
    const png = await run(
        'ffmpeg',
        [
            '-v',
            'error',
            '-ss',
            String(Math.max(0, Number(from) || 0)),
            ...(Number(to) > Number(from) ? ['-to', String(Number(to))] : []),
            '-i',
            path,
            '-filter_complex',
            `aformat=channel_layouts=mono,showwavespic=s=${width}x${height}:colors=0x60a5fa`,
            '-frames:v',
            '1',
            '-f',
            'image2pipe',
            '-vcodec',
            'png',
            '-',
        ],
        true,
    ).catch(() => null);

    return png?.length
        ? `data:image/png;base64,${png.toString('base64')}`
        : null;
}

/** A picture of the video at each time, no wider than `width`, as JPEG data URLs. */
async function frames(path, times, width) {
    const out = [];

    for (const time of times.slice(0, 48)) {
        const jpg = await run(
            'ffmpeg',
            [
                '-v',
                'error',
                '-ss',
                String(Math.max(0, Number(time) || 0)),
                '-i',
                path,
                '-frames:v',
                '1',
                '-vf',
                `scale=${width}:-2`,
                '-q:v',
                '5',
                '-f',
                'mjpeg',
                '-',
            ],
            true,
        ).catch(() => null);
        out.push(
            jpg?.length
                ? `data:image/jpeg;base64,${jpg.toString('base64')}`
                : null,
        );
    }

    return out;
}

// ------------------------------------------------------------------ Making one

/** How far each render is, by its id. */
const progress = new Map();
let turn = Promise.resolve();
// Posters one at a time too, but apart: a long render never holds up a list
let posterTurn = Promise.resolve();

async function render(body, res) {
    const id = String(body?.id ?? '');

    if (
        !/^[\w-]{8,64}$/.test(id) ||
        !Array.isArray(body?.edit?.pieces) ||
        body.edit.pieces.length === 0
    ) {
        throw Object.assign(
            new Error('A render needs its id and an edit with pieces.'),
            { status: 422 },
        );
    }

    await inTurn(id, async () => {
        const work = await mkdtemp(join(tmpdir(), 'render-'));
        progress.set(id, { state: 'fetching', done: 0 });

        try {
            const files = {};
            const probes = {};

            for (const [ref, video] of Object.entries(body.videos ?? {})) {
                files[ref] = await local(video);
                probes[ref] = await probe(files[ref]);
            }

            for (const piece of body.edit.pieces) {
                // A title card has no file of its own
                if (!piece.card && !files[piece.source]) {
                    throw Object.assign(
                        new Error(`The video ${piece.source} was not given.`),
                        { status: 422 },
                    );
                }
            }

            const music = body.music ? await local(body.music) : null;
            const out = join(work, 'edit.mp4');
            progress.set(id, { state: 'making', done: 0 });
            const made = await make(
                body.edit,
                files,
                probes,
                music,
                work,
                out,
                (done) => progress.set(id, { state: 'making', done }),
            );
            progress.set(id, { state: 'done', done: 1 });
            await sendFile(res, out, {
                'Content-Type':
                    made.kind === 'audio' ? 'audio/mp4' : 'video/mp4',
                'X-Kind': made.kind,
                'X-Duration': made.total.toFixed(3),
                'X-Width': made.width,
                'X-Height': made.height,
                ...(made.loudness
                    ? { 'X-Loudness': JSON.stringify(made.loudness) }
                    : {}),
            });
        } finally {
            await rm(work, { recursive: true, force: true });
        }
    });
}

// Light that only an HDR screen shows: HLG (an iPhone's) or PQ
const HDR = ['arib-std-b67', 'smpte2084'];

/**
 * A copy of a video that every browser plays -- H.264 and AAC in an MP4 that
 * starts at once, no larger than 1920 on its long side, upright, HDR brought
 * down to ordinary light -- for one an iPhone records in HEVC, say. Answered
 * as the MP4 itself. `keep_size`: as large as it is, for a copy that takes
 * the original's place (a WebM made MP4).
 *
 * A picture already H.264 in ordinary light, small enough, is copied across
 * as it is -- seconds, not minutes, and nothing lost -- and AAC sound too;
 * only what a browser can't play is made again.
 */
async function playable(body, res) {
    const id = String(body?.id ?? '');

    if (!/^[\w-]{8,64}$/.test(id) || !body?.video) {
        throw Object.assign(new Error('A copy needs its id and a video.'), {
            status: 422,
        });
    }

    await inTurn(id, async () => {
        const work = await mkdtemp(join(tmpdir(), 'playable-'));
        progress.set(id, { state: 'fetching', done: 0 });

        try {
            const path = await local(body.video);
            const info = await probe(path);

            if (!info.video) {
                throw Object.assign(new Error('It has no picture to copy.'), {
                    status: 422,
                });
            }

            const streams =
                JSON.parse(
                    await run('ffprobe', [
                        '-v',
                        'error',
                        '-print_format',
                        'json',
                        '-show_entries',
                        'stream=codec_type,codec_name,pix_fmt,color_transfer',
                        path,
                    ]).catch(() => '{}'),
                ).streams ?? [];
            const picture = streams.find((one) => one.codec_type === 'video');
            const sound = streams.find((one) => one.codec_type === 'audio');
            const transfer = picture?.color_transfer ?? '';
            const keep = body.keep_size === true;
            const copyPicture =
                picture?.codec_name === 'h264' &&
                picture?.pix_fmt === 'yuv420p' &&
                !HDR.includes(transfer) &&
                (keep || Math.max(info.width, info.height) <= 1920);
            const copySound = sound?.codec_name === 'aac';
            const out = join(work, 'playable.mp4');
            const filters = [
                ...(HDR.includes(transfer)
                    ? [
                          'zscale=t=linear:npl=100',
                          'format=gbrpf32le',
                          'zscale=p=bt709',
                          'tonemap=tonemap=hable:desat=0',
                          'zscale=t=bt709:m=bt709:r=tv',
                      ]
                    : []),
                keep
                    ? 'scale=trunc(iw/2)*2:trunc(ih/2)*2'
                    : "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
                'format=yuv420p',
            ];

            progress.set(id, { state: 'making', done: 0 });
            await ffmpeg(
                [
                    '-hide_banner',
                    '-loglevel',
                    'error',
                    '-nostats',
                    '-progress',
                    'pipe:1',
                    '-y',
                    '-i',
                    path,
                    '-map',
                    '0:v:0',
                    '-map',
                    '0:a:0?',
                    ...(copyPicture
                        ? ['-c:v', 'copy']
                        : [
                              '-vf',
                              filters.join(','),
                              '-c:v',
                              'libx264',
                              '-preset',
                              'veryfast',
                              '-crf',
                              '21',
                          ]),
                    ...(copySound
                        ? ['-c:a', 'copy']
                        : ['-c:a', 'aac', '-b:a', '160k']),
                    '-movflags',
                    '+faststart',
                    '-f',
                    'mp4',
                    out,
                ],
                info.duration,
                (done) => progress.set(id, { state: 'making', done }),
            );
            progress.set(id, { state: 'done', done: 1 });
            await sendFile(res, out, {
                'Content-Type': 'video/mp4',
                'X-Duration': info.duration.toFixed(3),
                'X-Copied': copyPicture ? 'picture' : '',
            });
        } finally {
            await rm(work, { recursive: true, force: true });
        }
    });
}

/**
 * A frame from near a video's start, as JPEG bytes: a second in, or a quarter
 * of the way for a shorter one. ffmpeg reads only the frames it needs: from
 * the Drive on disk, or from the app by HTTP range requests -- rather than
 * the whole video being fetched first, which for a 4 GB film is 4 GB for one
 * frame.
 */
async function poster(body, res) {
    const video = body?.video;

    if (!video || typeof video.url !== 'string' || !video.url.startsWith('/')) {
        throw Object.assign(new Error('A poster needs its video.'), {
            status: 422,
        });
    }

    const url = (await onDisk(video)) ?? `${ORIGIN}${video.url}`;
    const width = Math.min(1280, Math.max(64, Number(body.width) || 480));
    const mine = posterTurn.then(async () => {
        const duration = Number(
            String(
                await run('ffprobe', [
                    '-v',
                    'error',
                    '-show_entries',
                    'format=duration',
                    '-of',
                    'csv=p=0',
                    url,
                ]).catch(() => '0'),
            ).trim(),
        );
        const at = Math.min(1, Math.max(0, (duration || 0) / 4));

        return run(
            'ffmpeg',
            [
                '-hide_banner',
                '-loglevel',
                'error',
                '-ss',
                String(at),
                '-i',
                url,
                '-frames:v',
                '1',
                '-vf',
                `scale='min(${width},iw)':-2`,
                '-q:v',
                '4',
                '-f',
                'image2',
                '-c:v',
                'mjpeg',
                'pipe:1',
            ],
            true,
        );
    });
    posterTurn = mine.catch(() => {});
    const jpeg = await mine;

    if (!jpeg?.length) {
        throw Object.assign(new Error('No frame could be drawn.'), {
            status: 422,
        });
    }

    res.writeHead(200, {
        'Content-Type': 'image/jpeg',
        'Content-Length': jpeg.length,
    });
    res.end(jpeg);
}

/**
 * Runs `make` once the one before it is done -- one ffmpeg at a time -- its
 * state kept by `id` for a while after, failed or not.
 */
async function inTurn(id, make) {
    progress.set(id, { state: 'waiting', done: 0 });
    const mine = turn.then(make);
    turn = mine.catch(() => {});

    try {
        await mine;
    } catch (error) {
        progress.set(id, { state: 'failed', done: 0, error: error.message });
        throw error;
    } finally {
        setTimeout(() => progress.delete(id), 10 * 60 * 1000).unref();
    }
}

/** A made file, answered as it is, with `headers`. */
async function sendFile(res, path, headers) {
    const { size } = await stat(path);

    await new Promise((resolve, reject) => {
        res.writeHead(200, { ...headers, 'Content-Length': size });
        createReadStream(path)
            .on('error', reject)
            .pipe(res)
            .on('finish', resolve);
    });
}

// ------------------------------------------------------------------ Answering

function answer(res, status, body) {
    const out = JSON.stringify(body);
    res.writeHead(status, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(out),
    });
    res.end(out);
}

async function readBody(req) {
    const chunks = [];

    for await (const chunk of req) {
        chunks.push(chunk);
    }

    try {
        return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch {
        throw Object.assign(new Error('body is not valid JSON'), {
            status: 400,
        });
    }
}

http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://media').pathname;

    try {
        if (req.method === 'GET' && path === '/healthz') {
            return answer(res, 200, { ok: true });
        }

        const following = /^\/render\/([\w-]{8,64})$/.exec(path);

        if (req.method === 'GET' && following) {
            return answer(
                res,
                200,
                progress.get(following[1]) ?? { state: 'unknown', done: 0 },
            );
        }

        if (
            req.method !== 'POST' ||
            ![
                '/probe',
                '/frames',
                '/wave',
                '/render',
                '/playable',
                '/poster',
            ].includes(path)
        ) {
            return answer(res, 404, {
                error: `no route for ${req.method} ${path}`,
            });
        }

        const body = await readBody(req);

        switch (path) {
            case '/probe':
                return answer(res, 200, await probe(await local(body.video)));
            case '/frames':
                return answer(res, 200, {
                    frames: await frames(
                        await local(body.video),
                        Array.isArray(body.times) ? body.times : [0],
                        Math.min(1280, Math.max(64, Number(body.width) || 320)),
                    ),
                });
            case '/wave':
                return answer(res, 200, {
                    wave: await wave(
                        await local(body.video),
                        body.from,
                        body.to,
                        Math.min(1600, Math.max(64, Number(body.width) || 600)),
                        Math.min(400, Math.max(16, Number(body.height) || 80)),
                    ),
                });
            case '/playable':
                return await playable(body, res);
            case '/poster':
                return await poster(body, res);
            default:
                return await render(body, res);
        }
    } catch (error) {
        if (!error.status) {
            console.error(error);
        }

        if (res.headersSent) {
            return res.destroy(error);
        }

        return answer(res, error.status ?? 500, { error: error.message });
    }
}).listen(PORT, () => console.log(`media: listening on ${PORT}`));
