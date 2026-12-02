<?php

namespace App\Support\Drive;

/**
 * The layers a photo edit lays over the photo -- pictures from the Drive,
 * paint brushed on, words and shapes -- as the photo editor sends them (lib/graphic/layers.ts)
 * and as they are kept, in the edit beside its crop and marks: what each may
 * be, and each made plain again from a form's text. Places are in the pixels
 * of the photo as developed, `size`.
 */
final class PhotoLayers
{
    public const MOST = 100;

    public const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn',
        'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];

    public const FONTS = ['sans', 'serif', 'mono', 'round', 'modern', 'display', 'elegant', 'hand', 'marker'];

    /** Filters on the photo and on pictures and paint (lib/graphic/filters.ts). */
    public const FILTERS = ['blur', 'motion', 'sharpen', 'noise', 'pixelate', 'emboss', 'vignette', 'posterize', 'duotone'];

    public const MOST_FILTERS = 10;

    public const SHAPES = ['rect', 'ellipse', 'triangle', 'star', 'line', 'arrow'];

    /** A picture is only ever one of the Drive's, by its address. */
    public const PICTURE = '/^\/drive\/files\/[A-Za-z0-9]+$/';

    public const COLOUR = '/^#[0-9a-fA-F]{6}$/';

    /** The largest a side or a place may be: a canvas's own limit. */
    private const FAR = 32767;

    /**
     * Under `edit.layers`, or wherever layers are kept (`$at`): a design's
     * page, `pages.*.layers`.
     *
     * @return array<string, mixed>
     */
    public static function rules(string $at = 'edit.layers'): array
    {
        $far = 'between:-'.self::FAR.','.self::FAR;
        $layer = "{$at}.items.*";

        return [
            $at => ['nullable', 'array'],
            "{$at}.size.width" => ["required_with:{$at}", 'numeric', 'between:1,'.self::FAR],
            "{$at}.size.height" => ["required_with:{$at}", 'numeric', 'between:1,'.self::FAR],
            "{$at}.items" => ['nullable', 'array', 'max:'.self::MOST],
            // What of the photo itself shows: a picture whose see-through says so
            "{$at}.photoMask" => ['nullable', 'string', 'max:64', 'regex:'.self::PICTURE],
            ...self::filterRules("{$at}.photoFilters"),
            ...self::filterRules("{$layer}.filters"),
            // Its style: a shadow, a glow, an outline
            "{$layer}.style" => ['nullable', 'array'],
            "{$layer}.style.shadow.colour" => ['nullable', 'string', 'regex:'.self::COLOUR],
            "{$layer}.style.shadow.opacity" => ['nullable', 'numeric', 'between:0,1'],
            "{$layer}.style.shadow.blur" => ['nullable', 'numeric', 'between:0,500'],
            "{$layer}.style.shadow.distance" => ['nullable', 'numeric', 'between:0,1000'],
            "{$layer}.style.shadow.angle" => ['nullable', 'numeric', 'between:-360,360'],
            "{$layer}.style.glow.colour" => ['nullable', 'string', 'regex:'.self::COLOUR],
            "{$layer}.style.glow.opacity" => ['nullable', 'numeric', 'between:0,1'],
            "{$layer}.style.glow.size" => ['nullable', 'numeric', 'between:0,500'],
            "{$layer}.style.outline.colour" => ['nullable', 'string', 'regex:'.self::COLOUR],
            "{$layer}.style.outline.width" => ['nullable', 'numeric', 'between:0,200'],
            "{$layer}.id" => ['required', 'string', 'max:40'],
            "{$layer}.name" => ['nullable', 'string', 'max:120'],
            "{$layer}.kind" => ['required', 'string', 'in:picture,paint,text,shape'],
            "{$layer}.x" => ['required', 'numeric', $far],
            "{$layer}.y" => ['required', 'numeric', $far],
            "{$layer}.angle" => ['nullable', 'numeric', 'between:-360,360'],
            "{$layer}.scaleX" => ['nullable', 'numeric', 'between:-1000,1000'],
            "{$layer}.scaleY" => ['nullable', 'numeric', 'between:-1000,1000'],
            "{$layer}.flipX" => ['nullable', 'boolean'],
            "{$layer}.flipY" => ['nullable', 'boolean'],
            "{$layer}.opacity" => ['nullable', 'numeric', 'between:0,1'],
            "{$layer}.blend" => ['nullable', 'string', 'in:'.implode(',', self::BLENDS)],
            "{$layer}.hidden" => ['nullable', 'boolean'],
            "{$layer}.locked" => ['nullable', 'boolean'],
            // What of it shows, where it is on the photo
            "{$layer}.mask" => ['nullable', 'string', 'max:64', 'regex:'.self::PICTURE],
            // A picture, or paint
            "{$layer}.src" => ['required_if:'.$layer.'.kind,picture,paint', 'nullable', 'string', 'max:64', 'regex:'.self::PICTURE],
            // Words
            "{$layer}.text" => ['nullable', 'string', 'max:5000'],
            "{$layer}.font" => ['nullable', 'string', 'in:'.implode(',', self::FONTS)],
            "{$layer}.size" => ['nullable', 'numeric', 'between:1,'.self::FAR],
            "{$layer}.bold" => ['nullable', 'boolean'],
            "{$layer}.italic" => ['nullable', 'boolean'],
            "{$layer}.colour" => ['nullable', 'string', 'regex:'.self::COLOUR],
            "{$layer}.align" => ['nullable', 'string', 'in:left,center,right'],
            "{$layer}.outline" => ['nullable', 'string'],
            "{$layer}.shadow" => ['nullable', 'boolean'],
            "{$layer}.spacing" => ['nullable', 'numeric', 'between:-200,1000'],
            "{$layer}.lineHeight" => ['nullable', 'numeric', 'between:0.5,4'],
            "{$layer}.underline" => ['nullable', 'boolean'],
            "{$layer}.strike" => ['nullable', 'boolean'],
            "{$layer}.highlight" => ['nullable', 'string'],
            // A shape
            "{$layer}.shape" => ['required_if:'.$layer.'.kind,shape', 'nullable', 'string', 'in:'.implode(',', self::SHAPES)],
            "{$layer}.width" => ['nullable', 'numeric', 'between:0,'.self::FAR],
            "{$layer}.height" => ['nullable', 'numeric', 'between:0,'.self::FAR],
            // A colour, or "null" from a form for none
            "{$layer}.fill" => ['nullable', 'string'],
            "{$layer}.stroke" => ['nullable', 'string'],
            "{$layer}.strokeWidth" => ['nullable', 'numeric', 'between:0,'.self::FAR],
            "{$layer}.radius" => ['nullable', 'numeric', 'between:0,'.self::FAR],
        ];
    }

    /**
     * Filters under `$key`, in order.
     *
     * @return array<string, mixed>
     */
    private static function filterRules(string $key): array
    {
        return [
            $key => ['nullable', 'array', 'max:'.self::MOST_FILTERS],
            "{$key}.*.id" => ['nullable', 'string', 'max:40'],
            "{$key}.*.kind" => ['required', 'string', 'in:'.implode(',', self::FILTERS)],
            "{$key}.*.amount" => ['nullable', 'numeric', 'between:-100,300'],
            "{$key}.*.size" => ['nullable', 'numeric', 'between:0,400'],
            "{$key}.*.angle" => ['nullable', 'numeric', 'between:-360,360'],
            "{$key}.*.dark" => ['nullable', 'string', 'regex:'.self::COLOUR],
            "{$key}.*.light" => ['nullable', 'string', 'regex:'.self::COLOUR],
            "{$key}.*.hidden" => ['nullable', 'boolean'],
        ];
    }

    /**
     * Filters as kept, or none.
     *
     * @param  array<int|string, mixed>|null  $filters
     * @return list<array<string, mixed>>|null
     */
    private static function filters(mixed $filters): ?array
    {
        if (! is_array($filters) || $filters === []) {
            return null;
        }

        return array_values(array_map(fn (array $filter) => [
            'id' => (string) ($filter['id'] ?? ''),
            'kind' => (string) $filter['kind'],
            'amount' => (float) ($filter['amount'] ?? 50),
            'size' => (float) ($filter['size'] ?? 10),
            'angle' => (float) ($filter['angle'] ?? 0),
            'dark' => self::colour($filter['dark'] ?? null) ?? '#000000',
            'light' => self::colour($filter['light'] ?? null) ?? '#ffffff',
            ...(self::flag($filter['hidden'] ?? false) ? ['hidden' => true] : []),
        ], $filters));
    }

    /**
     * A style as kept: each part only when it is there.
     *
     * @return array<string, array<string, mixed>>|null
     */
    private static function style(mixed $style): ?array
    {
        if (! is_array($style)) {
            return null;
        }

        $made = [];

        if (is_array($style['shadow'] ?? null)) {
            $made['shadow'] = [
                'colour' => self::colour($style['shadow']['colour'] ?? null) ?? '#000000',
                'opacity' => (float) ($style['shadow']['opacity'] ?? 0.5),
                'blur' => (float) ($style['shadow']['blur'] ?? 12),
                'distance' => (float) ($style['shadow']['distance'] ?? 10),
                'angle' => (float) ($style['shadow']['angle'] ?? 60),
            ];
        }

        if (is_array($style['glow'] ?? null)) {
            $made['glow'] = [
                'colour' => self::colour($style['glow']['colour'] ?? null) ?? '#fde68a',
                'opacity' => (float) ($style['glow']['opacity'] ?? 0.85),
                'size' => (float) ($style['glow']['size'] ?? 18),
            ];
        }

        if (is_array($style['outline'] ?? null)) {
            $made['outline'] = [
                'colour' => self::colour($style['outline']['colour'] ?? null) ?? '#ffffff',
                'width' => (float) ($style['outline']['width'] ?? 6),
            ];
        }

        return $made === [] ? null : $made;
    }

    /**
     * As kept: numbers as numbers, true and false as such, a colour or none;
     * none at all when nothing is over the photo.
     *
     * @param  array<string, mixed>|null  $layers
     * @return array<string, mixed>|null
     */
    public static function clean(?array $layers): ?array
    {
        $items = array_values(array_filter(
            array_map(self::layer(...), array_values($layers['items'] ?? [])),
        ));

        $photoMask = self::picture($layers['photoMask'] ?? null);
        $photoFilters = self::filters($layers['photoFilters'] ?? null);

        if ($layers === null || ($items === [] && $photoMask === null && $photoFilters === null)) {
            return null;
        }

        return [
            'size' => ['width' => (float) $layers['size']['width'], 'height' => (float) $layers['size']['height']],
            'items' => $items,
            ...($photoMask ? ['photoMask' => $photoMask] : []),
            ...($photoFilters ? ['photoFilters' => $photoFilters] : []),
        ];
    }

    /**
     * @param  array<string, mixed>  $layer
     * @return array<string, mixed>|null
     */
    private static function layer(array $layer): ?array
    {
        $placed = [
            'id' => (string) $layer['id'],
            'name' => (string) ($layer['name'] ?? ''),
            'kind' => $layer['kind'],
            'x' => (float) $layer['x'],
            'y' => (float) $layer['y'],
            'angle' => (float) ($layer['angle'] ?? 0),
            'scaleX' => (float) ($layer['scaleX'] ?? 1),
            'scaleY' => (float) ($layer['scaleY'] ?? 1),
            'flipX' => self::flag($layer['flipX'] ?? false),
            'flipY' => self::flag($layer['flipY'] ?? false),
            'opacity' => (float) ($layer['opacity'] ?? 1),
            'blend' => $layer['blend'] ?? 'normal',
            'hidden' => self::flag($layer['hidden'] ?? false),
            'locked' => self::flag($layer['locked'] ?? false),
            ...(($mask = self::picture($layer['mask'] ?? null)) ? ['mask' => $mask] : []),
            ...(($filters = self::filters($layer['filters'] ?? null)) ? ['filters' => $filters] : []),
            ...(($style = self::style($layer['style'] ?? null)) ? ['style' => $style] : []),
        ];

        return match ($layer['kind']) {
            'picture', 'paint' => [...$placed, 'src' => (string) $layer['src']],
            'text' => [
                ...$placed,
                'text' => (string) ($layer['text'] ?? ''),
                'font' => $layer['font'] ?? 'sans',
                'size' => (float) ($layer['size'] ?? 48),
                'bold' => self::flag($layer['bold'] ?? false),
                'italic' => self::flag($layer['italic'] ?? false),
                'colour' => self::colour($layer['colour'] ?? null) ?? '#ffffff',
                'align' => $layer['align'] ?? 'center',
                'width' => (float) ($layer['width'] ?? 400),
                'outline' => self::colour($layer['outline'] ?? null),
                'shadow' => self::flag($layer['shadow'] ?? false),
                'spacing' => (float) ($layer['spacing'] ?? 0),
                'lineHeight' => (float) ($layer['lineHeight'] ?? 1.1),
                'underline' => self::flag($layer['underline'] ?? false),
                'strike' => self::flag($layer['strike'] ?? false),
                'highlight' => self::colour($layer['highlight'] ?? null),
            ],
            'shape' => [
                ...$placed,
                'shape' => $layer['shape'],
                'width' => (float) ($layer['width'] ?? 100),
                'height' => (float) ($layer['height'] ?? 100),
                'fill' => self::colour($layer['fill'] ?? null),
                'stroke' => self::colour($layer['stroke'] ?? null),
                'strokeWidth' => (float) ($layer['strokeWidth'] ?? 0),
                'radius' => (float) ($layer['radius'] ?? 0),
            ],
            default => null,
        };
    }

    /** A Drive picture's address, or none. */
    public static function picture(mixed $value): ?string
    {
        return is_string($value) && preg_match(self::PICTURE, $value) === 1 ? $value : null;
    }

    private static function flag(mixed $value): bool
    {
        return filter_var($value, FILTER_VALIDATE_BOOLEAN);
    }

    /** A colour as #rrggbb, or none: a form says none as "null" or nothing. */
    public static function colour(mixed $value): ?string
    {
        return is_string($value) && preg_match(self::COLOUR, $value) === 1 ? strtolower($value) : null;
    }
}
