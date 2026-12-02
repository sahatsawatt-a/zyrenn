import { xsrfToken } from '@/lib/utils';
import * as downloads from '@/routes/downloads';

// The Downloader's calls (DownloadController, #185, #199): a video, or a
// post's photos and videos, from a link downloaded into one's Drive, in
// Downloads.

/** What is at a link: a video and the qualities it comes in, or a post's pieces. */
export type LinkLook = {
    kind: 'video' | 'post';
    title: string;
    uploader: string | null;
    duration: number | null;
    picture: string | null;
    site: string | null;
    url: string | null;
    heights: number[];
    // Roughly how big at each height ("1080"), and the sound alone ("audio")
    sizes: Record<string, number | null>;
    // A post's photos and videos, in order, each with a small picture
    items?: { kind: 'photo' | 'video'; picture: string | null }[];
};

// best, sound only, up to a resolution, or every piece of a post
export type DownloadQuality = 'best' | 'audio' | 'post' | `${number}`;

export type Download = {
    ref_id: string;
    url: string;
    quality: DownloadQuality;
    // The video's cover picture kept beside it
    cover: boolean;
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
    // video, sound, merging, cover, "photo 3 of 10" or saving
    stage: string | null;
    speed: number | null;
    eta: number | null;
    // Putting its files in the Drive: how many so far, of how many
    kept: number | null;
    of: number | null;
    error: string | null;
    // Its (first) file
    file: {
        ref_id: string;
        name: string;
        size: number;
        url: string;
        folder: string | null;
    } | null;
    // How many files it made, how big together, and the folder they are in
    files: number;
    bytes: number | null;
    folder: { ref_id: string; name: string } | null;
    created_at: string | null;
};

const headers = () => ({
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': xsrfToken(),
});

const sendJson = (body: Record<string, unknown>) => ({
    method: 'POST',
    headers: { ...headers(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});

const refused = async (response: Response, fallback: string) => {
    const said = await response.json().catch(() => null);
    const firstError = said?.errors
        ? (Object.values(said.errors)[0] as string[])[0]
        : null;

    return new Error(firstError ?? said?.message ?? fallback);
};

/** What is at a link. */
export async function lookAtLink(url: string): Promise<LinkLook> {
    const response = await fetch(downloads.look.url(), sendJson({ url }));

    if (!response.ok) {
        throw await refused(response, 'Couldn’t read that link.');
    }

    return response.json();
}

/** One's downloads, the newest first. */
export async function listDownloads(): Promise<Download[]> {
    const response = await fetch(downloads.list.url(), { headers: headers() });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t load your downloads.');
    }

    return (await response.json()).downloads;
}

/** Starts downloading what was looked at: at a quality, or every piece of a post. */
export async function startDownload(
    url: string,
    quality: DownloadQuality,
    look: LinkLook | null,
    cover = false,
): Promise<Download> {
    const response = await fetch(
        downloads.store.url(),
        sendJson({
            url,
            quality,
            cover,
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
export async function stopDownload(ref: string): Promise<Download> {
    const response = await fetch(downloads.stop.url(ref), sendJson({}));

    if (!response.ok) {
        throw await refused(response, 'Couldn’t stop it.');
    }

    return (await response.json()).download;
}

/** Takes a download off the list; the files it made stay in the Drive. */
export async function forgetDownload(ref: string): Promise<void> {
    const response = await fetch(downloads.destroy.url(ref), {
        method: 'DELETE',
        headers: headers(),
    });

    if (!response.ok) {
        throw await refused(response, 'Couldn’t take it off the list.');
    }
}
