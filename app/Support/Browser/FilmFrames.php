<?php

namespace App\Support\Browser;

use App\Models\Browser\BrowserRun;
use App\Models\Browser\BrowserSuiteVersion;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Support\Media\Media;
use RuntimeException;
use Throwable;

/**
 * A run's films read at a glance: a picture of each film every few seconds,
 * side by side in one strip kept beside the film in the run's Drive folder,
 * and for each the caption that was up then -- so whether the captions match
 * the screen is seen without playing it through. Made once the run has ended
 * (MakeFilmFrames), never in a page's request: the media service reads the
 * film back through the app.
 */
final class FilmFrames
{
    /** At most this many pictures a film. */
    public const MOST = 24;

    /** And at least this many seconds apart. */
    public const EVERY = 3;

    /** Each picture's width, in pixels. */
    public const WIDTH = 240;

    /**
     * Each of the run's films given its strip, the checks it holds told where
     * it is. Films that have one are left as they are.
     */
    public static function make(BrowserRun $run): void
    {
        $results = $run->results ?? [];
        $checks = self::checksOf($run);
        $made = [];

        foreach ($results as $at => $result) {
            $url = $result['video']['url'] ?? null;

            if (! is_string($url) || isset($result['frames'])) {
                continue;
            }

            // A film of several checks (one_film) has one strip for them all
            $made[$url] ??= self::strip($run, $url, array_values(array_filter(
                $results,
                fn (array $one) => ($one['video']['url'] ?? null) === $url,
            )), $checks);

            if ($made[$url] !== null) {
                $results[$at]['frames'] = $made[$url];
            }
        }

        if ($made !== []) {
            $run->forceFill(['results' => $results])->save();
        }
    }

    /** Whether `$run` has ended with a film that has no strip yet. */
    public static function wanted(BrowserRun $run): bool
    {
        return $run->ended() && collect($run->results ?? [])->contains(
            fn (array $check) => isset($check['video']['url']) && ! isset($check['frames']),
        );
    }

    /**
     * What caption was up at each moment of a film: each captioned step's
     * note, from when the step started until the next began -- each step
     * puts up its own or takes the last away. A check's last step's, for as
     * long as the step took (its hold within it).
     *
     * @param  list<array<string, mixed>>  $results  the checks in the film
     * @param  array<string, array<string, mixed>>  $checks  by id, as run
     * @return list<array{from: int, to: int, caption: string}>
     */
    public static function captions(array $results, array $checks): array
    {
        $shown = [];

        foreach ($results as $result) {
            $steps = $checks[$result['id'] ?? '']['steps'] ?? [];

            $done = array_values($result['steps'] ?? []);

            foreach ($done as $at => $step) {
                $note = trim((string) ($steps[$at]['note'] ?? ''));

                if ($note === '' || ! is_numeric($step['at'] ?? null)) {
                    continue;
                }

                $from = (int) $step['at'];
                $next = $done[$at + 1]['at'] ?? null;
                $shown[] = [
                    'from' => $from,
                    'to' => is_numeric($next) ? (int) $next : $from + (int) ($step['took'] ?? 0),
                    'caption' => $note,
                ];
            }
        }

        usort($shown, fn (array $a, array $b) => $a['from'] <=> $b['from']);

        return $shown;
    }

    /**
     * The caption up at `$ms`: the latest to start by then, while it lasts.
     *
     * @param  list<array{from: int, to: int, caption: string}>  $captions
     */
    public static function captionAt(array $captions, int $ms): ?string
    {
        $up = null;

        foreach ($captions as $one) {
            if ($one['from'] <= $ms && $ms < $one['to']) {
                $up = $one['caption'];
            }
        }

        return $up;
    }

    /**
     * When the pictures are taken, in seconds: every so often from just in,
     * at most MOST of them.
     *
     * @return list<float>
     */
    public static function times(float $duration): array
    {
        if ($duration <= 0) {
            return [];
        }

        $every = max(self::EVERY, (int) ceil($duration / self::MOST));
        $times = [];

        for ($at = 0.5; $at < $duration && count($times) < self::MOST; $at += $every) {
            $times[] = round($at, 2);
        }

        return $times;
    }

    /**
     * Pictures side by side, as one JPEG data URL, and the height they share:
     * one that could not be drawn left grey.
     *
     * @param  list<string|null>  $pictures  JPEG data URLs
     * @return array{data: string, height: int}
     */
    public static function joined(array $pictures): array
    {
        $images = array_map(function (?string $picture) {
            $bytes = $picture === null ? false : base64_decode((string) preg_replace('#^data:[^,]*,#', '', $picture), true);

            return $bytes === false ? null : (@imagecreatefromstring($bytes) ?: null);
        }, $pictures);
        $first = collect($images)->first(fn ($image) => $image !== null);

        // None given, or none of them drawn
        if ($images === [] || $first === null) {
            throw new RuntimeException('None of the film could be drawn.');
        }

        // A picture far wider than it is tall is still a pixel high
        $height = max(1, (int) round(imagesy($first) * self::WIDTH / imagesx($first)));
        $strip = imagecreatetruecolor(self::WIDTH * count($images), $height);
        imagefill($strip, 0, 0, (int) imagecolorallocate($strip, 200, 200, 200));

        foreach ($images as $at => $image) {
            if ($image !== null) {
                imagecopyresampled($strip, $image, $at * self::WIDTH, 0, 0, 0, self::WIDTH, $height, imagesx($image), imagesy($image));
            }
        }

        ob_start();
        imagejpeg($strip, null, 80);

        return ['data' => 'data:image/jpeg;base64,'.base64_encode((string) ob_get_clean()), 'height' => $height];
    }

    /**
     * One film's strip, kept beside it, and what it shows; null when the
     * film is gone or none of it could be drawn.
     *
     * @param  list<array<string, mixed>>  $results
     * @param  array<string, array<string, mixed>>  $checks
     * @return array{url: string, ref_id: string, width: int, height: int, shots: list<array{at: float, caption: string|null}>}|null
     */
    private static function strip(BrowserRun $run, string $url, array $results, array $checks): ?array
    {
        $film = DriveFile::query()->where('ref_id', basename($url))->first();

        if ($film === null) {
            return null;
        }

        // The media service away, or the film unreadable: none, the run as it was
        try {
            $times = self::times((float) Media::probe($film)['duration']);
            $strip = $times === [] ? null : self::joined(Media::frames($film, $times, self::WIDTH));
        } catch (Throwable $problem) {
            report($problem);

            return null;
        }

        if ($strip === null) {
            return null;
        }

        $kept = BrowserCheck::keep(
            $strip['data'],
            preg_replace('/\.(mp4|webm)$/i', '', $film->name).' - frames.jpg',
            $run->suite->owner(),
            $run->drive_folder_id !== null ? DriveFolder::find($run->drive_folder_id) : $film->folder,
            $run->creator,
        );
        $captions = self::captions($results, $checks);

        return [
            'url' => $kept['url'],
            'ref_id' => $kept['ref_id'],
            'width' => self::WIDTH,
            'height' => $strip['height'],
            'shots' => array_map(fn (float $at) => [
                'at' => $at,
                'caption' => self::captionAt($captions, (int) round($at * 1000)),
            ], $times),
        ];
    }

    /**
     * The checks as the run did them -- its version of the suite's -- by id.
     *
     * @return array<string, array<string, mixed>>
     */
    private static function checksOf(BrowserRun $run): array
    {
        $checks = $run->suite_version !== null
            ? BrowserSuiteVersion::query()->where('browser_suite_id', $run->suite_id)->where('version', $run->suite_version)->first()?->checks
            : null;

        return collect(is_array($checks) ? $checks : ($run->suite->checks ?? []))->keyBy('id')->all();
    }
}
