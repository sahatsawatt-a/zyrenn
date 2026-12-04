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
     * "state" is ready (with the way, as MetroRouter::route gives it, its walks along the streets),
     * fetching, failed or none -- the last two with a "message".
     *
     * @param  list<array{lat: float, lng: float}>  $stops
     * @param  list<string>  $lines  the lines to keep to, by number, when some go that way: those a trip's leg says it takes
     * @return array<string, mixed>
     */
    public static function through(array $stops, array $lines = []): array
    {
        [$networks, $waiting] = self::networks($stops);

        if ($waiting !== null) {
            return $waiting;
        }

        $route = $lines !== [] ? (new MetroRouter(self::only($networks, $lines)))->route($stops) : null;
        $route ??= $networks !== [] ? (new MetroRouter($networks))->route($stops) : null;

        return $route === null ? self::none($networks) : ['state' => 'ready', ...MetroWalks::along($route)];
    }

    /**
     * The same between two places, with the other ways worth taking as
     * "choices": legs, the quickest first, which is the way itself.
     *
     * @param  array{lat: float, lng: float}  $from
     * @param  array{lat: float, lng: float}  $to
     * @return array<string, mixed>
     */
    public static function choices(array $from, array $to): array
    {
        [$networks, $waiting] = self::networks([$from, $to]);

        if ($waiting !== null) {
            return $waiting;
        }

        $legs = $networks !== [] ? (new MetroRouter($networks))->choices($from, $to) : [];

        if ($legs === []) {
            return self::none($networks);
        }

        // Along the streets, another may be the quickest, or one too slow now
        $legs = MetroRouter::worthIt(MetroWalks::along(['minutes' => 0, 'walk_minutes' => 0, 'legs' => $legs])['legs']);
        usort($legs, fn (array $a, array $b) => $a['minutes'] <=> $b['minutes']);

        return [
            'state' => 'ready',
            'minutes' => $legs[0]['minutes'],
            'walk_minutes' => $legs[0]['walk_minutes'],
            'legs' => [$legs[0]],
            'choices' => $legs,
        ];
    }

    /**
     * The networks kept near some places, and the answer to give instead
     * while one of them waits for its own.
     *
     * @param  list<array{lat: float, lng: float}>  $stops
     * @return array{list<array<string, mixed>>, array<string, mixed>|null}
     */
    private static function networks(array $stops): array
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
                return [[], ['state' => $near['state'], 'message' => $near['message'] ?? null]];
            }
        }

        return [array_values(array_filter($networks)), null];
    }

    /**
     * @param  list<array<string, mixed>>  $networks
     * @return array{state: string, message: string}
     */
    private static function none(array $networks): array
    {
        return [
            'state' => 'none',
            'message' => $networks
                ? __('No metro station within 2 km of every place.')
                : __('No metro runs here.'),
        ];
    }

    /**
     * The networks with only these lines on them.
     *
     * @param  list<array<string, mixed>>  $networks
     * @param  list<string>  $lines
     * @return list<array<string, mixed>>
     */
    private static function only(array $networks, array $lines): array
    {
        return array_map(fn (array $network) => [
            ...$network,
            'lines' => array_values(array_filter($network['lines'], fn (array $line) => in_array((string) $line['id'], $lines, true))),
        ], $networks);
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
