<?php

namespace App\Support\Drive;

use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Media\Media;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * What the media editor makes of videos and sounds in the Drive, as a
 * description kept on the result (`drive_files.edit`) so it can be changed
 * again from the whole originals -- the same for the page and for MCP:
 *
 *   pieces  stretches of Drive videos or sounds one after another, each
 *           from..to (s) at its own speed, muted or not: trimming, cutting out,
 *           splitting, putting in order and joining are all pieces; a sound's
 *           piece in a video shows black
 *   frame   (a video) the aspect it is cut to, where the cut centres, the size it is made at
 *   texts   (a video) words on it between two times of the edit, at the top, middle or bottom
 *   sound   how loud its own sound is; music from a Drive audio file, how loud
 *   fade    from black at the start, to black at the end (s)
 *
 * With any video in it, it is made an MP4; of sounds alone, an M4A.
 * docker/media/render.mjs makes it.
 *
 * @phpstan-type Piece array{source: string, from: float, to: float, speed: float, mute: bool}
 * @phpstan-type Edit array{pieces: list<Piece>, frame: array{aspect: string, x: float, y: float, size: int}, texts: list<array{text: string, from: float, to: float, place: string, style: string}>, sound: array{own: float, music: string|null, music_volume: float}, fade: array{in: float, out: float}}
 */
final class MediaEdit
{
    public const ASPECTS = ['original', '16:9', '9:16', '1:1', '4:5'];

    /** The shorter side it is made at, in pixels; 0 is as the first video is. */
    public const SIZES = [0, 1080, 720, 480];

    public const PLACES = ['top', 'middle', 'bottom'];

    public const STYLES = ['caption', 'title'];

    /** The most pieces and words one edit has. */
    public const MOST_PIECES = 50;

    public const MOST_TEXTS = 30;

    /** The longest an edit may be, in seconds. */
    public const LONGEST = 30 * 60;

    /** The shortest piece, in seconds. */
    private const SHORTEST = 0.1;

    /**
     * What an edit may be, under `$prefix`.
     *
     * @return array<string, mixed>
     */
    public static function rules(string $prefix = 'edit'): array
    {
        return [
            $prefix => ['required', 'array'],
            "{$prefix}.pieces" => ['required', 'array', 'min:1', 'max:'.self::MOST_PIECES],
            "{$prefix}.pieces.*.source" => ['required', 'string', 'max:16'],
            "{$prefix}.pieces.*.from" => ['required', 'numeric', 'min:0'],
            "{$prefix}.pieces.*.to" => ['required', 'numeric', 'gt:'."{$prefix}.pieces.*.from"],
            "{$prefix}.pieces.*.speed" => ['nullable', 'numeric', 'between:0.25,4'],
            "{$prefix}.pieces.*.mute" => ['nullable', 'boolean'],
            "{$prefix}.frame" => ['nullable', 'array'],
            "{$prefix}.frame.aspect" => ['nullable', Rule::in(self::ASPECTS)],
            "{$prefix}.frame.x" => ['nullable', 'numeric', 'between:0,1'],
            "{$prefix}.frame.y" => ['nullable', 'numeric', 'between:0,1'],
            "{$prefix}.frame.size" => ['nullable', 'integer', Rule::in(self::SIZES)],
            "{$prefix}.texts" => ['nullable', 'array', 'max:'.self::MOST_TEXTS],
            // Words left empty are dropped, not refused
            "{$prefix}.texts.*.text" => ['present', 'nullable', 'string', 'max:300'],
            "{$prefix}.texts.*.from" => ['required', 'numeric', 'min:0'],
            "{$prefix}.texts.*.to" => ['required', 'numeric', 'gt:'."{$prefix}.texts.*.from"],
            "{$prefix}.texts.*.place" => ['nullable', Rule::in(self::PLACES)],
            "{$prefix}.texts.*.style" => ['nullable', Rule::in(self::STYLES)],
            "{$prefix}.sound" => ['nullable', 'array'],
            "{$prefix}.sound.own" => ['nullable', 'numeric', 'between:0,2'],
            "{$prefix}.sound.music" => ['nullable', 'string', 'max:16'],
            "{$prefix}.sound.music_volume" => ['nullable', 'numeric', 'between:0,2'],
            "{$prefix}.fade" => ['nullable', 'array'],
            "{$prefix}.fade.in" => ['nullable', 'numeric', 'between:0,5'],
            "{$prefix}.fade.out" => ['nullable', 'numeric', 'between:0,5'],
        ];
    }

    /**
     * The edit as it is made and kept, checked against the videos it is made
     * of: each a Drive video `$by` may see, each piece within its video, the
     * words within the edit, the music a sound `$by` may hear.
     *
     * @param  array<string, mixed>  $given  what passed rules()
     * @return array{edit: Edit, videos: array<string, DriveFile>, music: DriveFile|null, duration: float, kind: 'video'|'audio'}
     *
     * @throws ValidationException naming what cannot be
     */
    public static function checked(array $given, User $by, string $field = 'edit'): array
    {
        $videos = [];
        $pieces = [];

        foreach (array_values($given['pieces']) as $at => $piece) {
            $ref = (string) $piece['source'];
            $videos[$ref] ??= self::file($ref, $by, ['video', 'audio'], "{$field}.pieces.{$at}.source");
            $long = (float) Media::probe($videos[$ref])['duration'];
            $from = round(min((float) $piece['from'], $long), 3);
            $to = round(min((float) $piece['to'], $long), 3);

            if ($to - $from < self::SHORTEST) {
                throw ValidationException::withMessages(["{$field}.pieces.{$at}" => 'Piece '.($at + 1).' is not there: "'.$videos[$ref]->name.'" is only '.self::clock($long).' long.']);
            }

            $pieces[] = [
                'source' => $ref,
                'from' => $from,
                'to' => $to,
                'speed' => round((float) ($piece['speed'] ?? 1), 3),
                'mute' => filter_var($piece['mute'] ?? false, FILTER_VALIDATE_BOOLEAN),
            ];
        }

        $duration = self::duration($pieces);

        if ($duration > self::LONGEST) {
            throw ValidationException::withMessages(["{$field}.pieces" => 'An edit can be at most '.(self::LONGEST / 60).' minutes long; this one is '.self::clock($duration).'.']);
        }

        // A video when any piece shows one; sounds alone make a sound
        $kind = collect($videos)->contains(fn (DriveFile $file) => $file->kind === 'video' && Media::probe($file)['video']) ? 'video' : 'audio';
        $musicRef = $given['sound']['music'] ?? null;
        $music = is_string($musicRef) && $musicRef !== '' ? self::file($musicRef, $by, ['audio', 'video'], "{$field}.sound.music") : null;

        return [
            'edit' => [
                'pieces' => $pieces,
                'frame' => [
                    'aspect' => (string) ($given['frame']['aspect'] ?? 'original'),
                    'x' => round((float) ($given['frame']['x'] ?? 0.5), 4),
                    'y' => round((float) ($given['frame']['y'] ?? 0.5), 4),
                    'size' => (int) ($given['frame']['size'] ?? 0),
                ],
                // Words past the end are cut to it, and those wholly past it
                // dropped; a sound has none
                'texts' => $kind === 'audio' ? [] : array_values(array_filter(array_map(fn (array $words) => [
                    'text' => trim((string) ($words['text'] ?? '')),
                    'from' => round((float) $words['from'], 3),
                    'to' => round(min((float) $words['to'], $duration), 3),
                    'place' => (string) ($words['place'] ?? 'bottom'),
                    'style' => (string) ($words['style'] ?? 'caption'),
                ], $given['texts'] ?? []), fn (array $words) => $words['text'] !== '' && $words['to'] > $words['from'])),
                'sound' => [
                    'own' => round((float) ($given['sound']['own'] ?? 1), 3),
                    'music' => $music?->ref_id,
                    'music_volume' => round((float) ($given['sound']['music_volume'] ?? 0.5), 3),
                ],
                'fade' => [
                    'in' => round((float) ($given['fade']['in'] ?? 0), 2),
                    'out' => round((float) ($given['fade']['out'] ?? 0), 2),
                ],
            ],
            'videos' => $videos,
            'music' => $music,
            'duration' => $duration,
            'kind' => $kind,
        ];
    }

    /**
     * How long the edit is, in seconds: each piece at its speed.
     *
     * @param  list<array{from: float, to: float, speed?: float}>  $pieces
     */
    public static function duration(array $pieces): float
    {
        return round(array_sum(array_map(fn (array $piece) => ($piece['to'] - $piece['from']) / ($piece['speed'] ?? 1 ?: 1), $pieces)), 3);
    }

    /**
     * The edit in a few words: "3 pieces, 0:42 · 9:16 · 2 words · music".
     *
     * @param  Edit  $edit
     */
    public static function say(array $edit): string
    {
        $pieces = count($edit['pieces']);

        return implode(' · ', array_filter([
            ($pieces === 1 ? '1 piece' : "{$pieces} pieces").', '.self::clock(self::duration($edit['pieces'])),
            $edit['frame']['aspect'] !== 'original' ? $edit['frame']['aspect'] : null,
            $edit['frame']['size'] > 0 ? "{$edit['frame']['size']}p" : null,
            $edit['texts'] !== [] ? count($edit['texts']).' '.(count($edit['texts']) === 1 ? 'caption' : 'captions') : null,
            $edit['sound']['music'] !== null ? 'music' : null,
            $edit['sound']['own'] == 0 ? 'its sound off' : null,
        ]));
    }

    /** Seconds as a clock: 0:42, 1:05:09. */
    public static function clock(float $seconds): string
    {
        $whole = (int) round($seconds);

        return $whole >= 3600
            ? sprintf('%d:%02d:%02d', intdiv($whole, 3600), intdiv($whole % 3600, 60), $whole % 60)
            : sprintf('%d:%02d', intdiv($whole, 60), $whole % 60);
    }

    /**
     * A Drive file `$by` may see, of one of `$kinds`.
     *
     * @param  list<string>  $kinds
     */
    private static function file(string $ref, User $by, array $kinds, string $field): DriveFile
    {
        $file = DriveFile::query()->where('ref_id', $ref)->first();

        if (! $file instanceof DriveFile || Gate::forUser($by)->denies('view', $file)) {
            throw ValidationException::withMessages([$field => "There is no Drive file {$ref} you can see."]);
        }

        if (! in_array($file->kind, $kinds, true)) {
            throw ValidationException::withMessages([$field => "\"{$file->name}\" is not a video or a sound."]);
        }

        return $file;
    }
}
