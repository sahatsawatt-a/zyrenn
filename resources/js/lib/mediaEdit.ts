import { NEUTRAL } from './mediaGrade.mjs';
import type { Grade } from './mediaGrade.mjs';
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
    // The Drive video or sound it is of; '' (or none, as kept) for a title card
    source: string;
    // A title card instead: its words on the frame's background, for to - from seconds
    card?: { text: string };
    // Where it starts and ends in it, in seconds
    from: number;
    to: number;
    speed: number;
    mute: boolean;
    // Its own sound's gain, in dB
    gain?: number;
    // Its colour: mediaGrade.mjs says what each does
    grade?: Grade;
    // Into the next piece: the two overlap, so the edit is that much shorter
    transition?: { kind: TransitionKind; duration: number };
};

export type TransitionKind =
    | 'fade'
    | 'fadeblack'
    | 'wipeleft'
    | 'wiperight'
    | 'slideleft'
    | 'slideright'
    | 'dissolve';

export type Words = {
    text: string;
    // When it shows and goes, in the edit's own time
    from: number;
    to: number;
    place: 'top' | 'middle' | 'bottom';
    style: 'caption' | 'title';
};

export type Aspect = 'original' | '16:9' | '9:16' | '1:1' | '4:5';

export type { Grade };

export type Loudness = -14 | -16 | -23;

export type Codec = 'h264' | 'hevc';

/** How it is encoded: only what was set; left out, as ever. */
export type MediaExport = {
    codec?: Codec;
    // One or the other: a constant quality, or a bitrate in kbps
    crf?: number;
    bitrate?: number;
    preset?: string;
    fps?: number;
    audio_bitrate?: number;
    bt709?: boolean;
};

export type MediaEdit = {
    pieces: Piece[];
    frame: {
        aspect: Aspect;
        x: number;
        y: number;
        size: 0 | 1080 | 720 | 480;
        // Films of another shape fitted whole on the background, or cut to fill
        fit?: 'cover' | 'contain';
        background?: string;
    };
    texts: Words[];
    sound: {
        own: number;
        music: string | null;
        music_volume: number;
        // A loudness target in LUFS; how far music drops under its own sound,
        // in dB; its own sound's low-cut in Hz and noise reduction in dB
        loudness?: Loudness;
        duck?: number;
        low_cut?: number;
        noise?: number;
    };
    fade: { in: number; out: number };
    export?: MediaExport;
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
    // How a loudness target came out: 'linear' is one gain throughout
    loudness?: {
        target: number;
        before: number | null;
        after: number | null;
        peak: number | null;
        mode: 'linear' | 'dynamic' | 'silent';
    };
};

export const ASPECTS: Record<Aspect, number | null> = {
    original: null,
    '16:9': 16 / 9,
    '9:16': 9 / 16,
    '1:1': 1,
    '4:5': 4 / 5,
};

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4];

// The same as App\Support\Drive\MediaEdit's: x265's CRF runs about four higher
export const CRF: Record<Codec, { least: number; most: number; as: number }> = {
    h264: { least: 10, most: 40, as: 22 },
    hevc: { least: 12, most: 44, as: 26 },
};
export const PRESETS = [
    'ultrafast',
    'superfast',
    'veryfast',
    'faster',
    'fast',
    'medium',
    'slow',
    'slower',
    'veryslow',
];
export const FRAME_RATES = [24, 25, 30, 50, 60];
export const AUDIO_BITRATES = [96, 128, 160, 192, 256, 320];

/** One thing of a piece's grade changed: what changes nothing is not kept. */
export function setGrade(
    piece: Piece,
    key: 'exposure' | 'contrast' | 'saturation' | 'temperature' | 'tint',
    value: number,
): void {
    const grade = { ...piece.grade };

    if (value === NEUTRAL[key]) {
        delete grade[key];
    } else {
        grade[key] = value;
    }

    keepGrade(piece, grade);
}

/** One channel of a piece's lift, gamma or gain changed. */
export function setGradeChannel(
    piece: Piece,
    key: 'lift' | 'gamma' | 'gain',
    channel: 0 | 1 | 2,
    value: number,
): void {
    const grade = { ...piece.grade };
    const three = [...(grade[key] ?? NEUTRAL[key])] as [number, number, number];
    three[channel] = value;

    if (three.every((one, at) => one === NEUTRAL[key][at])) {
        delete grade[key];
    } else {
        grade[key] = three;
    }

    keepGrade(piece, grade);
}

function keepGrade(piece: Piece, grade: Grade): void {
    if (Object.keys(grade).length) {
        piece.grade = grade;
    } else {
        delete piece.grade;
    }
}

/** One thing of how it is encoded changed: nothing set, nothing kept. */
export function setExport<K extends keyof MediaExport>(
    edit: MediaEdit,
    key: K,
    value: MediaExport[K] | null,
): void {
    const settings = { ...edit.export };

    if (value === null || value === undefined) {
        delete settings[key];
    } else {
        settings[key] = value;
    }

    if (Object.keys(settings).length) {
        edit.export = settings;
    } else {
        delete edit.export;
    }
}

/** How long a piece lasts in the edit: its stretch at its speed. */
export const lasts = (piece: Piece) =>
    (piece.to - piece.from) / (piece.speed || 1);

/** How long a piece overlaps the next: its transition, if there is a next. */
export const overlap = (pieces: Piece[], at: number) =>
    at < pieces.length - 1 ? (pieces[at].transition?.duration ?? 0) : 0;

/** How long a piece holds the line before the next one starts. */
export const held = (pieces: Piece[], at: number) =>
    lasts(pieces[at]) - overlap(pieces, at);

// Kept the same as MediaEdit::duration() and render.mjs's totalOf()
export const total = (pieces: Piece[]) =>
    pieces.reduce((sum, _, at) => sum + held(pieces, at), 0);

export const TRANSITIONS: Record<TransitionKind, string> = {
    fade: 'Cross fade',
    dissolve: 'Dissolve',
    fadeblack: 'Through black',
    wipeleft: 'Wipe left',
    wiperight: 'Wipe right',
    slideleft: 'Slide left',
    slideright: 'Slide right',
};
const LONGEST_TRANSITION = 10;

/**
 * The longest transition a piece may have into the next: no longer than either,
 * and leaving room for the other transition each may have.
 */
export function transitionMost(pieces: Piece[], at: number): number {
    if (at >= pieces.length - 1) {
        return 0;
    }

    return Math.min(
        LONGEST_TRANSITION,
        lasts(pieces[at]) - (at > 0 ? overlap(pieces, at - 1) : 0),
        lasts(pieces[at + 1]) - overlap(pieces, at + 1),
    );
}

/** One of the sound's expert settings: off is not kept. */
export function setSound(
    edit: MediaEdit,
    key: 'loudness' | 'duck' | 'low_cut' | 'noise',
    value: number | null,
): void {
    if (value) {
        (edit.sound as Record<string, unknown>)[key] = value;
    } else {
        delete edit.sound[key];
    }
}

/** How a loudness target came out, in words; nothing for silence. */
export function loudnessSaid(
    loudness: NonNullable<Render['loudness']>,
): string {
    if (loudness.mode === 'silent' || loudness.after === null) {
        return '';
    }

    return loudness.mode === 'dynamic'
        ? `Sound at ${loudness.after.toFixed(1)} LUFS. One steady level would have passed the peak limit, so its level was varied to fit.`
        : `Sound at ${loudness.after.toFixed(1)} LUFS.`;
}

/** Whether the edit makes a video: any piece of it shows one -- a card is a picture. */
export const makesVideo = (
    edit: MediaEdit,
    media: Record<string, EditorMedia>,
): boolean =>
    edit.pieces.some(
        (piece) => !!piece.card || media[piece.source]?.info.video,
    );

/** The longest a title card is shown, in seconds (MediaEdit::LONGEST_CARD). */
export const LONGEST_CARD = 10;

/** A title card of `seconds`, with these words. */
export const titleCard = (text: string, seconds = 2): Piece => ({
    source: '',
    card: { text },
    from: 0,
    to: Math.min(seconds, LONGEST_CARD),
    speed: 1,
    mute: true,
});

/** The background a film fitted whole sits on, and a card is drawn on. */
export const backgroundOf = (edit: MediaEdit): string =>
    /^#[0-9a-f]{6}$/i.test(edit.frame.background ?? '')
        ? edit.frame.background!
        : '#000000';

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
