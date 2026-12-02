<?php

namespace App\Http\Controllers\Map;

use App\Http\Controllers\Controller;
use App\Support\Maps\Metro;
use App\Support\Maps\MetroRouter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The metro for the map: which networks run where it is looking, a network
 * whole to draw, and the way between places by metro. A network not kept yet
 * is fetched on the queue; until then the answer is "fetching", and the page
 * asks again.
 */
class MetroController extends Controller
{
    /**
     * The networks around a point, by id and name.
     */
    public function near(Request $request): JsonResponse
    {
        $data = $request->validate([
            'lat' => ['required', 'numeric', 'between:-90,90'],
            'lng' => ['required', 'numeric', 'between:-180,180'],
        ]);

        return response()->json(Metro::near((float) $data['lat'], (float) $data['lng']));
    }

    /**
     * A network whole: lines, their track and colours, stations and exits.
     */
    public function network(string $id): JsonResponse
    {
        $network = Metro::network($id);

        abort_if($network === null, 404);

        // Asked for by its version (?v=), so a copy kept is never out of date:
        // a browser may keep it a week; without one, it asks again each time
        $versioned = request()->query('v') === Metro::version($id);

        return response()->json($network)
            ->setPublic()
            ->setMaxAge($versioned ? 604800 : 0)
            ->setEtag(sha1((string) ($network['fetched_at'] ?? '')));
    }

    /**
     * The way through some places by metro: walks, rides and changes.
     */
    public function route(Request $request): JsonResponse
    {
        $data = $request->validate([
            'stops' => ['required', 'array', 'min:2', 'max:5'],
            'stops.*.lat' => ['required', 'numeric', 'between:-90,90'],
            'stops.*.lng' => ['required', 'numeric', 'between:-180,180'],
        ]);

        $stops = array_values(array_map(fn (array $stop) => ['lat' => (float) $stop['lat'], 'lng' => (float) $stop['lng']], $data['stops']));
        $networks = [];
        $waiting = [];

        foreach ($stops as $stop) {
            $near = Metro::near($stop['lat'], $stop['lng']);

            foreach ($near['networks'] as $network) {
                $networks[$network['id']] ??= Metro::network($network['id']);
            }

            if ($near['state'] === 'fetching' || $near['state'] === 'failed') {
                $waiting[] = [$stop, $near];
            }
        }

        // A place whose own patch of the map isn't known yet needn't wait for
        // it when a network already kept for another runs by it
        foreach ($waiting as [$stop, $near]) {
            if (! self::covered($stop, array_filter($networks))) {
                return response()->json(['state' => $near['state'], 'message' => $near['message'] ?? null]);
            }
        }

        $route = $networks ? (new MetroRouter(array_values(array_filter($networks))))->route($stops) : null;

        if ($route === null) {
            return response()->json([
                'state' => 'none',
                'message' => $networks
                    ? __('No metro station within 2 km of every place.')
                    : __('No metro runs here.'),
            ]);
        }

        return response()->json(['state' => 'ready', ...$route]);
    }

    /**
     * Whether a place is inside a network's stations' box, or close to it.
     *
     * @param  array{lat: float, lng: float}  $stop
     * @param  array<string, array<string, mixed>>  $networks
     */
    private static function covered(array $stop, array $networks): bool
    {
        foreach ($networks as $network) {
            [$west, $south, $east, $north] = $network['bbox'];

            // About 2 km, as far as a station is walked to
            if ($stop['lng'] > $west - 0.02 && $stop['lng'] < $east + 0.02 && $stop['lat'] > $south - 0.02 && $stop['lat'] < $north + 0.02) {
                return true;
            }
        }

        return false;
    }
}
