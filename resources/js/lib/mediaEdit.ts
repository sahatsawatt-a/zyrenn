import { owned } from './projects';
import { xsrfToken } from './utils';
import type { DriveFile } from './drive';
import { frames, media, mediaInfo, wave } from '@/routes/drive/files';
import { show, store } from '@/routes/drive/media-edits';
import { store as projectStore } from '@/routes/projects/drive/media-edits';

// The media editor's edit (App\Support\Drive\MediaEdit): pieces of Drive
// videos and sounds one after another, how a video is framed, words on it,
// its sound, and fades -- kept on what is made, so it can be changed again
// from the originals. Made by the media service (docker/media) into the
// Drive: an MP4 with any video in it, an M4A of sounds alone.

export type Piece = {
    // The Drive video or sound it is of
    source: string;
    // Where it starts and ends in it, in seconds
    from: number;
    to: number;
    speed: number;
    mute: boolean;
};

export type Words = {
    text: string;
    // When it shows and goes, in the edit's own time
    from: number;
    to: number;
    place: 'top' | 'middle' | 'bottom';
    style: 'caption' | 'title';
};

export type Aspect = 'original' | '16:9' | '9:16' | '1:1' | '4:5';

export type MediaEdit = {
    pieces: Piece[];
    frame: { aspect: Aspect; x: number; y: number; size: 0 | 1080 | 720 | 480 };
    texts: Words[];
    sound: { own: number; music: string | null; music_volume: number };
    fade: { in: number; out: number };
};

/** What a video or sound is, as the media service read it. */
export type MediaInfo = {
    duration: number;
    width: number;
    height: number;
    fps: number;
    video: boolean;
    audio: boolean;
};

export type EditorMedia = DriveFile & { info: MediaInfo };

/** An edit being made: how far, and the file once it is. */
export type Render = {
    state: 'waiting' | 'making' | 'done' | 'failed';
    done?: number;
    say: string;
    kind?: 'video' | 'audio';
    file?: DriveFile;
    error?: string;
};

export const ASPECTS: Record<Aspect, number | null> = {
    original: null,
    '16:9': 16 / 9,
    '9:16': 9 / 16,
    '1:1': 1,
    '4:5': 4 / 5,
};

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

/** How long a piece lasts in the edit: its stretch at its speed. */
export const lasts = (piece: Piece) =>
    (piece.to - piece.from) / (piece.speed || 1);

export const total = (pieces: Piece[]) =>
    pieces.reduce((sum, piece) => sum + lasts(piece), 0);

/** Whether the edit makes a video: any piece of it shows one. */
export const makesVideo = (
    edit: MediaEdit,
    media: Record<string, EditorMedia>,
): boolean => edit.pieces.some((piece) => media[piece.source]?.info.video);

/** Seconds as a clock: 0:42, or 0:42.5 with tenths. */
export function clock(seconds: number, tenths = false): string {
    const whole = Math.max(0, seconds);
    const minutes = Math.floor(whole / 60);
    const rest = whole - minutes * 60;

    return `${minutes}:${(tenths ? rest.toFixed(1) : Math.floor(rest).toString()).padStart(tenths ? 4 : 2, '0')}`;
}

/** A first edit of one video or sound: all of it, as it is. */
export const fresh = (one: EditorMedia): MediaEdit => ({
    pieces: [
        {
            source: one.ref_id,
            from: 0,
            to: Math.round(one.info.duration * 1000) / 1000,
            speed: 1,
            mute: false,
        },
    ],
    frame: { aspect: 'original', x: 0.5, y: 0.5, size: 0 },
    texts: [],
    sound: { own: 1, music: null, music_volume: 0.5 },
    fade: { in: 0, out: 0 },
});

const headers = () => ({
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-XSRF-TOKEN': xsrfToken(),
});

async function json<T>(response: Response, fallback: string): Promise<T> {
    const answer = await response.json().catch(() => ({}));

    if (!response.ok) {
        const first = Object.values(answer.errors ?? {})[0] as
            | string[]
            | undefined;

        throw new Error(first?.[0] ?? answer.message ?? fallback);
    }

    return answer as T;
}

/**
 * Where to start editing a Drive video or sound: it, and -- when it is an
 * edit of others -- its edit and every one in it.
 */
export async function mediaOriginal(ref: string): Promise<{
    file: DriveFile;
    edit: MediaEdit | null;
    media: Record<string, EditorMedia>;
}> {
    return json(
        await fetch(media.url(ref), { headers: headers() }),
        'Couldn’t open that.',
    );
}

/** A video or a sound to add to an edit. */
export async function mediaOf(ref: string): Promise<EditorMedia> {
    return json(
        await fetch(mediaInfo.url(ref), { headers: headers() }),
        'Couldn’t read that.',
    );
}

/** Pictures of a video at `times` (seconds), as data URLs. */
export async function framesOf(
    ref: string,
    times: number[],
    width = 160,
): Promise<(string | null)[]> {
    const answer = await json<{ frames: (string | null)[] }>(
        await fetch(
            frames.url(ref, {
                query: { times: times.map((one) => one.toFixed(2)), width },
            }),
            { headers: headers() },
        ),
        'Couldn’t draw the video’s frames.',
    );

    return answer.frames;
}

/** A picture of a sound between two times, as a data URL. */
export async function waveOf(
    ref: string,
    from: number,
    to: number,
    width = 400,
): Promise<string | null> {
    const answer = await json<{ wave: string | null }>(
        await fetch(
            wave.url(ref, {
                query: { from: from.toFixed(2), to: to.toFixed(2), width },
            }),
            { headers: headers() },
        ),
        'Couldn’t draw the sound.',
    );

    return answer.wave;
}

/**
 * Starts making `edit`: as a copy in the Drive of wherever the page is, or
 * in the place of `file`. Answers the render to follow.
 */
export async function makeMediaEdit(
    file: string,
    edit: MediaEdit,
    as: 'copy' | 'replace',
    name?: string,
): Promise<string> {
    const answer = await json<{ render: string }>(
        await fetch(owned(store, projectStore).url(), {
            method: 'POST',
            headers: headers(),
            body: JSON.stringify({ file, edit, as, ...(name ? { name } : {}) }),
        }),
        'Couldn’t start making it.',
    );

    return answer.render;
}

export async function renderOf(id: string): Promise<Render> {
    return json(
        await fetch(show.url(id), { headers: headers() }),
        'Couldn’t tell how it is going.',
    );
}
