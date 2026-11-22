import { xsrfToken } from '@/lib/utils';
import * as lab from '@/routes/lab';
import * as labDocuments from '@/routes/lab/documents';
import * as labVideos from '@/routes/lab/videos';

// The Lab's calls (LabController): a file goes as an upload, or as the
// ref_id of one of the Drive's, under `{field}_drive`. Nothing is kept.

/** A file chosen to try: one from this device, or one of the Drive's. */
export type LabPick = {
    name: string;
    kind: string;
    // Shown or played on the page: an object URL, or the Drive's address
    url: string;
    file?: File;
    drive?: string;
};

export type PictureLook = {
    name: string;
    // The picture with where the model looks drawn over it, and the map alone
    over: string;
    map: string;
    grid: [number, number];
    device: string;
};

export type PicturesResult = {
    pictures: PictureLook[];
    alike: number | null;
    says: string | null;
    ms: number;
};

export type Heard = {
    text: string;
    language: string | null;
    duration_ms: number | null;
    segments: { from: number | null; to: number | null; text: string }[];
    backend: string | null;
    model: string | null;
    ms: number;
};

export type SpeechLine =
    | { type: 'progress'; pct: number }
    | { type: 'segment'; text: string; t: string }
    | ({ type: 'result' } & Heard)
    | { type: 'error'; message: string };

export type ReadWord = {
    text: string;
    conf: number;
    box: [number, number, number, number];
};

export type ReadPage = {
    width: number;
    height: number;
    text: string;
    confidence: number | null;
    words: ReadWord[];
    // A PDF's: the page as a picture, and the text the PDF holds
    picture?: string;
    embedded?: string;
    embedded_quality?: number;
};

export type TextResult = {
    kind: 'image' | 'pdf';
    lang: string;
    page_count: number;
    pages: ReadPage[];
    ms: number;
};

const headers = () => ({
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
});

const form = (
    picks: Record<string, LabPick | null>,
    fields: Record<string, string> = {},
) => {
    const body = new FormData();

    for (const [field, pick] of Object.entries(picks)) {
        if (pick?.file) {
            body.append(field, pick.file);
        } else if (pick?.drive) {
            body.append(`${field}_drive`, pick.drive);
        }
    }

    for (const [name, value] of Object.entries(fields)) {
        body.append(name, value);
    }

    return body;
};

/** What the server said was wrong, in its words. */
const refused = async (response: Response, fallback: string) => {
    const said = await response.json().catch(() => null);
    const firstError = said?.errors
        ? (Object.values(said.errors)[0] as string[])[0]
        : null;

    return new Error(
        firstError ??
            said?.message ??
            (response.status === 413 ? 'That file is too big.' : fallback),
    );
};

/** Where DINO looks in one picture, or two and how alike they are. */
export async function lookAtPictures(
    first: LabPick,
    second: LabPick | null,
): Promise<PicturesResult> {
    const response = await fetch(lab.pictures.url(), {
        method: 'POST',
        headers: headers(),
        body: form({ first, second }),
    });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t look at the pictures.');
    }

    return response.json();
}

/**
 * A recording made into words, each line of the answer handed to `heard`
 * as it comes: progress, each piece, then the whole.
 */
export async function transcribeLive(
    recording: LabPick,
    language: string,
    heard: (line: SpeechLine) => void,
): Promise<void> {
    const response = await fetch(lab.speech.url(), {
        method: 'POST',
        headers: headers(),
        body: form({ recording }, { language }),
    });

    if (!response.ok || !response.body) {
        throw await refused(response, 'Couldn’t transcribe it.');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    for (;;) {
        const { done, value } = await reader.read();

        buffer += decoder.decode(value ?? new Uint8Array(), {
            stream: !done,
        });

        let end = buffer.indexOf('\n');

        while (end !== -1) {
            const line = buffer.slice(0, end).trim();
            buffer = buffer.slice(end + 1);

            if (line) {
                heard(JSON.parse(line) as SpeechLine);
            }

            end = buffer.indexOf('\n');
        }

        if (done) {
            break;
        }
    }
}

/** The words Tesseract reads in a picture or a PDF. */
export async function readText(
    document: LabPick,
    lang: string,
): Promise<TextResult> {
    const response = await fetch(lab.text.url(), {
        method: 'POST',
        headers: headers(),
        body: form({ document }, { lang }),
    });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t read it.');
    }

    return response.json();
}

// --- Documents (#86): each way of reading a page's layout, on its own -------------------------------

/** One kind of region, as every method's answer names it. */
export type RegionKind =
    | 'title'
    | 'text'
    | 'list'
    | 'table'
    | 'figure'
    | 'formula'
    | 'caption'
    | 'header'
    | 'footer'
    | 'form';

export type DocRegion = {
    kind: RegionKind;
    box: [number, number, number, number];
    text?: string;
    order?: number;
    label?: string;
    html?: string;
};

/** How a method's reading of a test page was scored (score.py). */
export type DocScores = Partial<
    Record<
        | 'cer'
        | 'cer_spaced'
        | 'found'
        | 'regions'
        | 'regions_any'
        | 'order'
        | 'table_cells'
        | 'table_shape'
        | 'ms',
        number | null
    >
> & { error?: string };

/** One method's reading of a page. */
export type DocResult = {
    regions?: DocRegion[];
    text?: string;
    markdown?: string;
    tables?: string[];
    notes?: string;
    ms?: number;
    error?: string;
    scores?: DocScores | null;
    // A page of your own: its size, and a PDF's page as drawn
    width?: number;
    height?: number;
    picture?: string | null;
};

export type DocMethod = {
    key: string;
    method: string;
    variant: string | null;
    name: string;
    about: string;
};

export type LiveMethod = {
    key: string;
    name: string;
    about: string;
    variants: string[];
};

export type DocPageInfo = {
    id: string;
    set: string;
    scenario: string;
    lang: 'th' | 'en';
    pdf: boolean;
};

export type DocsOverview = {
    pages: DocPageInfo[];
    methods: DocMethod[];
    // method key -> {all: {measure: mean}, <set>: {...}, pages, errors}
    summary: Record<string, Record<string, unknown>>;
    // method key -> page id -> its scores
    scores: Record<string, Record<string, DocScores>>;
    live: LiveMethod[];
};

export type DocPage = {
    page: DocPageInfo & {
        image: string;
        answer: {
            text?: string;
            part?: string;
            words?: string[];
            regions?: DocRegion[];
            tables?: string[];
        };
    };
    results: Record<string, DocResult>;
};

/** The test's pages, every method run on them with its mean scores, and the methods this machine runs live. */
export async function documentsOverview(): Promise<DocsOverview> {
    const response = await fetch(lab.documents.url(), { headers: headers() });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t load the test.');
    }

    return response.json();
}

/** One test page: its right answer, and each method's reading with its scores. */
export async function documentsPage(id: string): Promise<DocPage> {
    const response = await fetch(labDocuments.page.url(id), {
        headers: headers(),
    });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t load that page.');
    }

    return response.json();
}

export const documentPicture = (id: string) => labDocuments.picture.url(id);

/** One method's reading of a picture or a PDF of your own (a PDF's first page). */
export async function readDocument(
    document: LabPick,
    method: string,
    lang: string,
): Promise<DocResult> {
    const response = await fetch(labDocuments.read.url(), {
        method: 'POST',
        headers: headers(),
        body: form({ document }, { method, lang }),
    });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t read it.');
    }

    return response.json();
}

// ------------------------------------------------------------------ Videos
// The Videos tab (LabVideoController, #185): a video from a link downloaded
// into one's Drive, in Downloads. Unlike the rest of the Lab, it is kept.

/** What a link's video is, and the qualities it comes in. */
export type VideoLook = {
    title: string;
    uploader: string | null;
    duration: number | null;
    picture: string | null;
    site: string | null;
    url: string | null;
    heights: number[];
    // Roughly how big at each height ("1080"), and the sound alone ("audio")
    sizes: Record<string, number | null>;
};

export type VideoQuality = 'best' | 'audio' | `${number}`;

export type VideoDownload = {
    ref_id: string;
    url: string;
    quality: VideoQuality;
    title: string | null;
    uploader: string | null;
    duration: number | null;
    picture: string | null;
    status:
        | 'waiting'
        | 'downloading'
        | 'saving'
        | 'done'
        | 'failed'
        | 'stopped';
    percent: number;
    // video, sound, merging or saving
    stage: string | null;
    speed: number | null;
    eta: number | null;
    error: string | null;
    file: {
        ref_id: string;
        name: string;
        size: number;
        url: string;
        folder: string | null;
    } | null;
    created_at: string | null;
};

const sendJson = (body: Record<string, unknown>) => ({
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});

/** What the video at a link is. */
export async function lookAtVideo(url: string): Promise<VideoLook> {
    const response = await fetch(labVideos.look.url(), sendJson({ url }));

    if (!response.ok) {
        throw await refused(response, 'Couldn’t read that link.');
    }

    return response.json();
}

/** One's downloads, the newest first. */
export async function videoDownloads(): Promise<VideoDownload[]> {
    const response = await fetch(lab.videos.url(), { headers: headers() });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t load your downloads.');
    }

    return (await response.json()).downloads;
}

/** Starts downloading the video looked at, at a quality. */
export async function downloadVideo(
    url: string,
    quality: VideoQuality,
    look: VideoLook | null,
): Promise<VideoDownload> {
    const response = await fetch(
        labVideos.store.url(),
        sendJson({
            url,
            quality,
            title: look?.title ?? null,
            uploader: look?.uploader ?? null,
            duration: look?.duration ?? null,
            picture: look?.picture ?? null,
        }),
    );

    if (!response.ok) {
        throw await refused(response, 'Couldn’t start the download.');
    }

    return (await response.json()).download;
}

/** Stops a download where it is. */
export async function stopVideo(ref: string): Promise<VideoDownload> {
    const response = await fetch(labVideos.stop.url(ref), sendJson({}));

    if (!response.ok) {
        throw await refused(response, 'Couldn’t stop it.');
    }

    return (await response.json()).download;
}

/** Takes a download off the list; the file it made stays in the Drive. */
export async function forgetVideo(ref: string): Promise<void> {
    const response = await fetch(labVideos.destroy.url(ref), {
        method: 'DELETE',
        headers: headers(),
    });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t take it off the list.');
    }
}

// ------------------------------------------------------------------ PDF
// A digital PDF taken apart, as the Drive does it (#77): each page's own text
// or what the page is instead, and the pictures it holds. No OCR; nothing kept.

export type PdfRead = {
    kind: 'digital' | 'mixed' | 'scanned' | 'empty' | null;
    page_count: number | null;
    pages: { kind: 'text' | 'empty' | 'scan' | 'ocr-layer'; text: string }[];
    pictures: {
        page: number;
        width: number;
        height: number;
        ext: string;
        url: string;
    }[];
    ms: number;
};

/** A PDF of this device's or the Drive's, taken apart. */
export async function readPdf(document: LabPick): Promise<PdfRead> {
    const response = await fetch(lab.pdf.url(), {
        method: 'POST',
        headers: headers(),
        body: form({ document }),
    });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t read the PDF.');
    }

    return response.json();
}
