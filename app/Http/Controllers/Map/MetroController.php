<?php

namespace App\Http\Controllers\Map;

use App\Http\Controllers\Controller;
use App\Support\Maps\Metro;
use App\Support\Maps\MetroWay;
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
     * The way through some places by metro: walks, rides and changes. Between
     * two, the others worth taking too, when asked for its "choices".
     */
    public function route(Request $request): JsonResponse
    {
        $data = $request->validate([
            'stops' => ['required', 'array', 'min:2', 'max:'.MetroWay::MOST_STOPS],
            'stops.*.lat' => ['required', 'numeric', 'between:-90,90'],
            'stops.*.lng' => ['required', 'numeric', 'between:-180,180'],
            'lines' => ['sometimes', 'array', 'max:10'],
            'lines.*' => ['string', 'max:20'],
            'choices' => ['sometimes', 'boolean'],
        ]);

        $stops = array_values(array_map(fn (array $stop) => ['lat' => (float) $stop['lat'], 'lng' => (float) $stop['lng']], $data['stops']));

        if (($data['choices'] ?? false) && count($stops) === 2) {
            return response()->json(MetroWay::choices($stops[0], $stops[1]));
        }

        return response()->json(MetroWay::through($stops, array_values($data['lines'] ?? [])));
    }
}
