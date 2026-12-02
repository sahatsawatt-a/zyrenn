<?php

namespace App\Support\Planner;

/**
 * The platforms a planned post goes to, and what each takes: how many
 * letters, and whether it needs a picture. Kept in
 * resources/js/features/planner/platforms.json, which the Planner page reads
 * too, so a post the page lets through is one the server takes.
 */
final class Platforms
{
    /** @var array<string, array{label: string, most: int, picture: bool, pictures: int}>|null */
    private static ?array $rules = null;

    /** @return array<string, array{label: string, most: int, picture: bool, pictures: int}> */
    public static function rules(): array
    {
        /** @var array<string, array{label: string, most: int, picture: bool, pictures: int}> $read */
        $read = json_decode((string) file_get_contents(resource_path('js/features/planner/platforms.json')), true);

        return self::$rules ??= $read;
    }

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::rules());
    }

    /**
     * Each platform's version, cleaned: every platform there, on or off, with
     * its own words (empty: the post's).
     *
     * @param  array<string, mixed>|null  $versions
     * @return array<string, array{on: bool, text: string}>
     */
    public static function versions(?array $versions): array
    {
        $clean = [];

        foreach (self::keys() as $platform) {
            $one = is_array($versions[$platform] ?? null) ? $versions[$platform] : [];
            $clean[$platform] = [
                'on' => (bool) ($one['on'] ?? false),
                'text' => is_string($one['text'] ?? null) ? $one['text'] : '',
            ];
        }

        return $clean;
    }

    /**
     * What goes to a platform: its own words, else the post's.
     *
     * @param  array{on: bool, text: string}  $version
     */
    public static function words(string $text, array $version): string
    {
        return $version['text'] !== '' ? $version['text'] : $text;
    }

    /**
     * What stands in the way of a post going to each platform it is on, said
     * as the page says it (features/planner/planner.ts problemsOf).
     *
     * @param  array<string, array{on: bool, text: string}>  $versions
     * @param  list<mixed>  $pictures
     * @return array<string, list<string>>
     */
    public static function problems(string $text, array $pictures, array $versions): array
    {
        $problems = [];

        foreach (self::rules() as $platform => $rules) {
            $version = $versions[$platform] ?? ['on' => false, 'text' => ''];

            if (! $version['on']) {
                continue;
            }

            $words = self::words($text, $version);
            $length = mb_strlen($words);
            $said = [];

            if ($length > $rules['most']) {
                $said[] = ($length - $rules['most']).' letters too long: '.$rules['label'].' takes '.number_format($rules['most']).'.';
            }

            // Several go together as one post -- a carousel -- up to the platform's most
            if (count($pictures) > $rules['pictures']) {
                $said[] = $rules['label'].' takes up to '.$rules['pictures'].' pictures in one post, and this has '.count($pictures).'.';
            }

            if ($rules['picture'] && $pictures === []) {
                $said[] = $rules['label'].' needs a picture or a video.';
            }

            if (trim($words) === '' && $pictures === []) {
                $said[] = 'Nothing to post yet.';
            }

            if ($said !== []) {
                $problems[$platform] = $said;
            }
        }

        return $problems;
    }
}
