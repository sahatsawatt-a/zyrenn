import { owned } from './projects';
import { serverSaid, xsrfToken } from './utils';
import { photoCutouts, pick } from '@/routes/drive';
import { link, original, photoEdit, store } from '@/routes/drive/files';
import * as pdfRoutes from '@/routes/drive/files/pdf';
import * as pdfPictureRoutes from '@/routes/drive/files/pdf/pictures';
import * as transcriptRoutes from '@/routes/drive/files/transcript';
import { store as photoEditStore } from '@/routes/drive/photo-edits';
import { store as photoPartStore } from '@/routes/drive/photo-parts';
import { pick as projectPick } from '@/routes/projects/drive';
import { store as projectStore } from '@/routes/projects/drive/files';
import { store as projectPhotoEditStore } from '@/routes/projects/drive/photo-edits';
import { store as projectPhotoPartStore } from '@/routes/projects/drive/photo-parts';
import type { PhotoEdit } from './photo';

// A Drive file as the server describes it (DriveFile::card)
export type DriveFile = {
    ref_id: string;
    name: string;
    kind:
        | 'image'
        | 'pdf'
        | 'audio'
        | 'video'
        | 'doc'
        | 'model'
        | 'archive'
        | 'other';
    mime: string | null;
    size: number;
    is_image: boolean;
    is_video: boolean;
    url: string;
    // A spreadsheet: previewed in the Drive (SheetPreview), edited in the Spreadsheets app
    sheet?: boolean;
    // A layered picture (.ora): opened in the photo editor
    layered?: boolean;
    // A video's copy that every browser plays (PlayableCopy): wanted by an
    // iPhone's HEVC, say; null when the video plays everywhere as it is
    play?: 'making' | 'ready' | 'failed' | null;
    created_at: string;
    // Only in the Drive's own listing: the original an edited copy was made
    // from in the photo editor, and how many copies an original has
    edited_from?: { ref_id: string; name: string } | null;
    edits_count?: number;
    // Shared with anyone who has its link, and until when (null: no end)
    shared?: { url: string; until: string | null; ended: boolean } | null;
    // Only among a picture's look-alikes: how alike, 0 to 1, and whether it
    // is almost the same picture (PictureLooks::SAME)
    alike?: number;
    same?: boolean;
    // Only in an upload's answer: the same bytes already in the Drive
    same_as?: { ref_id: string; name: string; folder: string | null } | null;
    // Only in the Drive's own listing: a recording's transcript, how far it has got
    // A PDF's text and pictures, how far they have got (#77)
    pdf?: { state: TranscriptState; kind: PdfKind | null } | null;
    transcript?: {
        state: TranscriptState;
        progress: number;
        // Its words checked to the end: until then only its editors read them
        checked: boolean;
    } | null;
};

export type TranscriptState = 'waiting' | 'working' | 'done' | 'failed';

// What a recording says (Transcript::card): while it works, how far it has
// got and the words so far, each line "[HH:MM:SS] the words"
export type Transcript = {
    state: TranscriptState;
    progress: number;
    language: string | null;
    duration_ms: number | null;
    text: string | null;
    error: string | null;
    finished_at: string | null;
    // Its ground truth, put right by hand: when, and when it was gone over to the end
    truth_at: string | null;
    truth_checked_at: string | null;
    // Kept from someone who can only look until checked: who is putting it right
    held?: boolean;
    held_by?: string | null;
};

/** How far one run of speech-to-text is from the ground truth (TranscriptMeasure). */
export type TranscriptMeasure = {
    cer: number | null;
    wer: number | null;
    chars: number;
    words: number;
    char_errors: number;
    word_errors: number;
    // The truth it was measured against: when it was saved, and whether checked
    truth_at: string | null;
    checked: boolean;
};

/** One time speech-to-text made a recording out, never changed after. */
export type TranscriptRun = {
    id: number;
    model: string | null;
    language: string | null;
    backend: string | null;
    finished_at: string | null;
    measure: TranscriptMeasure | null;
    measured_at: string | null;
};

/** A run's difference from the truth: "=" both, "-" the truth only, "+" heard only. */
export type TranscriptDiff = ['=' | '-' | '+', string][];

// Kept in sync with DriveFile::IMAGE_MIMES
export const IMAGE_MIMES = [
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/avif',
    'image/svg+xml',
];

// Kept in sync with DriveFile::VIDEO_MIMES
export const VIDEO_MIMES = [
    'video/mp4',
    'video/x-m4v',
    'video/quicktime',
    'video/webm',
    'video/ogg',
    // MKV and AVI, played from a copy (DriveFile::REPACKED_MIMES)
    'video/x-matroska',
    'video/x-msvideo',
    'video/avi',
];

export const isImageFile = (file: File) => IMAGE_MIMES.includes(file.type);

export const isVideoFile = (file: File) => VIDEO_MIMES.includes(file.type);

/** What can be shown in a note or on a board: a picture, or a video that plays there. */
export type MediaKind = 'image' | 'video';

/**
 * What the media picker can pick: those, a 3D model to turn (a note only),
 * or pictures and videos together (a note's carousel), each then its own kind.
 */
export type PickKind = MediaKind | 'model' | 'media';

const jsonHeaders = () => ({
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
});

/**
 * Upload one file into the root of the Drive of wherever the page is: the
 * project's, so everyone in it can see the picture, or the user's own.
 * `onProgress` hears how much of it has gone, from 0 to 1 -- a video can take
 * a while, and fetch() can't say. The upload queue (features/drive/uploads)
 * says where instead -- the Drive and folder a file was dropped in -- and
 * holds on to the request, to stop it.
 */
export function uploadToDrive(
    file: File,
    onProgress?: (fraction: number) => void,
    where: {
        url?: string;
        folder?: string | null;
        request?: (request: XMLHttpRequest) => void;
        // A file of the same name in the folder: kept beside it, or replaced
        onSame?: 'keep' | 'replace' | null;
    } = {},
): Promise<DriveFile> {
    const body = new FormData();
    body.append('files[]', file);

    if (where.folder) {
        body.append('folder', where.folder);
    }

    if (where.onSame) {
        body.append('on_same', where.onSame);
    }

    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', where.url ?? owned(store, projectStore).url());

        for (const [name, value] of Object.entries(jsonHeaders())) {
            request.setRequestHeader(name, value);
        }

        request.upload.onprogress = (event) => {
            if (event.lengthComputable) {
                onProgress?.(event.loaded / event.total);
            }
        };

        request.onload = () => {
            if (request.status >= 200 && request.status < 300) {
                resolve(JSON.parse(request.responseText).files[0]);

                return;
            }

            reject(
                new Error(
                    refusal(request) ??
                        (request.status === 413 || request.status === 422
                            ? `${file.name} is too large or not allowed.`
                            : `Couldn’t upload ${file.name}.`),
                ),
            );
        };
        request.onerror = () =>
            reject(new Error(`Couldn’t upload ${file.name}.`));
        request.onabort = () => reject(new UploadStopped());

        where.request?.(request);
        request.send(body);
    });
}

/**
 * Which of `files` are in the folder already, by name and size: asked before
 * they go up, at the Drive's upload address `url` and "/check". None when it
 * can't be told, so the files go up as they would have.
 */
export async function sameInDrive(
    url: string,
    folder: string | null,
    files: File[],
): Promise<{ ref_id: string; name: string; size: number }[]> {
    try {
        const response = await fetch(`${url}/check`, {
            method: 'POST',
            headers: { ...jsonHeaders(), 'Content-Type': 'application/json' },
            body: JSON.stringify({
                folder,
                files: files.map((file) => ({
                    name: file.name,
                    size: file.size,
                })),
            }),
        });

        return response.ok ? ((await response.json()).same ?? []) : [];
    } catch {
        return [];
    }
}

/** An upload stopped on purpose, which is no failure to show. */
export class UploadStopped extends Error {
    constructor() {
        super('Stopped.');
    }
}

/** Why the server turned a file away, in its own words, when it says. */
const refusal = (request: XMLHttpRequest): string | null => {
    try {
        const answer = JSON.parse(request.responseText) as {
            errors?: Record<string, string[]>;
        };

        return Object.values(answer.errors ?? {})[0]?.[0] ?? null;
    } catch {
        return null;
    }
};

/**
 * A link that opens a Drive file without signing in, for half an hour --
 * for an app on this computer to fetch it, as a slicer does a design.
 */
export async function driveFileLink(refId: string): Promise<string> {
    const response = await fetch(link.url(refId), { headers: jsonHeaders() });

    if (!response.ok) {
        throw new Error('Couldn’t make a link to it.');
    }

    return (await response.json()).url;
}

/**
 * The Drive images (or videos, or 3D models) of wherever the page is, newest first,
 * optionally filtered by name.
 */
export async function listDriveMedia(
    kind: PickKind | 'any',
    query = '',
): Promise<DriveFile[]> {
    const response = await fetch(
        owned(pick, projectPick).url({
            query: { kind, ...(query ? { q: query } : {}) },
        }),
        { headers: jsonHeaders() },
    );

    if (!response.ok) {
        throw new Error('Couldn’t load your Drive.');
    }

    return (await response.json()).files;
}

/** A Drive file's ref_id, when a picture's address is one of ours. */
export const driveRefOf = (src: string): string | null =>
    src.match(
        /^(?:https?:\/\/[^/]+)?\/drive\/files\/([A-Za-z0-9]+)(?:[/?#]|$)/,
    )?.[1] ?? null;

/**
 * A Drive picture's address for its small copy (Thumbnails): as wide as a page
 * or a card, or a pin on a map -- or the picture itself while that is made.
 * Any other address is as it is, and so is one past the file's own
 * (/drive/files/x/original).
 */
export const smallCopy = (
    src: string,
    as: 'page' | 'pin',
    refOf: (src: string) => string | null = driveRefOf,
): string =>
    refOf(src) &&
    /\/files\/[A-Za-z0-9]+(?:\?|$)/.test(src) &&
    !src.includes('#')
        ? `${src}${src.includes('?') ? '&' : '?'}as=${as}`
        : src;

/**
 * Where to start editing a Drive picture: the original it was made from in
 * the photo editor, and the edit that made it -- when there is one.
 */
export async function photoOriginal(ref: string): Promise<{
    file: DriveFile;
    source: DriveFile | null;
    edit: PhotoEdit | null;
}> {
    const response = await fetch(original.url(ref), {
        headers: jsonHeaders(),
    });

    if (!response.ok) {
        throw new Error('Couldn’t open that picture.');
    }

    return response.json();
}

/** Nested values as PHP reads a form: edit[crop][x], edit[hidden][0][style]. */
const appendFields = (body: FormData, name: string, value: unknown) => {
    if (value !== null && typeof value === 'object') {
        for (const [key, each] of Object.entries(value)) {
            appendFields(body, `${name}[${key}]`, each);
        }
    } else {
        body.append(
            name,
            String(typeof value === 'boolean' ? Number(value) : value),
        );
    }
};

/** The layered file (.ora) kept beside the picture, when there is one. */
const withLayered = (body: FormData, layered: Blob | null) => {
    if (layered) {
        body.append('layered', layered, 'layered.ora');
    }
};

/** A form holding a picture from the photo editor, named by its type: photo.jpg, photo.png. */
const photoForm = (blob: Blob) => {
    const body = new FormData();
    const ext =
        blob.type.split('/')[1] === 'jpeg' ? 'jpg' : blob.type.split('/')[1];
    body.append('file', blob, `photo.${ext}`);

    return body;
};

/**
 * What to keep of a photo with its background removed: a grey picture, white
 * what it is of -- or, while the graphics card is taken, what it waits for.
 */
export async function photoCutout(
    photo: Blob,
    signal?: AbortSignal,
): Promise<{ kept: Blob } | { waiting: string }> {
    const body = new FormData();
    body.append('photo', photo, 'photo.jpg');
    const response = await fetch(photoCutouts.url(), {
        method: 'POST',
        headers: jsonHeaders(),
        body,
        signal,
    });

    if (response.status === 202) {
        return response.json();
    }

    if (!response.ok) {
        throw new Error(
            serverSaid(await response.json().catch(() => ({}))) ??
                'The background couldn’t be removed.',
        );
    }

    return { kept: await response.blob() };
}

/**
 * A picture a photo's layer is made of -- uploaded or pasted onto it, part
 * of it copied out or filled, a mask -- kept in the Drive of wherever the
 * page is, in its "Photo editor parts" folder.
 */
export async function savePhotoPart(
    picture: Blob,
    name: string,
): Promise<DriveFile> {
    const body = new FormData();
    const ext =
        picture.type === 'image/jpeg'
            ? 'jpg'
            : (picture.type.split('/')[1] ?? 'png');
    body.append('file', picture, `${name.replace(/\.[a-z0-9]+$/i, '')}.${ext}`);
    body.append('name', name);

    const response = await fetch(
        owned(photoPartStore, projectPhotoPartStore).url(),
        { method: 'POST', headers: jsonHeaders(), body },
    );

    if (!response.ok) {
        throw new Error(
            response.status === 403
                ? 'You can’t add pictures here.'
                : response.status === 413 || response.status === 422
                  ? `${name} is too large or not a picture.`
                  : `Couldn’t keep ${name}.`,
        );
    }

    return (await response.json()).file;
}

/**
 * Put a picture from the photo editor in the place of the Drive picture
 * `file` (a ref_id): the same file and link, as made by `edit`. One that was
 * an original is kept beside it, as what the edit was made from.
 */
export async function replacePhotoEdit(
    blob: Blob,
    file: string,
    edit: PhotoEdit,
    layered: Blob | null = null,
): Promise<DriveFile> {
    const body = photoForm(blob);
    appendFields(body, 'edit', edit);
    withLayered(body, layered);

    const response = await fetch(photoEdit.url(file), {
        method: 'POST',
        headers: jsonHeaders(),
        body,
    });

    if (!response.ok) {
        throw new Error(
            response.status === 403
                ? 'You can’t change this picture. Save it as a new one instead.'
                : 'Couldn’t replace the picture.',
        );
    }

    return (await response.json()).file;
}

/**
 * Keep a picture from the photo editor in the Drive of wherever the page is,
 * as made from `source` (a Drive picture's ref_id) by `edit`.
 */
export async function savePhotoEdit(
    blob: Blob,
    source: string | null,
    edit: PhotoEdit,
    layered: Blob | null = null,
): Promise<DriveFile> {
    const body = photoForm(blob);
    withLayered(body, layered);

    if (source) {
        body.append('source', source);
        appendFields(body, 'edit', edit);
    }

    const response = await fetch(
        owned(photoEditStore, projectPhotoEditStore).url(),
        { method: 'POST', headers: jsonHeaders(), body },
    );

    if (!response.ok) {
        throw new Error(
            response.status === 403
                ? 'You can’t add pictures here.'
                : 'Couldn’t save the picture.',
        );
    }

    return (await response.json()).file;
}

/**
 * A recording's transcript as far as it has got, or null when none was asked
 * for, and each run that made it out, the latest first.
 */
export async function transcriptOf(
    ref: string,
): Promise<{ transcript: Transcript | null; runs: TranscriptRun[] }> {
    const response = await fetch(transcriptRoutes.show.url(ref), {
        headers: jsonHeaders(),
    });

    if (!response.ok) {
        throw new Error('Couldn’t load the transcript.');
    }

    return response.json();
}

/** One run: what it heard, and how that differs from the truth once measured. */
export async function transcriptRunOf(
    ref: string,
    run: number,
): Promise<{
    run: TranscriptRun;
    text: string | null;
    diff: TranscriptDiff | null;
}> {
    const response = await fetch(transcriptRoutes.run.url([ref, run]), {
        headers: jsonHeaders(),
    });

    if (!response.ok) {
        throw new Error('Couldn’t load that run.');
    }

    return response.json();
}

/** Transcribe a recording, or again; one already under way is given back as it is. */
export async function transcribe(ref: string): Promise<Transcript> {
    const response = await fetch(transcriptRoutes.store.url(ref), {
        method: 'POST',
        headers: jsonHeaders(),
    });

    if (!response.ok && response.status !== 409) {
        throw new Error(
            (await response.json().catch(() => null))?.message ??
                'Couldn’t start transcribing.',
        );
    }

    return (await response.json()).transcript;
}

/** A recording's ground truth, put right by hand: all of it, a piece a line. */
export async function saveTranscript(
    ref: string,
    text: string,
    checked: boolean,
): Promise<Transcript> {
    const response = await fetch(transcriptRoutes.update.url(ref), {
        method: 'PATCH',
        headers: { ...jsonHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, checked }),
    });

    if (!response.ok) {
        throw new Error(
            response.status === 403
                ? 'You can’t change this transcript.'
                : ((await response.json().catch(() => null))?.message ??
                      'Couldn’t save the transcript.'),
        );
    }

    return (await response.json()).transcript;
}

/**
 * Keep a finished transcript as a note beside the recording -- each piece
 * after where it starts, or the words alone; its address.
 */
export async function transcriptToNote(
    ref: string,
    times: boolean,
): Promise<{ url: string; title: string }> {
    const response = await fetch(transcriptRoutes.note.url(ref), {
        method: 'POST',
        headers: { ...jsonHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ times }),
    });

    if (!response.ok) {
        throw new Error('Couldn’t save it as a note.');
    }

    return response.json();
}

// ------------------------------------------------------------------ PDFs (#77)
// A digital PDF's own text, page by page, and the pictures it holds
// (PdfExtract::card). No page is read by OCR: a scan is said to be one.

export type PdfKind = 'digital' | 'mixed' | 'scanned' | 'empty';

export type PdfPageKind = 'text' | 'empty' | 'scan' | 'ocr-layer';

export type PdfExtract = {
    state: TranscriptState;
    kind: PdfKind | null;
    page_count: number | null;
    pages: { kind: PdfPageKind; text: string }[];
    pictures: { page: number; width: number; height: number; ext: string }[];
    error: string | null;
    finished_at: string | null;
};

/** What was taken from a PDF, and whether this machine can take it. */
export async function pdfExtract(
    ref: string,
): Promise<{ pdf: PdfExtract | null; on: boolean }> {
    const response = await fetch(pdfRoutes.show.url(ref), {
        headers: jsonHeaders(),
    });

    if (!response.ok) {
        throw new Error('Couldn’t load what was taken from the PDF.');
    }

    return response.json();
}

/** Takes a PDF's text and pictures out, again if it was. */
export async function extractPdf(ref: string): Promise<PdfExtract> {
    const response = await fetch(pdfRoutes.store.url(ref), {
        method: 'POST',
        headers: jsonHeaders(),
    });

    if (!response.ok && response.status !== 409) {
        throw new Error(
            (await response.json().catch(() => null))?.message ??
                'Couldn’t start reading the PDF.',
        );
    }

    return (await response.json()).pdf;
}

export const pdfPicture = (ref: string, n: number) =>
    pdfRoutes.picture.url({ file: ref, n });

/** Puts a PDF's pictures into the Drive, in a folder beside it. */
export async function keepPdfPictures(
    ref: string,
): Promise<{ folder: { ref_id: string; name: string }; count: number }> {
    const response = await fetch(pdfPictureRoutes.store.url(ref), {
        method: 'POST',
        headers: jsonHeaders(),
    });

    if (!response.ok) {
        throw new Error(
            (await response.json().catch(() => null))?.message ??
                'Couldn’t put the pictures in the Drive.',
        );
    }

    return response.json();
}
