<?php

namespace App\Support\Maps;

/**
 * One city's metro network made from OpenStreetMap's elements: its lines with
 * their colours, the way each of their trains goes (stops in order), the track
 * to draw, the stations -- a line's stops of one name close together are one
 * station -- and the stations' numbered exits.
 *
 * What is kept and sent to the map:
 *
 *     key, name, fetched_at, bbox [west, south, east, north]
 *     lines     [{id, label, colour, routes: [{towards, stops: [station ids], minutes?}], shape: [[[lng, lat], ...], ...]}]
 *     stations  [{id, name, local, lat, lng, lines: [line ids], platforms: [[line id, lng, lat]]}]
 *
 * A station's point is OpenStreetMap's own station node of its name where
 * there is one close by, else the middle of its stops; each line's platform
 * is where that line's own stops are, on its track. At an interchange those
 * can be a few hundred metres apart.
 *     exits     [{station, ref, lat, lng}]
 */
class MetroNetwork
{
    /** The kinds of route kept: a city's metro, not its trains, trams or buses. */
    public const ROUTES = ['subway', 'light_rail', 'monorail'];

    /** A line's stops this close together, with one name, are one station. */
    private const SAME_STATION_METRES = 700;

    /** A station node of the station's name stands for it this close to its stops. */
    private const MAPPED_METRES = 400;

    /** An exit belongs to the nearest station this close. */
    private const EXIT_METRES = 400;

    /**
     * @param  list<array<string, mixed>>  $elements  relations (out body), their nodes (out body), their ways (out geom), exits
     * @return array<string, mixed>
     */
    public static function build(string $key, array $elements): array
    {
        $relations = [];
        $nodes = [];
        $ways = [];
        $exitNodes = [];

        foreach ($elements as $element) {
            $tags = $element['tags'] ?? [];

            match ($element['type'] ?? '') {
                'relation' => in_array($tags['route'] ?? '', self::ROUTES, true) ? $relations[] = $element : null,
                'way' => $ways[$element['id']] = $element,
                'node' => ($tags['railway'] ?? '') === 'subway_entrance' || ($tags['railway'] ?? '') === 'train_station_entrance'
                    ? $exitNodes[$element['id']] = $element
                    : $nodes[$element['id']] = $element,
                default => null,
            };
        }

        usort($relations, fn (array $a, array $b) => $a['id'] <=> $b['id']);

        // Stations as mapped, by name: where a station's point goes
        $stationNodes = [];

        foreach ($nodes as $node) {
            $tags = $node['tags'] ?? [];

            if ((($tags['public_transport'] ?? '') === 'station' || ($tags['railway'] ?? '') === 'station') && isset($tags['name'])) {
                $stationNodes[$tags['name']][] = $node;
            }
        }

        // Each relation's stops in order, as nodes with names
        $stopsOf = [];

        foreach ($relations as $relation) {
            $stopsOf[$relation['id']] = self::stops($relation, $nodes);
        }

        $stations = self::stations($stopsOf, $nodes, $stationNodes);
        $lines = self::lines($relations, $stopsOf, $stations, $ways);

        // Each line's platform at each station: where that line's stops are
        $platforms = [];

        foreach ($relations as $relation) {
            $tags = $relation['tags'] ?? [];
            $line = (string) ($tags['ref'] ?? $tags['name'] ?? $relation['id']);

            foreach ($stopsOf[$relation['id']] as $node) {
                $platforms[$stations['of'][$node]][$line][] = [(float) $nodes[$node]['lon'], (float) $nodes[$node]['lat']];
            }
        }

        $stationList = [];

        foreach ($stations['list'] as $id => $station) {
            $station['lines'] = [];

            foreach ($lines as $line) {
                foreach ($line['routes'] as $route) {
                    if (in_array($id, $route['stops'], true)) {
                        $station['lines'][] = $line['id'];

                        break;
                    }
                }
            }

            if ($station['lines']) {
                $station['platforms'] = [];

                foreach ($station['lines'] as $line) {
                    $points = $platforms[$id][$line] ?? [[$station['lng'], $station['lat']]];
                    $station['platforms'][] = [
                        $line,
                        round(array_sum(array_column($points, 0)) / count($points), 6),
                        round(array_sum(array_column($points, 1)) / count($points), 6),
                    ];
                }

                $stationList[] = ['id' => $id, ...$station];
            }
        }

        $bbox = self::bbox($stationList);

        return [
            'key' => $key,
            'name' => self::networkName($relations) ?? $key,
            'fetched_at' => now()->toIso8601String(),
            'bbox' => $bbox,
            'lines' => array_values($lines),
            'stations' => $stationList,
            'exits' => self::exits($exitNodes, $stationList),
        ];
    }

    /**
     * A relation's stops, in order: the nodes it calls a stop, or -- for a
     * relation drawn the older way -- the stations among its nodes.
     *
     * @param  array<string, mixed>  $relation
     * @param  array<int, array<string, mixed>>  $nodes
     * @return list<int> node ids
     */
    private static function stops(array $relation, array $nodes): array
    {
        $members = array_filter($relation['members'] ?? [], fn (array $member) => $member['type'] === 'node' && isset($nodes[$member['ref']]));
        $stops = array_filter($members, fn (array $member) => str_starts_with((string) $member['role'], 'stop'));

        if ($stops === []) {
            $stops = array_filter($members, fn (array $member) => in_array($nodes[$member['ref']]['tags']['railway'] ?? '', ['station', 'halt', 'stop'], true));
        }

        $ids = [];

        foreach ($stops as $member) {
            if (self::nameOf($nodes[$member['ref']]) !== null && end($ids) !== $member['ref']) {
                $ids[] = (int) $member['ref'];
            }
        }

        return $ids;
    }

    /**
     * The stations: every stop node of one name joined with those of the same
     * name close by. Each takes the smallest of its nodes' ids, so it keeps
     * its id from one fetch to the next.
     *
     * @param  array<int, list<int>>  $stopsOf
     * @param  array<int, array<string, mixed>>  $nodes
     * @param  array<string, list<array<string, mixed>>>  $stationNodes  stations as mapped, by name
     * @return array{of: array<int, string>, list: array<string, array{name: string, local: string|null, lat: float, lng: float}>}
     */
    private static function stations(array $stopsOf, array $nodes, array $stationNodes): array
    {
        $byName = [];

        foreach (array_unique(array_merge([], ...array_values($stopsOf))) as $id) {
            $byName[self::nameOf($nodes[$id])][] = $id;
        }

        $of = [];
        $list = [];

        foreach ($byName as $ids) {
            sort($ids);
            // Groups of nodes near one another: one city can have two stations of a name
            $groups = [];

            foreach ($ids as $id) {
                $node = $nodes[$id];
                $joined = false;

                foreach ($groups as &$group) {
                    if (Geo::metres($group['lat'], $group['lng'], $node['lat'], $node['lon']) < self::SAME_STATION_METRES) {
                        $group['ids'][] = $id;
                        $joined = true;

                        break;
                    }
                }
                unset($group);

                if (! $joined) {
                    $groups[] = ['ids' => [$id], 'lat' => (float) $node['lat'], 'lng' => (float) $node['lon']];
                }
            }

            foreach ($groups as $group) {
                $stationId = 's'.$group['ids'][0];
                $lat = 0.0;
                $lng = 0.0;

                foreach ($group['ids'] as $id) {
                    $of[$id] = $stationId;
                    $lat += $nodes[$id]['lat'];
                    $lng += $nodes[$id]['lon'];
                }

                [$name, $local] = self::names($nodes[$group['ids'][0]]['tags'] ?? []);
                $lat /= count($group['ids']);
                $lng /= count($group['ids']);
                // The station as mapped, when there is one of its name close by
                $mapped = self::mappedStation($stationNodes[self::nameOf($nodes[$group['ids'][0]])] ?? [], $lat, $lng);
                $list[$stationId] = [
                    'name' => $name,
                    'local' => $local,
                    'lat' => round($mapped['lat'] ?? $lat, 6),
                    'lng' => round($mapped['lon'] ?? $lng, 6),
                ];
            }
        }

        return ['of' => $of, 'list' => $list];
    }

    /**
     * Of the station nodes of a name, the one for this station: within
     * MAPPED_METRES of its stops' middle, a metro station before a train
     * station of the same name, then the nearest.
     *
     * @param  list<array<string, mixed>>  $candidates
     * @return array<string, mixed>|null
     */
    private static function mappedStation(array $candidates, float $lat, float $lng): ?array
    {
        $best = null;
        $rank = [INF, INF];

        foreach ($candidates as $node) {
            $metres = Geo::metres($lat, $lng, (float) $node['lat'], (float) $node['lon']);
            $tags = $node['tags'] ?? [];
            $metro = ($tags['station'] ?? '') === 'subway' || ($tags['subway'] ?? '') === 'yes' || ($tags['station'] ?? '') === 'light_rail' || ($tags['light_rail'] ?? '') === 'yes' || ($tags['monorail'] ?? '') === 'yes';

            if ($metres <= self::MAPPED_METRES && [$metro ? 0 : 1, $metres] < $rank) {
                $rank = [$metro ? 0 : 1, $metres];
                $best = $node;
            }
        }

        return $best;
    }

    /**
     * The lines: a network's relations of one ref (both ways, and any
     * branches) as one line, its routes each a train's way, and its track.
     *
     * @param  list<array<string, mixed>>  $relations
     * @param  array<int, list<int>>  $stopsOf
     * @param  array{of: array<int, string>, list: array<string, array{name: string, local: string|null, lat: float, lng: float}>}  $stations
     * @param  array<int, array<string, mixed>>  $ways
     * @return array<string, array<string, mixed>>
     */
    private static function lines(array $relations, array $stopsOf, array $stations, array $ways): array
    {
        // Each relation by the line it is a way of, with its stops as stations
        $byLine = [];

        foreach ($relations as $relation) {
            $tags = $relation['tags'] ?? [];
            // A station once at a time; a circle line's last stop is its first again
            $stops = [];

            foreach ($stopsOf[$relation['id']] as $node) {
                if (end($stops) !== $stations['of'][$node]) {
                    $stops[] = $stations['of'][$node];
                }
            }

            if (count($stops) >= 2) {
                $byLine[(string) ($tags['ref'] ?? $tags['name'] ?? $relation['id'])][] = [$relation, $stops];
            }
        }

        // Keyed by ref, which PHP makes a number when it is one: "1" is 1
        uksort($byLine, fn (int|string $a, int|string $b) => strnatcmp((string) $a, (string) $b));
        $lines = [];

        foreach ($byLine as $key => $members) {
            $id = (string) $key;
            $first = $members[0][0]['tags'] ?? [];
            $routes = [];
            $track = [];

            foreach ($members as [$relation, $stops]) {
                $tags = $relation['tags'] ?? [];
                $routes[] = array_filter([
                    // Where its trains say they go: the mapper's word, or its last stop
                    'towards' => $tags['to:en'] ?? $stations['list'][end($stops)]['name'],
                    'stops' => $stops,
                    // OpenStreetMap's own end-to-end time, where a mapper gave it
                    'minutes' => self::minutes($tags['duration'] ?? null),
                ], fn ($value) => $value !== null);

                // Its track: each way once, though both ways' trains run on it
                foreach ($relation['members'] ?? [] as $member) {
                    if ($member['type'] === 'way' && $member['role'] === '' && isset($ways[$member['ref']]['geometry'])) {
                        $track[$member['ref']] = true;
                    }
                }
            }

            $lines[$id] = [
                'id' => $id,
                'label' => self::lineLabel($first),
                'colour' => self::colour($first['colour'] ?? null, $id),
                'routes' => $routes,
                // With no track in the data the map draws it stop to stop
                'shape' => array_map(
                    fn (int $way) => Geo::simplify(array_values(array_map(fn (array $point) => [(float) $point['lon'], (float) $point['lat']], $ways[$way]['geometry'])), 0.00004),
                    array_keys($track),
                ),
            ];
        }

        return $lines;
    }

    /**
     * @param  array<int, array<string, mixed>>  $exitNodes
     * @param  list<array<string, mixed>>  $stations
     * @return list<array{station: string, ref: string|null, lat: float, lng: float}>
     */
    private static function exits(array $exitNodes, array $stations): array
    {
        $exits = [];

        foreach ($exitNodes as $node) {
            $nearest = null;
            $best = self::EXIT_METRES;

            foreach ($stations as $station) {
                $metres = Geo::metres($station['lat'], $station['lng'], $node['lat'], $node['lon']);

                if ($metres < $best) {
                    $best = $metres;
                    $nearest = $station['id'];
                }
            }

            if ($nearest !== null) {
                $tags = $node['tags'] ?? [];
                $ref = $tags['ref'] ?? $tags['local_ref'] ?? null;
                $exits[] = [
                    'station' => $nearest,
                    'ref' => $ref !== null ? mb_substr((string) $ref, 0, 12) : null,
                    'lat' => round((float) $node['lat'], 6),
                    'lng' => round((float) $node['lon'], 6),
                ];
            }
        }

        return $exits;
    }

    /**
     * A station's name to read -- English where the map has one -- and its
     * own, when that is different: "Fengzhuang", "丰庄".
     *
     * @param  array<string, string>  $tags
     * @return array{string, string|null}
     */
    public static function names(array $tags): array
    {
        $local = $tags['name'] ?? '';
        $name = $tags['name:en'] ?? $local;
        $name = str_replace('Site of the First CPC National Congress·', '', $name);

        return [$name, $local !== '' && $local !== $name ? $local : null];
    }

    /** @param array<string, mixed> $node */
    private static function nameOf(array $node): ?string
    {
        $name = $node['tags']['name'] ?? $node['tags']['name:en'] ?? null;

        return is_string($name) && trim($name) !== '' ? trim($name) : null;
    }

    /** @param array<string, string> $tags */
    private static function lineLabel(array $tags): string
    {
        $ref = trim((string) ($tags['ref'] ?? ''));

        if (preg_match('/^\d+[A-Za-z]?$/', $ref)) {
            return "Line {$ref}";
        }

        // "Pujiang Line: Shendu Highway -> Huizhen Road" is the line before the colon
        $name = $tags['name:en'] ?? ($ref !== '' ? $ref : ($tags['name'] ?? 'Line'));

        return trim((preg_split('/[:：]/u', (string) $name) ?: [(string) $name])[0]);
    }

    /** A line's colour as the data gives it, or one of its own from its name. */
    public static function colour(?string $given, string $id): string
    {
        if (is_string($given) && preg_match('/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i', trim($given), $hex)) {
            return '#'.strtolower($hex[1]);
        }

        // Named colours a mapper may have used
        $named = ['red' => '#e3002b', 'blue' => '#0067b1', 'green' => '#00a650', 'yellow' => '#f6c700', 'orange' => '#f58220', 'purple' => '#8e4799', 'pink' => '#ec7aa6', 'brown' => '#9b6a3c', 'grey' => '#7d7d7d', 'gray' => '#7d7d7d'];

        if (is_string($given) && isset($named[strtolower(trim($given))])) {
            return $named[strtolower(trim($given))];
        }

        return sprintf('#%s', substr(md5($id), 0, 6));
    }

    /** "01:06" or "66" as minutes. */
    private static function minutes(?string $duration): ?int
    {
        if ($duration === null) {
            return null;
        }

        if (preg_match('/^(\d{1,2}):(\d{2})(?::\d{2})?$/', trim($duration), $parts)) {
            return (int) $parts[1] * 60 + (int) $parts[2];
        }

        return ctype_digit(trim($duration)) ? (int) trim($duration) : null;
    }

    /** @param list<array<string, mixed>> $relations */
    private static function networkName(array $relations): ?string
    {
        foreach ($relations as $relation) {
            $tags = $relation['tags'] ?? [];
            $name = $tags['network:en'] ?? $tags['network'] ?? null;

            if (is_string($name) && $name !== '') {
                return $name;
            }
        }

        return null;
    }

    /**
     * @param  list<array<string, mixed>>  $stations
     * @return list<float>
     */
    private static function bbox(array $stations): array
    {
        if ($stations === []) {
            return [0.0, 0.0, 0.0, 0.0];
        }

        $box = [INF, INF, -INF, -INF];

        foreach ($stations as $station) {
            $box = [min($box[0], $station['lng']), min($box[1], $station['lat']), max($box[2], $station['lng']), max($box[3], $station['lat'])];
        }

        return $box;
    }
}
