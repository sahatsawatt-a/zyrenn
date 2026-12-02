<?php

namespace App\Support\Maps;

use App\Jobs\FetchMetro;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

/**
 * The metro networks the map draws and Directions rides, from OpenStreetMap,
 * kept on the server's disk: a city's whole network is one file, fetched once
 * and again after a month.
 *
 * The map asks by where it is looking. The earth is cut into cells a quarter
 * of a degree square (about 25 km); each cell, once asked about, keeps which
 * networks run through it. Neither is fetched while a page waits -- Overpass
 * takes from ten seconds to a minute -- but by FetchMetro on the queue (a
 * cell's question, then a job for each network), and until they are done the
 * answer is "fetching".
 *
 *     maps/metro/cells/{cell}.json       {networks: [{id, key, name, by, value}], fetched_at}
 *     maps/metro/networks/{id}.json      MetroNetwork::build()
 */
class Metro
{
    public const DISK = 'local';

    public const DIR = 'maps/metro';

    /** A cell's side, in degrees. */
    public const CELL = 0.25;

    /** How far around a cell a network's lines are looked for, in degrees. */
    public const REACH = 1.5;

    /** Kept this long before it is fetched again (still shown meanwhile). */
    public const FRESH_DAYS = 30;

    /** After a fetch fails, how long until it is tried again. */
    public const RETRY_MINUTES = 10;

    /**
     * The networks around a point: "ready" with all of them, "fetching" with
     * those there are so far, "failed" with why, or "none" when no metro runs
     * there.
     *
     * Each network comes with its version -- when it was last kept -- for the
     * page to ask for it by, so a browser never shows a copy from before.
     *
     * @return array{state: string, networks: list<array{id: string, name: string, version: string}>, message?: string}
     */
    public static function near(float $lat, float $lng): array
    {
        $cell = self::cellOf($lat, $lng);
        $known = self::read("cells/{$cell}.json");

        if ($known === null) {
            if ($failed = Cache::get(self::failedKey($cell))) {
                return ['state' => 'failed', 'networks' => [], 'message' => $failed];
            }

            FetchMetro::dispatch($cell);

            return ['state' => 'fetching', 'networks' => []];
        }

        // Looked at again after a month; what is kept is shown meanwhile
        if (self::stale($known)) {
            FetchMetro::dispatch($cell);
        }

        $networks = [];
        $missing = false;
        $why = null;

        foreach ($known['networks'] as $network) {
            if (self::exists($network['id'])) {
                $networks[] = ['id' => $network['id'], 'name' => $network['name'], 'version' => self::version($network['id'])];
            } elseif ($failed = Cache::get(self::failedKey($network['id']))) {
                $why = $failed;
            } else {
                FetchMetro::dispatch($cell, $network);
                $missing = true;
            }
        }

        return match (true) {
            $missing => ['state' => 'fetching', 'networks' => $networks],
            $why !== null && $networks === [] => ['state' => 'failed', 'networks' => [], 'message' => $why],
            $networks === [] => ['state' => 'none', 'networks' => []],
            default => ['state' => 'ready', 'networks' => $networks],
        };
    }

    /**
     * A network as kept.
     *
     * @return array<string, mixed>|null
     */
    public static function network(string $id): ?array
    {
        return preg_match('/^[0-9a-f]{12}$/', $id) ? self::read("networks/{$id}.json") : null;
    }

    /** When a network was last kept, as a short word that changes with it. */
    public static function version(string $id): string
    {
        return base_convert((string) Storage::disk(self::DISK)->lastModified(self::DIR."/networks/{$id}.json"), 10, 36);
    }

    public static function exists(string $id): bool
    {
        return Storage::disk(self::DISK)->exists(self::DIR."/networks/{$id}.json");
    }

    /** The cell a point is in: "lat:lng" in quarter degrees, e.g. "124:485". */
    public static function cellOf(float $lat, float $lng): string
    {
        return (int) floor($lat / self::CELL).':'.(int) floor($lng / self::CELL);
    }

    /** A network's id on disk and in addresses: its key, hashed. */
    public static function idOf(string $key): string
    {
        return substr(sha1($key), 0, 12);
    }

    /**
     * Asks OpenStreetMap which networks run through a cell and keeps that;
     * each network not kept, or kept too long, is then fetched by a job of
     * its own. Run by FetchMetro.
     */
    public static function fetchCell(string $cell): void
    {
        [$south, $west, $north, $east] = self::bounds($cell);
        $relations = Overpass::query(sprintf(
            'rel["route"~"^(%s)$"](%F,%F,%F,%F);out tags;',
            implode('|', MetroNetwork::ROUTES), $south, $west, $north, $east,
        ), 60, 70);

        $networks = [];
        $unnamed = [];

        foreach ($relations as $relation) {
            $tags = $relation['tags'] ?? [];

            if (! empty($tags['network'])) {
                $networks['network:'.$tags['network']] ??= ['by' => 'network', 'value' => $tags['network'], 'name' => $tags['network:en'] ?? $tags['network']];
            } elseif (! empty($tags['operator'])) {
                $networks['operator:'.$tags['operator']] ??= ['by' => 'operator', 'value' => $tags['operator'], 'name' => $tags['operator:en'] ?? $tags['operator']];
            } else {
                $unnamed[] = (int) $relation['id'];
            }
        }

        if ($unnamed) {
            sort($unnamed);
            $networks["ids:{$cell}"] = ['by' => 'ids', 'value' => $unnamed, 'name' => 'Metro'];
        }

        $list = [];

        foreach ($networks as $key => $network) {
            $list[] = ['id' => self::idOf($key), 'key' => $key, ...$network];
        }

        self::write("cells/{$cell}.json", ['networks' => $list, 'fetched_at' => now()->toIso8601String()]);
        Cache::forget(self::failedKey($cell));

        foreach ($list as $network) {
            $kept = self::read("networks/{$network['id']}.json");

            if ($kept === null || self::stale($kept)) {
                FetchMetro::dispatch($cell, $network);
            }
        }
    }

    /**
     * One network fetched whole -- its lines, their stops and track, and the
     * exits around its stops -- and kept.
     *
     * @param  array{id: string, key: string, by: string, value: string|list<int>, name: string}  $network
     */
    public static function fetchNetwork(array $network, string $cell): void
    {
        [$south, $west, $north, $east] = self::bounds($cell, self::REACH);
        $routes = implode('|', MetroNetwork::ROUTES);

        // Routes mapped with no network or operator are asked for by their ids
        $value = $network['value'];
        $relations = is_array($value)
            ? sprintf('rel(id:%s)', implode(',', $value))
            : sprintf('rel["route"~"^(%s)$"][%s=%s](%F,%F,%F,%F)', $routes, Overpass::quote($network['by']), Overpass::quote($value), $south, $west, $north, $east);

        $elements = Overpass::query($relations.'->.r;.r out body;node(r.r)->.n;.n out body;way(r.r)->.w;.w out geom;'
            .'node(around.n:400)["railway"~"^(subway_entrance|train_station_entrance)$"];out body;'
            // The stations as mapped, for where each one's point goes
            .'(node(around.n:400)["public_transport"="station"];node(around.n:400)["railway"="station"];);out body;', 80, 100);

        $built = MetroNetwork::build($network['key'], $elements);
        $built['name'] = $network['name'];
        self::write("networks/{$network['id']}.json", $built);
        Cache::forget(self::failedKey($network['id']));
    }

    /**
     * Why a fetch failed -- a cell's or a network's, by its cell or network
     * id -- kept a while so it isn't asked again at once.
     */
    public static function failed(string $what, string $why): void
    {
        Cache::put(self::failedKey($what), $why, now()->addMinutes(self::RETRY_MINUTES));
    }

    private static function failedKey(string $what): string
    {
        return "maps:metro:failed:{$what}";
    }

    /** @param array<string, mixed> $kept */
    private static function stale(array $kept): bool
    {
        return now()->subDays(self::FRESH_DAYS)->toIso8601String() > ($kept['fetched_at'] ?? '');
    }

    /**
     * A cell's edges, grown by `$around` degrees: [south, west, north, east].
     *
     * @return array{float, float, float, float}
     */
    private static function bounds(string $cell, float $around = 0.0): array
    {
        [$lat, $lng] = array_map('intval', explode(':', $cell));

        return [
            max(-90.0, $lat * self::CELL - $around),
            max(-180.0, $lng * self::CELL - $around),
            min(90.0, ($lat + 1) * self::CELL + $around),
            min(180.0, ($lng + 1) * self::CELL + $around),
        ];
    }

    /** @return array<string, mixed>|null */
    private static function read(string $path): ?array
    {
        $text = Storage::disk(self::DISK)->get(self::DIR.'/'.$path);
        $data = is_string($text) ? json_decode($text, true) : null;

        return is_array($data) ? $data : null;
    }

    /** @param array<string, mixed> $data */
    private static function write(string $path, array $data): void
    {
        Storage::disk(self::DISK)->put(self::DIR.'/'.$path, (string) json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }
}
