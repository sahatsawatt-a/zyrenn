<?php

namespace App\Support\Maps;

/**
 * The way through some places by metro, over the networks Metro keeps near
 * them: what Directions (MetroController) and MCP's get-metro-route both ask.
 * A city not kept yet is fetched on the queue meanwhile ("fetching"): asked
 * again, it is there.
 */
final class MetroWay
{
    /** The most places one way goes through. */
    public const MOST_STOPS = 5;

    /**
     * "state" is ready (with the way, as MetroRouter::route gives it),
     * fetching, failed or none -- the last two with a "message".
     *
     * @param  list<array{lat: float, lng: float}>  $stops
     * @return array<string, mixed>
     */
    public static function through(array $stops): array
    {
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
                return ['state' => $near['state'], 'message' => $near['message'] ?? null];
            }
        }

        $route = $networks ? (new MetroRouter(array_values(array_filter($networks))))->route($stops) : null;

        if ($route === null) {
            return [
                'state' => 'none',
                'message' => $networks
                    ? __('No metro station within 2 km of every place.')
                    : __('No metro runs here.'),
            ];
        }

        return ['state' => 'ready', ...$route];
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
