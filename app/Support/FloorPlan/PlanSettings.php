<?php

namespace App\Support\FloorPlan;

/**
 * A floor plan's own settings (#140), as features/floorplans/model.ts says:
 * its storeys, how thick new walls are, the roof over it, which way north is
 * and where it stands. Kept in boards.plan; anything sent is cleaned to that
 * shape, an older board's missing parts filled in from the defaults.
 */
class PlanSettings
{
    public const ROOFS = ['gable', 'hip', 'flat', 'shed', 'arch', 'none'];

    public const ROOF_FINISHES = ['tile', 'metal', 'concrete', 'shingle'];

    public const FINISHES = ['paint', 'plaster', 'brick', 'concrete', 'wood', 'tile', 'marble', 'carpet', 'vinyl', 'stone', 'metal', 'panel', 'polished', 'carpet-tile'];

    /** The most storeys a house has here. */
    public const MOST_STOREYS = 8;

    public const DEFAULTS = [
        'storeys' => [['id' => 'ground', 'name' => 'Ground floor', 'elevation' => 0, 'height' => 280]],
        'exterior' => 20,
        'interior' => 10,
        'roof' => ['kind' => 'hip', 'pitch' => 30, 'overhang' => 60, 'finish' => 'tile', 'along' => 'auto'],
        'north' => 0,
        'raised' => 15,
        'site' => ['lat' => 13.7563, 'lng' => 100.5018],
        'walls' => ['outside' => 'plaster', 'inside' => 'paint', 'colour' => '#f5f2ec'],
    ];

    /**
     * Validation rules for settings sent, each part optional.
     *
     * @return array<string, list<mixed>>
     */
    public static function rules(): array
    {
        return [
            'storeys' => ['sometimes', 'array', 'min:1', 'max:'.self::MOST_STOREYS],
            'storeys.*.id' => ['required', 'string', 'max:40', 'regex:/^[A-Za-z0-9_-]+$/'],
            'storeys.*.name' => ['required', 'string', 'max:60'],
            'storeys.*.elevation' => ['required', 'numeric', 'min:-1000', 'max:10000'],
            'storeys.*.height' => ['required', 'numeric', 'min:200', 'max:1000'],
            'exterior' => ['sometimes', 'numeric', 'min:5', 'max:80'],
            'interior' => ['sometimes', 'numeric', 'min:5', 'max:60'],
            'roof' => ['sometimes', 'array'],
            'roof.kind' => ['sometimes', 'in:'.implode(',', self::ROOFS)],
            'roof.pitch' => ['sometimes', 'numeric', 'min:0', 'max:60'],
            'roof.overhang' => ['sometimes', 'numeric', 'min:0', 'max:200'],
            'roof.finish' => ['sometimes', 'in:'.implode(',', self::ROOF_FINISHES)],
            'roof.along' => ['sometimes', 'in:x,y,auto'],
            'north' => ['sometimes', 'numeric', 'min:-360', 'max:360'],
            'raised' => ['sometimes', 'numeric', 'min:0', 'max:300'],
            'site' => ['sometimes', 'array'],
            'site.lat' => ['sometimes', 'numeric', 'min:-90', 'max:90'],
            'site.lng' => ['sometimes', 'numeric', 'min:-180', 'max:180'],
            'walls' => ['sometimes', 'array'],
            'walls.outside' => ['sometimes', 'in:'.implode(',', self::FINISHES)],
            'walls.inside' => ['sometimes', 'in:'.implode(',', self::FINISHES)],
            'walls.colour' => ['sometimes', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'walls.above' => ['sometimes', 'nullable', 'in:'.implode(',', self::FINISHES)],
            'walls.upTo' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:5000'],
            'walls.aboveColour' => ['sometimes', 'nullable', 'string', 'regex:/^#[0-9a-fA-F]{6}$/'],
        ];
    }

    /**
     * Settings made whole: what was kept, what is sent over it, and the
     * defaults under both; only the known parts, each of its kind.
     *
     * @param  array<string, mixed>|null  $kept
     * @param  array<string, mixed>  $changes
     * @return array<string, mixed>
     */
    public static function merge(?array $kept, array $changes = []): array
    {
        $kept ??= [];
        $part = fn (string $name): array => [
            ...(array) self::DEFAULTS[$name],
            ...(is_array($kept[$name] ?? null) ? $kept[$name] : []),
            ...(is_array($changes[$name] ?? null) ? $changes[$name] : []),
        ];
        $number = fn (string $name): float => (float) ($changes[$name] ?? $kept[$name] ?? self::DEFAULTS[$name]);

        $storeys = $changes['storeys'] ?? $kept['storeys'] ?? self::DEFAULTS['storeys'];
        $roof = $part('roof');
        $site = $part('site');
        $walls = $part('walls');

        return [
            'storeys' => array_values(array_map(fn (array $storey) => [
                'id' => (string) $storey['id'],
                'name' => trim((string) $storey['name']),
                'elevation' => (float) $storey['elevation'],
                'height' => (float) $storey['height'],
            ], array_slice((array) $storeys, 0, self::MOST_STOREYS))),
            'exterior' => $number('exterior'),
            'interior' => $number('interior'),
            'roof' => [
                'kind' => in_array($roof['kind'], self::ROOFS, true) ? $roof['kind'] : 'hip',
                'pitch' => (float) $roof['pitch'],
                'overhang' => (float) $roof['overhang'],
                'finish' => in_array($roof['finish'], self::ROOF_FINISHES, true) ? $roof['finish'] : 'tile',
                'along' => in_array($roof['along'], ['x', 'y', 'auto'], true) ? $roof['along'] : 'auto',
            ],
            'north' => $number('north'),
            'raised' => $number('raised'),
            'site' => ['lat' => (float) $site['lat'], 'lng' => (float) $site['lng']],
            'walls' => [
                'outside' => (string) $walls['outside'],
                'inside' => (string) $walls['inside'],
                'colour' => (string) $walls['colour'],
                // Clad above the walls (a warehouse's metal sheet), from so high
                'above' => in_array($walls['above'] ?? null, self::FINISHES, true) ? $walls['above'] : null,
                'upTo' => is_numeric($walls['upTo'] ?? null) && $walls['upTo'] > 0 ? (float) $walls['upTo'] : null,
                'aboveColour' => is_string($walls['aboveColour'] ?? null) && preg_match('/^#[0-9a-fA-F]{6}$/', $walls['aboveColour']) ? $walls['aboveColour'] : null,
            ],
        ];
    }
}
