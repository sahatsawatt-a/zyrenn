<?php

namespace App\Support\Maps;

/**
 * The walks of a way by metro -- to a station, from its exit, between two
 * stations -- taken along the streets. MetroRouter knows no streets: it
 * chooses its stations by straight lines a quarter longer, and draws those.
 * Here each is asked of the walking router, its line, length and minutes the
 * real ones. One it has no good answer for stays as it was.
 */
final class MetroWalks
{
    /** Shorter than this, a straight line is as good, in metres. */
    private const WORTH_ASKING = 60;

    /** A way this many times longer than reckoned went round something that isn't there. */
    private const TOO_LONG = 3;

    /** Walking the whole way is asked about when the metro saves no more than this over a straight line, in minutes. */
    private const NEAR_AS_QUICK = 15;

    /** The metro's answer doesn't wait long for its walks, in seconds. */
    private const TIMEOUT = 6;

    /**
     * @param  array<string, mixed>  $route  as MetroRouter::route gives it
     * @return array<string, mixed>
     */
    public static function along(array $route): array
    {
        $jobs = [];

        foreach ($route['legs'] as $l => $leg) {
            foreach ($leg['steps'] as $s => $step) {
                if (! in_array($step['kind'], ['walk', 'transfer'], true)) {
                    continue;
                }

                // Its part on the streets; the rest of it is inside the station
                $at = self::streetAt($step);
                $route['legs'][$l]['steps'][$s]['street'] = [$at, $at + 1];

                if ($step['metres'] >= self::WORTH_ASKING) {
                    $jobs["{$l}:{$s}"] = self::walk($step['line'][$at], $step['line'][$at + 1]);
                }
            }

            // On foot the whole way, where that may be as quick: a straight
            // line crosses rivers
            $ends = [$leg['steps'][0] ?? null, $leg['steps'][count($leg['steps']) - 1] ?? null];

            if ($leg['walk_minutes'] <= $leg['minutes'] + self::NEAR_AS_QUICK && isset($ends[0]['line'], $ends[1]['line'])) {
                $jobs["{$l}:all"] = self::walk($ends[0]['line'][0], $ends[1]['line'][count($ends[1]['line']) - 1]);
            }
        }

        // Ways side by side begin with the same walk: asked once
        $asked = [];

        foreach ($jobs as $job) {
            $asked[sha1((string) json_encode($job))] = $job;
        }

        $walks = $asked === [] ? [] : Valhalla::routes($asked, self::TIMEOUT);

        foreach ($jobs as $name => $job) {
            $walk = $walks[sha1((string) json_encode($job))];
            [$l, $s] = explode(':', $name);
            $l = (int) $l;

            if (isset($walk['error']) || count($walk['line']) < 2) {
                continue;
            }

            $minutes = max(1, (int) round($walk['seconds'] / 60));

            if ($s === 'all') {
                $route['walk_minutes'] += $minutes - $route['legs'][$l]['walk_minutes'];
                $route['legs'][$l]['walk_minutes'] = $minutes;

                continue;
            }

            $step = $route['legs'][$l]['steps'][(int) $s];

            if ($walk['km'] * 1000 > $step['metres'] * self::TOO_LONG + 100) {
                continue;
            }

            // From the exit itself to the place itself, along the streets between
            [$at] = $step['street'];
            $more = $minutes - $step['minutes'];

            $route['legs'][$l]['steps'][(int) $s] = [
                ...$step,
                'line' => [...array_slice($step['line'], 0, $at + 1), ...$walk['line'], ...array_slice($step['line'], $at + 1)],
                'street' => [$at, $at + count($walk['line']) + 1],
                'metres' => (int) round($walk['km'] * 1000),
                'minutes' => $minutes,
            ];
            $route['legs'][$l]['minutes'] += $more;
            $route['minutes'] += $more;
        }

        return $route;
    }

    /**
     * @param  array{float, float}  $from
     * @param  array{float, float}  $to
     * @return array{stops: list<array{lat: float, lng: float}>, costing: string}
     */
    private static function walk(array $from, array $to): array
    {
        return ['stops' => [['lat' => (float) $from[1], 'lng' => (float) $from[0]], ['lat' => (float) $to[1], 'lng' => (float) $to[0]]], 'costing' => 'pedestrian'];
    }

    /**
     * Where in a walk's line its part on the streets begins: the rest is
     * inside the station, from the exit to the platform.
     *
     * @param  array<string, mixed>  $step
     */
    private static function streetAt(array $step): int
    {
        return match (true) {
            $step['kind'] === 'transfer' => count($step['line']) > 2 ? 1 : 0,
            $step['to_station'] => 0,
            default => count($step['line']) - 2,
        };
    }
}
