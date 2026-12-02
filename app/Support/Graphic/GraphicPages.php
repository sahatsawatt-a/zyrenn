<?php

namespace App\Support\Graphic;

use App\Support\Drive\PhotoLayers;
use Illuminate\Support\Str;

/**
 * What a graphic's pages are, as the design editor sends them
 * (lib/graphic/designs.ts): each a background -- a colour, a second colour
 * it fades to, a Drive picture over it -- and the same layers the photo
 * editor lays over a photo (PhotoLayers), placed in the graphic's pixels.
 */
final class GraphicPages
{
    public const MOST = 30;

    /** The smallest and largest a side may be. */
    public const SIDES = [16, 8000];

    /**
     * One white page, nothing on it.
     *
     * @return list<array<string, mixed>>
     */
    public static function starter(int $width, int $height): array
    {
        return [[
            'id' => Str::lower(Str::random(8)),
            'background' => ['colour' => '#ffffff'],
            'layers' => ['size' => ['width' => $width, 'height' => $height], 'items' => []],
        ]];
    }

    /**
     * @return array<string, mixed>
     */
    public static function rules(): array
    {
        $colour = ['nullable', 'string', 'regex:'.PhotoLayers::COLOUR];

        return [
            'pages' => ['array', 'min:1', 'max:'.self::MOST],
            'pages.*.id' => ['required', 'string', 'max:40'],
            'pages.*.background' => ['nullable', 'array'],
            'pages.*.background.colour' => $colour,
            // Faded to from the colour, top to bottom
            'pages.*.background.fade' => $colour,
            // A Drive picture over all of it
            'pages.*.background.photo' => ['nullable', 'string', 'max:64', 'regex:'.PhotoLayers::PICTURE],
            ...PhotoLayers::rules('pages.*.layers'),
        ];
    }

    /**
     * As kept: each page's background and layers made plain, its layers in
     * the graphic's size.
     *
     * @param  list<array<string, mixed>>  $pages
     * @return list<array<string, mixed>>
     */
    public static function clean(array $pages, int $width, int $height): array
    {
        return array_map(function (array $page) use ($width, $height) {
            $background = is_array($page['background'] ?? null) ? $page['background'] : [];
            $layers = PhotoLayers::clean(is_array($page['layers'] ?? null) ? $page['layers'] : null)
                ?? ['size' => ['width' => $width, 'height' => $height], 'items' => []];

            return [
                'id' => (string) $page['id'],
                'background' => [
                    'colour' => PhotoLayers::colour($background['colour'] ?? null) ?? '#ffffff',
                    ...(($fade = PhotoLayers::colour($background['fade'] ?? null)) ? ['fade' => $fade] : []),
                    ...(($photo = PhotoLayers::picture($background['photo'] ?? null)) ? ['photo' => $photo] : []),
                ],
                'layers' => $layers,
            ];
        }, $pages);
    }
}
