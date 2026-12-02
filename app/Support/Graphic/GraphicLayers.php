<?php

namespace App\Support\Graphic;

use App\Models\Drive\DriveFile;
use App\Models\Owner;
use App\Support\Drive\PhotoLayers;
use App\Support\Drive\Thumbnails;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * A graphic's layers as MCP writes and reads them: the fields a layer is kept
 * with (PhotoLayers), but sizes as they are seen. The page keeps a picture's
 * size, and that of words or a shape dragged by a corner, as a scale of its
 * own; here it is pixels of the design, and what is as usual is left out.
 */
final class GraphicLayers
{
    /** What any layer may be given. */
    private const PLACED = ['name', 'x', 'y', 'angle', 'opacity', 'blend', 'hidden', 'locked', 'flipX', 'flipY', 'style'];

    /** What each kind may be given besides. Paint is only brushed on the page: moved here, never made. */
    private const FIELDS = [
        'text' => ['text', 'font', 'size', 'bold', 'italic', 'colour', 'align', 'width', 'outline', 'shadow', 'spacing', 'lineHeight', 'underline', 'strike', 'highlight'],
        'shape' => ['shape', 'width', 'height', 'fill', 'stroke', 'strokeWidth', 'radius'],
        'picture' => ['src', 'width', 'height', 'filters'],
        'paint' => ['filters'],
    ];

    /** What can be made here. */
    public const KINDS = ['text', 'shape', 'picture'];

    /** Colours that may be none. */
    private const OR_NONE = ['fill', 'stroke', 'outline', 'highlight'];

    /** As a layer is when nothing else is said: not told of. */
    private const USUAL = [
        'angle' => 0.0, 'opacity' => 1.0, 'blend' => 'normal', 'hidden' => false, 'locked' => false, 'flipX' => false, 'flipY' => false,
        'bold' => false, 'italic' => false, 'align' => 'center', 'outline' => null, 'shadow' => false, 'spacing' => 0.0,
        'lineHeight' => 1.1, 'underline' => false, 'strike' => false, 'highlight' => null, 'stroke' => null, 'radius' => 0.0,
    ];

    /** @var array<string, array{int, int}|null> a Drive picture's size, by its address */
    private array $sizes = [];

    public function __construct(private Owner $owner) {}

    /**
     * A new layer, in the middle unless placed.
     *
     * @param  array<string, mixed>  $given
     * @param  array{width: int, height: int}  $size  the design's
     * @return array<string, mixed>
     */
    public function make(array $given, array $size): array
    {
        $kind = $given['kind'] ?? null;

        if (! in_array($kind, self::KINDS, true)) {
            $this->refuse('A layer\'s "kind" is "text", "shape" or "picture".');
        }

        $short = min($size['width'], $size['height']);
        $layer = [
            'id' => Str::lower(Str::random(8)),
            'name' => '',
            'kind' => $kind,
            'x' => $size['width'] / 2,
            'y' => $size['height'] / 2,
            'scaleX' => 1.0,
            'scaleY' => 1.0,
            ...match ($kind) {
                'text' => ['text' => '', 'font' => 'modern', 'size' => max(12, round($short * 0.04)), 'colour' => '#111827', 'align' => 'center', 'width' => round($size['width'] * 0.8)],
                'shape' => ['shape' => 'rect', 'width' => round($short / 3), 'height' => round($short / 3), 'fill' => '#7c3aed', 'stroke' => null, 'strokeWidth' => max(2, round($short / 90)), 'radius' => 0],
                'picture' => ['src' => ''],
            },
        ];

        if ($kind === 'text' && trim((string) (is_string($given['text'] ?? null) ? $given['text'] : '')) === '') {
            $this->refuse('A "text" layer needs its "text".');
        }

        if ($kind === 'picture' && ! isset($given['src'])) {
            $this->refuse('A "picture" layer needs its "src".');
        }

        // A line has no inside and no height: its stroke is all of it
        if ($kind === 'shape' && in_array($given['shape'] ?? null, ['line', 'arrow'], true)) {
            $layer = [...$layer, 'height' => 0, 'fill' => null, 'stroke' => '#111827'];
        }

        if ($kind === 'picture' && ! isset($given['width']) && ! isset($given['height'])) {
            [$wide, $high] = $this->sizeOf($this->picture($given['src']));
            $fit = min(1, $size['width'] / 2 / $wide, $size['height'] / 2 / $high);
            $given['width'] = $wide * $fit;
        }

        return $this->change($layer, $given);
    }

    /**
     * A layer with what is given changed.
     *
     * @param  array<string, mixed>  $layer
     * @param  array<string, mixed>  $given
     * @return array<string, mixed>
     */
    public function change(array $layer, array $given): array
    {
        $kind = (string) $layer['kind'];
        $fields = [...self::PLACED, ...self::FIELDS[$kind]];
        $given = array_diff_key($given, array_flip(['id', 'kind', 'page', 'position']));

        if ($unknown = array_diff(array_keys($given), $fields)) {
            $this->refuse("A {$kind} layer has no \"".implode('", "', $unknown).'". It takes: '.implode(', ', $fields).'.', $layer);
        }

        foreach (self::OR_NONE as $field) {
            if (isset($given[$field]) && $given[$field] !== 'none' && PhotoLayers::colour($given[$field]) === null) {
                $this->refuse("\"{$field}\" is a colour such as \"#1d4ed8\", or \"none\".", $layer);
            }
        }

        $layer = self::settled($layer);
        $named = self::called($layer);

        if ($kind === 'picture') {
            $layer = $this->sized($layer, $given);
            unset($given['src'], $given['width'], $given['height']);
        }

        if (is_array($given['filters'] ?? null)) {
            $given['filters'] = array_map(fn ($filter) => is_array($filter) ? ['id' => Str::lower(Str::random(8)), ...$filter] : $filter, $given['filters']);
        }

        $layer = [...$layer, ...$given];

        // Called by its words, or what it is, until it is named apart from them
        if (! isset($given['name']) && in_array($layer['name'] ?? '', ['', $named], true)) {
            $layer['name'] = self::called($layer);
        }

        return $layer;
    }

    /**
     * A layer as it is told of.
     *
     * @param  array<string, mixed>  $layer
     * @return array<string, mixed>
     */
    public function told(array $layer): array
    {
        $layer = self::settled($layer);
        $kind = (string) $layer['kind'];
        $told = ['id' => $layer['id'], 'kind' => $kind];

        foreach ([...self::FIELDS[$kind], ...self::PLACED] as $field) {
            if (! array_key_exists($field, $layer)) {
                continue;
            }

            $value = $layer[$field];

            if (array_key_exists($field, self::USUAL) && $value == self::USUAL[$field]) {
                continue;
            }

            $told[$field] = is_float($value) ? self::plain($value) : $value;
        }

        if (($told['name'] ?? '') === self::called($layer)) {
            unset($told['name']);
        }

        if ($kind === 'shape' && ($layer['stroke'] ?? null) === null) {
            unset($told['strokeWidth']);
        }

        if ($kind === 'shape' && ($layer['fill'] ?? null) === null) {
            $told['fill'] = 'none';
        }

        $scale = [abs((float) $layer['scaleX']), abs((float) $layer['scaleY'])];

        if ($kind === 'picture' || $kind === 'paint') {
            $own = $this->known((string) $layer['src']);

            if ($own !== null) {
                $told['width'] = self::plain($own[0] * $scale[0]);
                $told['height'] = self::plain($own[1] * $scale[1]);
            }
        } elseif ($scale !== [1.0, 1.0]) {
            // Stretched by hand on the page, more one way: its sizes are before that
            $told['stretched'] = array_map(self::plain(...), $scale);
        }

        // Parts of it are hidden, by the page's selection or eraser
        return isset($layer['mask']) ? [...$told, 'masked' => true] : $told;
    }

    /**
     * The address of a picture in the owner's own Drive, given by that or by
     * its ref_id.
     */
    public function picture(mixed $given): string
    {
        $ref = is_string($given) && preg_match('#^(?:/drive/files/)?([A-Za-z0-9]+)$#', trim($given), $found) === 1 ? $found[1] : '';
        $file = $ref === '' ? null : $this->owner->driveFiles()->where('ref_id', $ref)->first();

        if ($file === null || ! $file->isImage()) {
            $this->refuse('"'.(is_string($given) ? $given : '').'" is not a picture in this space\'s Drive: upload it there first (upload-file or request-upload).');
        }

        return $file->url();
    }

    /**
     * Words and shapes as large as they are seen: a scale left by dragging a
     * corner made part of their own sizes, where that looks the same.
     *
     * @param  array<string, mixed>  $layer
     * @return array<string, mixed>
     */
    private static function settled(array $layer): array
    {
        $across = (float) ($layer['scaleX'] ?? 1);
        $down = (float) ($layer['scaleY'] ?? 1);
        $even = abs($across - $down) < 0.001;

        if ($across <= 0 || $down <= 0 || ($across === 1.0 && $down === 1.0)) {
            return $layer;
        }

        if ($layer['kind'] === 'text' && $even) {
            return [...$layer, 'size' => $layer['size'] * $across, 'width' => $layer['width'] * $across, 'scaleX' => 1.0, 'scaleY' => 1.0];
        }

        // An arrow's head is made from its line, and round corners stretch
        if ($layer['kind'] === 'shape' && $layer['shape'] !== 'arrow' && ($even || ! ($layer['radius'] ?? 0))) {
            return [
                ...$layer,
                'width' => $layer['width'] * $across,
                'height' => $layer['height'] * $down,
                'radius' => ($layer['radius'] ?? 0) * $across,
                'scaleX' => 1.0,
                'scaleY' => 1.0,
            ];
        }

        return $layer;
    }

    /**
     * A picture given another file, width or height: one of the two keeps its
     * shape, both make it that size, and another file alone keeps the width.
     *
     * @param  array<string, mixed>  $layer
     * @param  array<string, mixed>  $given
     * @return array<string, mixed>
     */
    private function sized(array $layer, array $given): array
    {
        if (! isset($given['src']) && ! isset($given['width']) && ! isset($given['height'])) {
            return $layer;
        }

        foreach (['width', 'height'] as $side) {
            if (isset($given[$side]) && (! is_numeric($given[$side]) || $given[$side] <= 0)) {
                $this->refuse("A picture's \"{$side}\" is how many pixels of the design it takes.", $layer);
            }
        }

        $was = $layer['src'] === '' ? null : $this->known((string) $layer['src']);
        $layer['src'] = isset($given['src']) ? $this->picture($given['src']) : $layer['src'];
        [$wide, $high] = $this->sizeOf((string) $layer['src']);
        $width = $given['width'] ?? (isset($given['height']) || $was === null ? null : $was[0] * abs((float) $layer['scaleX']));

        $across = $width === null ? $given['height'] / $high : $width / $wide;
        $down = isset($given['height']) ? $given['height'] / $high : $across;

        return [...$layer, 'scaleX' => (float) $across, 'scaleY' => (float) $down];
    }

    /**
     * @return array{int, int}
     */
    private function sizeOf(string $src): array
    {
        return $this->known($src) ?? $this->refuse('That picture\'s size can\'t be read. Use a JPEG, PNG or WebP.');
    }

    /** @return array{int, int}|null */
    private function known(string $src): ?array
    {
        if (! array_key_exists($src, $this->sizes)) {
            $file = $this->owner->driveFiles()->where('ref_id', basename($src))->first();
            $this->sizes[$src] = $file instanceof DriveFile ? Thumbnails::sizeOf($file) : null;
        }

        return $this->sizes[$src];
    }

    /**
     * What a layer is called in the page's list when it has no name of its own.
     *
     * @param  array<string, mixed>  $layer
     */
    private static function called(array $layer): string
    {
        return match ($layer['kind']) {
            'text' => mb_substr(trim(explode("\n", is_string($layer['text'] ?? null) ? $layer['text'] : '')[0]) ?: 'Words', 0, 40),
            'shape' => ['rect' => 'Box', 'ellipse' => 'Ellipse', 'triangle' => 'Triangle', 'star' => 'Star', 'line' => 'Line', 'arrow' => 'Arrow'][is_string($layer['shape'] ?? null) ? $layer['shape'] : ''] ?? 'Shape',
            'picture' => 'Picture',
            default => 'Paint',
        };
    }

    private static function plain(float $number): float|int
    {
        $short = round($number, 2);

        return $short === floor($short) ? (int) $short : $short;
    }

    /**
     * @param  array<string, mixed>|null  $layer
     */
    private function refuse(string $why, ?array $layer = null): never
    {
        throw ValidationException::withMessages(['layers' => ($layer !== null && ($layer['name'] ?? '') !== '' ? "Layer {$layer['id']} (\"{$layer['name']}\"): " : '').$why]);
    }
}
