<?php

namespace App\Support\Maps;

use Illuminate\Support\Facades\Cache;

/**
 * A place's names in the languages a person can read the map in: its own
 * (Chinese in Shanghai, Thai in Bangkok), English, Chinese and Thai, as
 * OpenStreetMap keeps them. The map's labels carry the same from its tiles;
 * this answers for a place found by search, asked of Overpass by its id once
 * and kept a month.
 */
final class PlaceNames
{
    /** The languages names can be shown in: as the map draws them (Latin and local together), local, English, Thai. */
    public const BOTH = 'both';

    public const LOCAL = 'local';

    public const ENGLISH = 'en';

    public const THAI = 'th';

    public const LANGUAGES = [self::BOTH, self::LOCAL, self::ENGLISH, self::THAI];

    /** "N123", "W123" or "R123": an OpenStreetMap node, way or relation. */
    public const OSM = '/^[NWR][1-9][0-9]{0,14}$/';

    public const TTL = 60 * 60 * 24 * 30;

    /**
     * @return array{local?: string, en?: string, zh?: string, th?: string}
     */
    public static function of(string $osm): array
    {
        return Cache::remember("maps:names:{$osm}", self::TTL, function () use ($osm) {
            $kind = ['N' => 'node', 'W' => 'way', 'R' => 'relation'][$osm[0]];
            $element = Overpass::query("{$kind}(".substr($osm, 1).');out tags;', 15, 30)[0] ?? [];

            return self::from($element['tags'] ?? []);
        });
    }

    /**
     * The names among a place's OpenStreetMap tags.
     *
     * @param  array<string, mixed>  $tags
     * @return array{local?: string, en?: string, zh?: string, th?: string}
     */
    public static function from(array $tags): array
    {
        return array_filter([
            'local' => $tags['name'] ?? null,
            'en' => $tags['name:en'] ?? null,
            'zh' => $tags['name:zh-Hans'] ?? $tags['name:zh'] ?? null,
            'th' => $tags['name:th'] ?? null,
        ], fn ($name) => is_string($name) && trim($name) !== '');
    }
}
