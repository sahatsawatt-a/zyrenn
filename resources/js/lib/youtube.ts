// A YouTube video in a note: which links are one, and the addresses a video
// is shown and written at. Kept the same as App\Support\Note\YouTube.
//
// A link is one when it is youtube.com/watch?v=…, youtu.be/…, /shorts/…,
// /embed/… or /live/… (www., m., music. and youtube-nocookie.com too), with
// where it starts as t= or start= -- 90, 90s, 1m30s or 1h2m3s. Written
// without https://, as an address bar shows it, it is one too.

/** The block a video is in a note. */
export const YOUTUBE_NODE = 'youtube';

/** An address with no scheme that is YouTube's, as an address bar shows it. */
const BARE =
    /^((www|m|music)\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i;

const HOSTS = [
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtube-nocookie.com',
];

export interface YouTubeVideo {
    video: string;
    start: number | null;
}

/** "90", "90s", "1m30s", "1h2m3s" as seconds; null when it is none of them, or 0. */
export const seconds = (at: string): number | null => {
    let total: number;

    if (/^\d+s?$/.test(at)) {
        total = parseInt(at, 10);
    } else {
        const part = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(at);

        if (!part || at === '') {
            return null;
        }

        total =
            Number(part[1] ?? 0) * 3600 +
            Number(part[2] ?? 0) * 60 +
            Number(part[3] ?? 0);
    }

    return total > 0 ? total : null;
};

/**
 * The video a link is to, and the second it starts at; null when it is not
 * a link to a YouTube video.
 */
export const parseYouTube = (link: string): YouTubeVideo | null => {
    const written = link.trim();
    const typed = BARE.test(written) ? `https://${written}` : written;
    let url: URL;

    if (/\s/.test(typed)) {
        return null;
    }

    try {
        url = new URL(typed);
    } catch {
        return null;
    }

    if (!['http:', 'https:'].includes(url.protocol)) {
        return null;
    }

    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const path = url.pathname;
    let video = '';

    if (host === 'youtu.be') {
        video = path.replace(/^\//, '').split('/')[0];
    } else if (HOSTS.includes(host)) {
        video =
            path.replace(/\/$/, '') === '/watch'
                ? (url.searchParams.get('v') ?? '')
                : (/^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(path)?.[1] ?? '');
    }

    if (!/^[A-Za-z0-9_-]{11}$/.test(video)) {
        return null;
    }

    // ?t=, ?start=, or #t= as older links have it
    const at =
        url.searchParams.get('t') ??
        url.searchParams.get('start') ??
        new URLSearchParams(url.hash.replace(/^#/, '')).get('t');

    return { video, start: at !== null ? seconds(at) : null };
};

/** The link a video is written as, and opened at on YouTube. */
export const youTubeUrl = (video: string, start?: number | null) =>
    `https://www.youtube.com/watch?v=${video}${start ? `&t=${start}s` : ''}`;

/**
 * Where it plays in the note: YouTube's player that sets no cookies until it
 * is played, from the second asked for.
 */
export const youTubeEmbed = (video: string, start?: number | null) => {
    const query = new URLSearchParams({ rel: '0', playsinline: '1' });

    if (start) {
        query.set('start', String(start));
    }

    return `https://www.youtube-nocookie.com/embed/${video}?${query}`;
};

/** Its picture, as YouTube keeps it for every video. */
export const youTubeThumbnail = (video: string) =>
    `https://i.ytimg.com/vi/${video}/hqdefault.jpg`;

/** A start as it is read: 90 is "1:30", 3723 is "1:02:03". */
export const clock = (total: number | null | undefined) => {
    if (!total) {
        return '';
    }

    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const rest = String(total % 60).padStart(2, '0');

    return hours
        ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
        : `${minutes}:${rest}`;
};

/** "1:30", "1:02:03", "90" or "1m30s" as seconds; null when it is none of them. */
export const fromClock = (typed: string): number | null => {
    const text = typed.trim();

    if (/^\d+(:\d{1,2}){1,2}$/.test(text)) {
        return (
            text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) ||
            null
        );
    }

    return seconds(text);
};

/** The block for a link, with its caption; null when it is not a YouTube video. */
export const youTubeBlock = (link: string, caption?: string | null) => {
    const found = parseYouTube(link);
    const words = caption?.trim() ?? '';

    return found
        ? {
              type: YOUTUBE_NODE,
              attrs: { ...found, caption: words !== '' ? words : null },
          }
        : null;
};
