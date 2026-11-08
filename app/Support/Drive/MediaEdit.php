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
 *           piece in a video shows black. A piece may instead be a title card
 *           (`card`: its words, shown for to - from seconds on the frame's
 *           background), with no file of its own
 *   frame   (a video) the aspect it is cut to, where the cut centres, the size it is made at;
 *           optionally `fit`: "contain" fits each film whole on the `background`
 *           (#rrggbb) instead of cutting it to fill, for films of other shapes
 *   texts   (a video) words on it between two times of the edit, at the top, middle or bottom
 *   sound   how loud its own sound is; music from a Drive audio file, how loud
 *   fade    from black at the start, to black at the end (s)
 *   piece's grade  (optional) its colour: exposure, contrast, saturation,
 *           temperature, tint, and lift, gamma and gain each as [r, g, b]; what
 *           they do is docker/media/grade.mjs
 *   piece's gain  (optional) dB on its own sound
 *   piece's transition  (optional) into the next piece: {kind, duration}; the
 *           two overlap, so the edit is that much shorter
 *   sound's loudness, duck, low_cut, noise  (optional) a loudness target in LUFS,
 *           how far music drops under its own sound (dB), its own sound's
 *           low-cut (Hz) and noise reduction (dB)
 *   export  (optional, for those who know) how it is encoded: codec, CRF or
 *           bitrate, preset, frame rate, sound bitrate, tagged BT.709. Left out
 *           of what is kept when not set, so an edit without any of it is made
 *           by exactly the same ffmpeg arguments as one from before these were
 *
 * With any video in it, it is made an MP4; of sounds alone, an M4A.
 * docker/media/render.mjs makes it.
 *
 * @phpstan-type Piece array{source?: string, card?: array{text: string}, from: float, to: float, speed: float, mute: bool, gain?: float, grade?: array<string, float|list<float>>, transition?: array{kind: string, duration: float}}
 * @phpstan-type Edit array{pieces: list<Piece>, frame: array{aspect: string, x: float, y: float, size: int, fit?: string, background?: string}, texts: list<array{text: string, from: float, to: float, place: string, style: string}>, sound: array{own: float, music: string|null, music_volume: float, loudness?: int, duck?: float, low_cut?: int, noise?: float}, fade: array{in: float, out: float}, export?: array<string, mixed>}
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

    public const CODECS = ['h264', 'hevc'];

    /** The CRF each codec may be given: x265's scale runs about four higher than x264's. */
    public const CRF = ['h264' => [10, 40], 'hevc' => [12, 44]];

    public const PRESETS = ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'];

    /** The frame rates it may be made at; none is as the first video is. */
    public const FRAME_RATES = [24, 25, 30, 50, 60];

    /** A loudness target, LUFS: for streaming, for a podcast, for broadcast. */
    public const LOUDNESS = [-14, -16, -23];

    /** How one piece goes into the next. */
    public const TRANSITIONS = ['fade', 'fadeblack', 'wipeleft', 'wiperight', 'slideleft', 'slideright', 'dissolve'];

    /** The longest transition, in seconds, and the shortest. */
    public const LONGEST_TRANSITION = 10;

    private const SHORTEST_TRANSITION = 0.04;

    /** A grade's plain numbers: what changes nothing, the least and the most. */
    public const GRADE = [
        'exposure' => [0, -4, 4],
        'contrast' => [1, 0.25, 3],
        'saturation' => [1, 0, 3],
        'temperature' => [0, -1, 1],
        'tint' => [0, -1, 1],
    ];

    /** A grade's numbers for each of red, green and blue. */
    public const GRADE_RGB = [
        'lift' => [0, -0.5, 0.5],
        'gamma' => [1, 0.2, 5],
        'gain' => [1, 0, 4],
    ];

    /** The shortest piece, in seconds. */
    private const SHORTEST = 0.1;

    /** How a film of another shape is set in the frame: cut to fill it, or fitted whole. */
    public const FITS = ['cover', 'contain'];

    /** The longest a title card is shown, in seconds, and the most words on one. */
    public const LONGEST_CARD = 10;

    public const CARD_WORDS = 120;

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
            // A Drive file, or a title card with words of its own
            "{$prefix}.pieces.*.source" => ['required_without:'."{$prefix}.pieces.*.card", 'nullable', 'string', 'max:16'],
            "{$prefix}.pieces.*.card" => ['nullable', 'array'],
            "{$prefix}.pieces.*.card.text" => ['required_with:'."{$prefix}.pieces.*.card", 'string', 'max:'.self::CARD_WORDS],
            "{$prefix}.pieces.*.from" => ['required', 'numeric', 'min:0'],
            "{$prefix}.pieces.*.to" => ['required', 'numeric', 'gt:'."{$prefix}.pieces.*.from"],
            "{$prefix}.pieces.*.speed" => ['nullable', 'numeric', 'between:0.25,4'],
            "{$prefix}.pieces.*.mute" => ['nullable', 'boolean'],
            "{$prefix}.pieces.*.gain" => ['nullable', 'numeric', 'between:-30,12'],
            "{$prefix}.pieces.*.transition" => ['nullable', 'array'],
            "{$prefix}.pieces.*.transition.kind" => ['nullable', Rule::in(self::TRANSITIONS)],
            "{$prefix}.pieces.*.transition.duration" => ['nullable', 'numeric', 'between:'.self::SHORTEST_TRANSITION.','.self::LONGEST_TRANSITION],
            "{$prefix}.pieces.*.grade" => ['nullable', 'array'],
            ...collect(self::GRADE)->mapWithKeys(fn (array $range, string $key) => ["{$prefix}.pieces.*.grade.{$key}" => ['nullable', 'numeric', "between:{$range[1]},{$range[2]}"]])->all(),
            ...collect(self::GRADE_RGB)->flatMap(fn (array $range, string $key) => [
                "{$prefix}.pieces.*.grade.{$key}" => ['nullable', 'array', 'size:3'],
                "{$prefix}.pieces.*.grade.{$key}.*" => ['required', 'numeric', "between:{$range[1]},{$range[2]}"],
            ])->all(),
            "{$prefix}.frame" => ['nullable', 'array'],
            "{$prefix}.frame.aspect" => ['nullable', Rule::in(self::ASPECTS)],
            "{$prefix}.frame.x" => ['nullable', 'numeric', 'between:0,1'],
            "{$prefix}.frame.y" => ['nullable', 'numeric', 'between:0,1'],
            "{$prefix}.frame.size" => ['nullable', 'integer', Rule::in(self::SIZES)],
            "{$prefix}.frame.fit" => ['nullable', Rule::in(self::FITS)],
            "{$prefix}.frame.background" => ['nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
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
            "{$prefix}.sound.loudness" => ['nullable', 'integer', Rule::in(self::LOUDNESS)],
            "{$prefix}.sound.duck" => ['nullable', 'numeric', 'between:0,18'],
            "{$prefix}.sound.low_cut" => ['nullable', 'integer', 'between:0,400'],
            "{$prefix}.sound.noise" => ['nullable', 'numeric', 'between:0,40'],
            "{$prefix}.fade" => ['nullable', 'array'],
            "{$prefix}.fade.in" => ['nullable', 'numeric', 'between:0,5'],
            "{$prefix}.fade.out" => ['nullable', 'numeric', 'between:0,5'],
            "{$prefix}.export" => ['nullable', 'array'],
            "{$prefix}.export.codec" => ['nullable', Rule::in(self::CODECS)],
            "{$prefix}.export.crf" => ['nullable', 'integer', 'between:0,51'],
            "{$prefix}.export.bitrate" => ['nullable', 'integer', 'between:100,200000'],
            "{$prefix}.export.preset" => ['nullable', Rule::in(self::PRESETS)],
            "{$prefix}.export.fps" => ['nullable', 'integer', Rule::in(self::FRAME_RATES)],
            "{$prefix}.export.audio_bitrate" => ['nullable', 'integer', 'between:96,320'],
            "{$prefix}.export.bt709" => ['nullable', 'boolean'],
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

        // In the order given: validated data is built rule by rule, so a card's
        // keys (no "source") can come after a later piece's
        $givenPieces = $given['pieces'];
        ksort($givenPieces);

        foreach (array_values($givenPieces) as $at => $piece) {
            // A title card: its words, for as long as it says, at most LONGEST_CARD
            if (is_array($piece['card'] ?? null)) {
                $text = trim((string) ($piece['card']['text'] ?? ''));

                if ($text === '') {
                    throw ValidationException::withMessages(["{$field}.pieces.{$at}.card.text" => 'Card '.($at + 1).' has no words.']);
                }

                $pieces[] = [
                    'card' => ['text' => $text],
                    'from' => 0.0,
                    'to' => round(max(self::SHORTEST, min((float) $piece['to'] - (float) $piece['from'], self::LONGEST_CARD)), 3),
                    'speed' => 1.0,
                    'mute' => true,
                    ...self::transition($piece['transition'] ?? null),
                ];

                continue;
            }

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
                ...(isset($piece['gain']) && (float) $piece['gain'] != 0 ? ['gain' => round((float) $piece['gain'], 2)] : []),
                ...self::graded($piece['grade'] ?? null),
                ...self::transition($piece['transition'] ?? null),
            ];
        }

        $pieces = self::joined($pieces, $field);
        $duration = self::duration($pieces);

        if ($duration > self::LONGEST) {
            throw ValidationException::withMessages(["{$field}.pieces" => 'An edit can be at most '.(self::LONGEST / 60).' minutes long; this one is '.self::clock($duration).'.']);
        }

        // A video when any piece shows one -- a card is a picture; sounds alone make a sound
        $kind = collect($pieces)->contains(fn (array $piece) => isset($piece['card']))
            || collect($videos)->contains(fn (DriveFile $file) => $file->kind === 'video' && Media::probe($file)['video']) ? 'video' : 'audio';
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
                    // Kept only when set, so an edit without them is kept as before
                    ...(($given['frame']['fit'] ?? 'cover') === 'contain' ? ['fit' => 'contain'] : []),
                    ...(isset($given['frame']['background']) ? ['background' => strtolower((string) $given['frame']['background'])] : []),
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
                    ...self::heard($given['sound'] ?? [], $music !== null),
                ],
                'fade' => [
                    'in' => round((float) ($given['fade']['in'] ?? 0), 2),
                    'out' => round((float) ($given['fade']['out'] ?? 0), 2),
                ],
                ...self::exported($given['export'] ?? null, $field),
            ],
            'videos' => $videos,
            'music' => $music,
            'duration' => $duration,
            'kind' => $kind,
        ];
    }

    /**
     * How long the edit is, in seconds: each piece at its speed, less what
     * each transition overlaps. The last piece has nothing to go into.
     *
     * @param  list<array{from: float, to: float, speed?: float, transition?: array{duration: float}}>  $pieces
     */
    public static function duration(array $pieces): float
    {
        $last = array_key_last($pieces);
        $seconds = 0.0;

        foreach ($pieces as $at => $piece) {
            $seconds += self::lasts($piece) - ($at === $last ? 0 : ($piece['transition']['duration'] ?? 0));
        }

        return round($seconds, 3);
    }

    /** @param  array{from: float, to: float, speed?: float}  $piece */
    private static function lasts(array $piece): float
    {
        return ($piece['to'] - $piece['from']) / ($piece['speed'] ?? 1 ?: 1);
    }

    /**
     * The pieces with their transitions as they can be: none on the last,
     * which has nothing to go into, and each no longer than either piece it
     * joins, nor overlapping another in the same piece.
     *
     * @param  list<Piece>  $pieces
     * @return list<Piece>
     *
     * @throws ValidationException naming the piece
     */
    private static function joined(array $pieces, string $field): array
    {
        $last = array_key_last($pieces);
        unset($pieces[$last]['transition']);
        $before = 0.0;

        foreach ($pieces as $at => $piece) {
            $into = $piece['transition']['duration'] ?? 0.0;

            if ($into > 0) {
                $here = self::lasts($piece);
                $next = self::lasts($pieces[$at + 1]);

                if ($into > $here || $into > $next) {
                    throw ValidationException::withMessages(["{$field}.pieces.{$at}.transition" => 'The transition after piece '.($at + 1)." is {$into} s, longer than the piece it joins: piece ".($into > $here ? $at + 1 : $at + 2).' is only '.round(min($here, $next), 2).' s long.']);
                }

                if ($before + $into > $here) {
                    throw ValidationException::withMessages(["{$field}.pieces.{$at}.transition" => 'The transitions into and out of piece '.($at + 1).' take '.round($before + $into, 2).' s together, and it is only '.round($here, 2).' s long.']);
                }
            }

            $before = $into;
        }

        return $pieces;
    }

    /**
     * A piece's transition, if it has one.
     *
     * @param  array<string, mixed>|null  $given
     * @return array{transition?: array{kind: string, duration: float}}
     */
    private static function transition(?array $given): array
    {
        return empty($given) ? [] : ['transition' => [
            'kind' => (string) ($given['kind'] ?? 'fade'),
            'duration' => round((float) ($given['duration'] ?? 1), 3),
        ]];
    }

    /**
     * The sound's expert settings, only those that do something: ducking is
     * of music, so without it there is none.
     *
     * @param  array<string, mixed>  $given
     * @return array{loudness?: int, duck?: float, low_cut?: int, noise?: float}
     */
    private static function heard(array $given, bool $withMusic): array
    {
        return array_filter([
            'loudness' => isset($given['loudness']) ? (int) $given['loudness'] : null,
            'duck' => $withMusic && (float) ($given['duck'] ?? 0) > 0 ? round((float) $given['duck'], 1) : null,
            'low_cut' => (int) ($given['low_cut'] ?? 0) > 0 ? (int) $given['low_cut'] : null,
            'noise' => (float) ($given['noise'] ?? 0) > 0 ? round((float) $given['noise'], 1) : null,
        ], fn ($one) => $one !== null);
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
            ($cards = count(array_column($edit['pieces'], 'card'))) > 0 ? ($cards === 1 ? '1 card' : "{$cards} cards") : null,
            ($edit['frame']['fit'] ?? null) === 'contain' ? 'fitted whole' : null,
            $edit['texts'] !== [] ? count($edit['texts']).' '.(count($edit['texts']) === 1 ? 'caption' : 'captions') : null,
            $edit['sound']['music'] !== null ? 'music' : null,
            $edit['sound']['own'] == 0 ? 'its sound off' : null,
            array_filter(array_column($edit['pieces'], 'grade')) !== [] ? 'colour' : null,
            ($transitions = count(array_column($edit['pieces'], 'transition'))) > 0 ? ($transitions === 1 ? '1 transition' : "{$transitions} transitions") : null,
            isset($edit['sound']['loudness']) ? "{$edit['sound']['loudness']} LUFS" : null,
            ($edit['export']['codec'] ?? null) === 'hevc' ? 'H.265' : null,
        ]));
    }

    /**
     * A piece's colour, only what differs from no change: nothing kept for a
     * grade that changes nothing, so the piece gets no filter for it.
     *
     * @param  array<string, mixed>|null  $given
     * @return array{grade?: array<string, float|list<float>>}
     */
    private static function graded(?array $given): array
    {
        $kept = [];

        foreach (self::GRADE as $key => [$neutral]) {
            if (isset($given[$key]) && abs((float) $given[$key] - $neutral) > 0.0001) {
                $kept[$key] = round((float) $given[$key], 4);
            }
        }

        foreach (self::GRADE_RGB as $key => [$neutral]) {
            $three = array_map(fn ($one) => round((float) $one, 4), array_values($given[$key] ?? []));

            if (array_filter($three, fn (float $one) => abs($one - $neutral) > 0.0001) !== []) {
                $kept[$key] = $three;
            }
        }

        return $kept === [] ? [] : ['grade' => $kept];
    }

    /**
     * How it is encoded, only what was set: nothing kept for none of it, so
     * the edit stays as it would have been without.
     *
     * @param  array<string, mixed>|null  $given
     * @return array{export?: array<string, mixed>}
     *
     * @throws ValidationException for a CRF out of the codec's range, or a CRF and a bitrate at once
     */
    private static function exported(?array $given, string $field): array
    {
        $given ??= [];
        $codec = (string) ($given['codec'] ?? 'h264');
        $crf = isset($given['crf']) ? (int) $given['crf'] : null;
        $bitrate = isset($given['bitrate']) ? (int) $given['bitrate'] : null;

        if ($crf !== null && $bitrate !== null) {
            throw ValidationException::withMessages(["{$field}.export.crf" => 'Give a CRF or a bitrate, not both.']);
        }

        if ($crf !== null && ($crf < self::CRF[$codec][0] || $crf > self::CRF[$codec][1])) {
            throw ValidationException::withMessages(["{$field}.export.crf" => strtoupper($codec).' takes a CRF from '.self::CRF[$codec][0].' to '.self::CRF[$codec][1].'.']);
        }

        $kept = array_filter([
            'codec' => $codec === 'h264' ? null : $codec,
            'crf' => $crf,
            'bitrate' => $bitrate,
            'preset' => $given['preset'] ?? null,
            'fps' => isset($given['fps']) ? (int) $given['fps'] : null,
            'audio_bitrate' => isset($given['audio_bitrate']) ? (int) $given['audio_bitrate'] : null,
            'bt709' => filter_var($given['bt709'] ?? false, FILTER_VALIDATE_BOOLEAN) ?: null,
        ], fn ($one) => $one !== null);

        return $kept === [] ? [] : ['export' => $kept];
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
