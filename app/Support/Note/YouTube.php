<?php

namespace App\Support\Note;

/**
 * A YouTube video in a note: which links are one, and the addresses a video
 * is shown and written at. Kept the same as resources/js/lib/youtube.ts.
 *
 * A link is one when it is youtube.com/watch?v=…, youtu.be/…, /shorts/…,
 * /embed/… or /live/… (www., m., music. and youtube-nocookie.com too), with
 * where it starts as t= or start= -- 90, 90s, 1m30s or 1h2m3s. Written
 * without https://, as an address bar shows it, it is one too.
 */
final class YouTube
{
    /** The block a video is in a note's Tiptap JSON. */
    public const NODE = 'youtube';

    /** An address with no scheme that is YouTube's, as an address bar shows it. */
    private const BARE = '~^((www|m|music)\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)/~i';

    private const HOSTS = ['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'];

    /**
     * The video a link is to, and the second it starts at; null when it is
     * not a link to a YouTube video.
     *
     * @return array{video: string, start: int|null}|null
     */
    public static function parse(string $url): ?array
    {
        $url = trim($url);
        $url = preg_match(self::BARE, $url) ? 'https://'.$url : $url;
        $parts = preg_match('/\s/', $url) ? false : parse_url($url);

        if (! is_array($parts) || ! in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true)) {
            return null;
        }

        $host = preg_replace('/^www\./', '', strtolower($parts['host'] ?? '')) ?? '';
        $path = $parts['path'] ?? '';
        parse_str($parts['query'] ?? '', $query);

        $video = match (true) {
            $host === 'youtu.be' => explode('/', ltrim($path, '/'))[0],
            in_array($host, self::HOSTS, true) && rtrim($path, '/') === '/watch' => is_string($query['v'] ?? null) ? $query['v'] : '',
            in_array($host, self::HOSTS, true) && (bool) preg_match('~^/(?:shorts|embed|live|v)/([^/]+)~', $path, $match) => $match[1],
            default => '',
        };

        if (! preg_match('/^[A-Za-z0-9_-]{11}$/', $video)) {
            return null;
        }

        // ?t=, ?start=, or #t= as older links have it
        parse_str($parts['fragment'] ?? '', $fragment);
        $at = $query['t'] ?? $query['start'] ?? $fragment['t'] ?? null;

        return ['video' => $video, 'start' => is_string($at) ? self::seconds($at) : null];
    }

    /** "90", "90s", "1m30s", "1h2m3s" as seconds; null when it is none of them, or 0. */
    public static function seconds(string $at): ?int
    {
        if (preg_match('/^\d+s?$/', $at)) {
            $seconds = (int) $at;
        } elseif (preg_match('/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/', $at, $part) && $at !== '') {
            $seconds = (int) ($part[1] ?? 0) * 3600 + (int) ($part[2] ?? 0) * 60 + (int) ($part[3] ?? 0);
        } else {
            return null;
        }

        return $seconds > 0 ? $seconds : null;
    }

    /** The link a video is written as, in Markdown and wherever it is opened. */
    public static function url(string $video, ?int $start = null): string
    {
        return 'https://www.youtube.com/watch?v='.$video.($start ? '&t='.$start.'s' : '');
    }

    /** Its picture, as YouTube keeps it for every video. */
    public static function thumbnail(string $video): string
    {
        return 'https://i.ytimg.com/vi/'.$video.'/hqdefault.jpg';
    }

    /**
     * The block for a link, with its caption; null when the link is not to
     * a YouTube video.
     *
     * @return array{type: string, attrs: array{video: string, start: int|null, caption: string|null}}|null
     */
    public static function block(string $url, ?string $caption = null): ?array
    {
        $found = self::parse($url);
        $caption = $caption !== null ? trim($caption) : '';

        return $found ? ['type' => self::NODE, 'attrs' => [...$found, 'caption' => $caption !== '' ? $caption : null]] : null;
    }
}
