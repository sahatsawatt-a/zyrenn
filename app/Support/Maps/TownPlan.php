<?php

namespace App\Support\Maps;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Thailand's town-planning zone (สีผังเมือง) at a point, from the Department
 * of Public Works and Town & Country Planning's own map service -- asked
 * through the proxy its Landuse Plan map uses, which needs no login, only
 * the map as the Referer. Its map page itself is never loaded (it takes
 * most of a minute).
 *
 * DPT is a government service with a rate limit, so it is asked gently:
 * every answer is kept for half a year by the point (to about a metre),
 * only the layers needed are asked, a new point waits its turn -- one every
 * few seconds across the whole app -- and once DPT asks to slow down it is
 * not asked again for a quarter of an hour.
 */
final class TownPlan
{
    public const PROXY = 'https://landuseplan.dpt.go.th/webservices/api/appproxy';

    public const SERVICE = 'https://onedptgis.dpt.go.th/arcgis/rest/services/DPT_LANDUSE/PLLU_VIEW/MapServer';

    public const REFERER = 'https://landuseplan.dpt.go.th/map/';

    public const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

    /** The map's layers asked: plan names, city or community plan zones, provincial plan zones. */
    public const PLANS = 2;

    public const CITY = 4;

    public const PROVINCE = 5;

    /** Plans change every five years or so: an answer is kept half a year. */
    public const KEEP = 60 * 60 * 24 * 180;

    /** Seconds between two points asked of DPT, across the whole app. */
    public const GAP = 3;

    /** Seconds DPT is left alone after it asks to slow down. */
    public const COOL = 15 * 60;

    /** Around Thailand: a point outside it is in no Thai plan, and DPT isn't asked. */
    private const LAT = [5.4, 20.6];

    private const LNG = [97.3, 105.7];

    private bool $turnTaken = false;

    private function __construct(private readonly string $point) {}

    /**
     * The zone at a point: its code, Thai name and colour, its block and
     * plan, which plan it is in (city first, then the province's, for
     * 'auto'), and the most floor area and building cover it allows when
     * DPT says. found is false where no plan covers the point.
     *
     * @param  'auto'|'city'|'provincial'  $level
     * @return array{found: bool, code: ?int, name: ?string, colour: ?string, colour_th: ?string, block: ?string, plan: ?string, level: ?string, far: int|float|null, bcr: int|float|null, lat: float, lng: float}
     *
     * @throws TownPlanBusy when DPT may not be asked about a new point yet
     * @throws TownPlanFailed
     */
    public static function zone(float $lat, float $lng, string $level = 'auto'): array
    {
        $lat = round($lat, 5);
        $lng = round($lng, 5);
        $none = ['found' => false, 'code' => null, 'name' => null, 'colour' => null, 'colour_th' => null, 'block' => null, 'plan' => null, 'level' => null, 'far' => null, 'bcr' => null, 'lat' => $lat, 'lng' => $lng];

        if (! self::inThailand($lat, $lng)) {
            if (self::inThailand($lng, $lat)) {
                throw new TownPlanFailed("{$lat}, {$lng} is outside Thailand, but would be in it the other way round: are the latitude and longitude swapped?");
            }

            if (abs($lat) > 90 || abs($lng) > 180) {
                throw new TownPlanFailed("{$lat}, {$lng} is no point on Earth: a latitude is at most 90 degrees and a longitude 180.");
            }

            return $none;
        }

        $ask = new self(sprintf('%.5f,%.5f', $lng, $lat));
        $layers = match ($level) {
            'city' => [self::CITY],
            'provincial' => [self::PROVINCE],
            default => [self::CITY, self::PROVINCE],
        };

        foreach ($layers as $layer) {
            $zone = $ask->kept("zone:{$layer}", $layer, 'PL_USE,PL_BLOCK,PL_FAR_MAX,PL_BCR_MAX')[0] ?? null;

            if ($zone === null) {
                continue;
            }

            $code = is_numeric($zone['PL_USE'] ?? null) ? (int) $zone['PL_USE'] : null;
            $city = $layer === self::CITY;

            return [
                ...$none,
                'found' => true,
                'code' => $code,
                ...TownPlanZones::of($code ?? 0),
                'block' => filled($zone['PL_BLOCK'] ?? null) ? (string) $zone['PL_BLOCK'] : null,
                'plan' => self::planName($ask->kept('plans', self::PLANS, 'NAME'), $city),
                'level' => $city ? 'city' : 'provincial',
                'far' => self::most($zone['PL_FAR_MAX'] ?? null),
                'bcr' => self::most($zone['PL_BCR_MAX'] ?? null),
            ];
        }

        return $none;
    }

    private static function inThailand(float $lat, float $lng): bool
    {
        return $lat >= self::LAT[0] && $lat <= self::LAT[1] && $lng >= self::LNG[0] && $lng <= self::LNG[1];
    }

    /**
     * What a layer has at this point -- kept, or asked once and kept: each
     * feature's fields, none where nothing of that layer is there.
     *
     * @return list<array<string, mixed>>
     */
    private function kept(string $what, int $layer, string $fields): array
    {
        $key = "dpt:{$what}:{$this->point}";
        $kept = Cache::get($key);

        if (is_array($kept)) {
            /** @var list<array<string, mixed>> $kept */
            return $kept;
        }

        $found = $this->ask($layer, $fields);
        Cache::put($key, $found, self::KEEP);

        return $found;
    }

    /**
     * One question to DPT. The first a point needs waits its turn; DPT asking
     * to slow down leaves it alone a while, and nothing is asked again fast.
     *
     * @return list<array<string, mixed>>
     *
     * @throws TownPlanBusy
     * @throws TownPlanFailed
     */
    private function ask(int $layer, string $fields): array
    {
        $cool = Cache::get('dpt:cool');

        if (is_int($cool) && $cool > now()->getTimestamp()) {
            throw new TownPlanFailed('DPT asked to slow down, so it is not asked again until '.Carbon::createFromTimestamp($cool, 'Asia/Bangkok')->format('H:i').' (Bangkok time).');
        }

        if (! $this->turnTaken && ! Cache::add('dpt:turn', true, self::GAP)) {
            throw new TownPlanBusy(self::GAP);
        }

        $this->turnTaken = true;

        // The proxy takes the whole address after its "?", as the map sends it
        $url = self::PROXY.'?'.self::SERVICE."/{$layer}/query?geometry={$this->point}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields={$fields}&returnGeometry=false&f=json";

        try {
            $response = Http::timeout(30)->acceptJson()
                ->withHeaders(['Referer' => self::REFERER, 'User-Agent' => self::USER_AGENT])
                ->get($url);
        } catch (ConnectionException) {
            throw new TownPlanFailed('Could not reach DPT\'s map service.');
        }

        return self::features($response);
    }

    /**
     * @return list<array<string, mixed>>
     *
     * @throws TownPlanFailed
     */
    private static function features(Response $response): array
    {
        if ($response->status() === 429) {
            Cache::put('dpt:cool', now()->addSeconds(self::COOL)->getTimestamp(), self::COOL);

            throw new TownPlanFailed('DPT asked to slow down. It is left alone for 15 minutes; points already asked are still answered.');
        }

        $body = $response->json();
        $said = is_array($body) ? ($body['error']['message'] ?? null) : null;

        if (! $response->successful() || is_string($said) || ! is_array($body) || ! is_array($body['features'] ?? null)) {
            throw new TownPlanFailed('DPT\'s map service said: '.(is_string($said) ? $said : "nothing it could be read by ({$response->status()})."));
        }

        return array_values(array_filter(array_map(
            fn ($feature) => is_array($feature) && is_array($feature['attributes'] ?? null) ? $feature['attributes'] : null,
            $body['features'],
        )));
    }

    /**
     * The plan a zone is in, from the plans around the point: a city or
     * community plan's own name, or the province's.
     *
     * @param  list<array<string, mixed>>  $plans
     */
    private static function planName(array $plans, bool $city): ?string
    {
        $names = array_values(array_filter(array_map(fn (array $plan) => is_string($plan['NAME'] ?? null) ? trim($plan['NAME']) : null, $plans)));
        $provincial = fn (string $name) => str_starts_with($name, 'ผังเมืองรวมจังหวัด');

        return collect($names)->first(fn (string $name) => $provincial($name) !== $city) ?? $names[0] ?? null;
    }

    private static function most(mixed $value): int|float|null
    {
        return is_numeric($value) && $value > 0 ? $value + 0 : null;
    }
}
