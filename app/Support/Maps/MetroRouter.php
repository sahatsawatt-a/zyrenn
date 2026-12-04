<?php

namespace App\Support\Maps;

use SplPriorityQueue;

/**
 * The quickest way between two points by metro: walk to a station's entrance,
 * ride, change where it pays, and walk from an exit -- over the networks kept
 * by Metro, as MetroNetwork builds them.
 *
 * Times are estimated, not timetabled. A ride takes its share of the line's
 * end-to-end time where OpenStreetMap gives one (a stretch's share by its
 * length), and otherwise goes by distance. Boarding waits half a usual gap
 * between trains; a change adds the walk between platforms; walking goes at
 * 4.5 km/h along streets a quarter longer than the straight line.
 */
class MetroRouter
{
    /** Metres a minute on foot. */
    private const WALK = 75.0;

    /** Streets are longer than the straight line by about this much. */
    private const DETOUR = 1.25;

    /** From an entrance down to the platform, or up to an exit. */
    private const ENTER = 2.0;

    /** Waiting for a train: half a usual gap between them. */
    private const WAIT = 3.0;

    /** Walking from one line's platform to another's, in one station. */
    private const CHANGE = 3.0;

    /** Stations this far from either end are walked to, at most. */
    private const ACCESS = 2000.0;

    /** How many of the nearest stations each end tries. */
    private const NEAREST = 8;

    /** Two stations this close can be walked between to change. */
    private const TRANSFER = 350.0;

    /** Metres a minute by train, stops included, where the line gives no time. */
    private const RIDE = 550.0;

    /** A way to choose instead takes at most this many times the quickest, and this many minutes more. */
    private const SLOWER = 1.5;

    private const SLOWER_BY = 15;

    /** The most ways to choose between. */
    private const MOST_CHOICES = 4;

    /** How much worse a metre off the track is than one along it: too much to cut a corner. */
    private const OFF_TRACK = 3.0;

    /** @var array<string, array{name: string, local: string|null, lat: float, lng: float, network: string}> */
    private array $stations = [];

    /** @var list<array{line: array{id: string, label: string, colour: string}, towards: string, stops: list<string>, minutes: list<float>, shape: string}> */
    private array $routes = [];

    /** @var array<string, array<string, array{float, float}>> station => line => where its platform is */
    private array $platforms = [];

    /** @var array<string, list<list<array{float, float}>>> a line's track, by network and line */
    private array $shapes = [];

    /** @var array<string, array{points: list<array{float, float}>, next: array<int, list<array{int, float}>>, segments: list<array{int, int}>}> its track as a graph, made when first ridden */
    private array $tracks = [];

    /** @var array<string, list<array{int, int}>> station => [route, position] */
    private array $calls = [];

    /** @var array<string, list<array{station: string, ref: string|null, lat: float, lng: float}>> */
    private array $exits = [];

    /** @var array<string, list<array{string, float}>> station => nearby stations to walk to, with straight-line metres */
    private array $nearby = [];

    /**
     * @param  list<array<string, mixed>>  $networks  as MetroNetwork::build gives them
     */
    public function __construct(array $networks)
    {
        foreach ($networks as $network) {
            foreach ($network['stations'] as $station) {
                $this->stations[$station['id']] = [
                    'name' => $station['name'],
                    'local' => $station['local'] ?? null,
                    'lat' => (float) $station['lat'],
                    'lng' => (float) $station['lng'],
                    'network' => (string) $network['key'],
                ];

                foreach ($station['platforms'] ?? [] as [$line, $lng, $lat]) {
                    $this->platforms[$station['id']][(string) $line] = [(float) $lng, (float) $lat];
                }
            }

            foreach ($network['exits'] as $exit) {
                $this->exits[$exit['station']][] = $exit;
            }

            foreach ($network['lines'] as $line) {
                $this->addLine($line, $network['key'].'|'.$line['id']);
                $this->shapes[$network['key'].'|'.$line['id']] = $line['shape'] ?? [];
            }
        }

        $this->findNearby();
    }

    /**
     * The way from one point to the next, through each in turn.
     *
     * @param  list<array{lat: float, lng: float}>  $points
     * @return array{minutes: int, walk_minutes: int, legs: list<array<string, mixed>>}|null null when no metro is near enough
     */
    public function route(array $points): ?array
    {
        $legs = [];

        for ($i = 0; $i + 1 < count($points); $i++) {
            $leg = $this->between($points[$i], $points[$i + 1]);

            if ($leg === null) {
                return null;
            }

            $legs[] = $leg;
        }

        return [
            'minutes' => array_sum(array_column($legs, 'minutes')),
            'walk_minutes' => array_sum(array_column($legs, 'walk_minutes')),
            'legs' => $legs,
        ];
    }

    /**
     * The ways between two points worth choosing between, the quickest first:
     * from or to other stations near them, and by other lines. One of each
     * lines, and none much slower, or no better in any way than another.
     *
     * @param  array{lat: float, lng: float}  $from
     * @param  array{lat: float, lng: float}  $to
     * @return list<array<string, mixed>> legs, as route() has them
     */
    public function choices(array $from, array $to): array
    {
        $best = $this->between($from, $to);

        if ($best === null) {
            return [];
        }

        $found = [$best];

        foreach ($this->nearest($to) as $end) {
            $found[] = $this->between($from, $to, ends: [$end]);
        }

        foreach ($this->nearest($from) as $start) {
            $found[] = $this->between($from, $to, starts: [$start]);
        }

        foreach ($this->ridesOf($best) as $ride) {
            $found[] = $this->between($from, $to, without: $ride['line']['id']);
        }

        $found = self::worthIt(array_values(array_filter($found)));
        usort($found, fn (array $a, array $b) => [$a['minutes'], $a['changes']] <=> [$b['minutes'], $b['changes']]);
        $kept = [];

        foreach ($found as $leg) {
            $lines = implode('>', array_map(fn (array $ride) => $ride['line']['id'], $this->ridesOf($leg)));

            if (! isset($kept[$lines]) && ! array_any($kept, fn (array $other) => $this->noBetter($leg, $other))) {
                $kept[$lines] = $leg;
            }
        }

        return array_slice(array_values($kept), 0, self::MOST_CHOICES);
    }

    /**
     * The ways that aren't much slower than the quickest of them.
     *
     * @param  list<array<string, mixed>>  $legs
     * @return list<array<string, mixed>>
     */
    public static function worthIt(array $legs): array
    {
        if ($legs === []) {
            return [];
        }

        $best = min(array_map(fn (array $leg): int => $leg['minutes'], $legs));

        return array_values(array_filter($legs, fn (array $leg) => $leg['minutes'] <= min($best * self::SLOWER, $best + self::SLOWER_BY)));
    }

    /**
     * Whether a way is no better than a quicker one: more changes, or between
     * the same stations with as many and as much walking.
     *
     * @param  array<string, mixed>  $leg
     * @param  array<string, mixed>  $quicker
     */
    private function noBetter(array $leg, array $quicker): bool
    {
        $walked = fn (array $leg) => array_sum(array_column($leg['steps'], 'metres'));
        $stations = fn (array $leg) => [$leg['steps'][0]['station']['id'], $leg['steps'][count($leg['steps']) - 1]['station']['id']];

        return $leg['changes'] > $quicker['changes']
            || ($leg['changes'] === $quicker['changes'] && $stations($leg) === $stations($quicker) && $walked($leg) >= $walked($quicker));
    }

    /**
     * @param  array<string, mixed>  $leg
     * @return list<array<string, mixed>>
     */
    private function ridesOf(array $leg): array
    {
        return array_values(array_filter($leg['steps'], fn (array $step) => $step['kind'] === 'ride'));
    }

    /**
     * @param  array{lat: float, lng: float}  $from
     * @param  array{lat: float, lng: float}  $to
     * @param  list<array<string, mixed>>|null  $starts  the stations to get in at, of those nearest
     * @param  list<array<string, mixed>>|null  $ends  and to get out at
     * @param  string|null  $without  a line not to take
     * @return array<string, mixed>|null
     */
    private function between(array $from, array $to, ?array $starts = null, ?array $ends = null, ?string $without = null): ?array
    {
        $starts ??= $this->nearest($from);
        $ends ??= $this->nearest($to);
        $walkOnly = $this->walkMinutes(Geo::metres($from['lat'], $from['lng'], $to['lat'], $to['lng']));

        if ($starts === [] || $ends === []) {
            return null;
        }

        $endAt = [];

        foreach ($ends as $end) {
            $endAt[$end['station']] = $end;
        }

        // States: "in:S" in station S from the street, "off:S" just off a
        // train at S, "on:R:P" on route R at its Pth stop, and "end"
        $best = [];
        $came = [];
        $queue = new SplPriorityQueue;
        $queue->setExtractFlags(SplPriorityQueue::EXTR_DATA);
        $serial = PHP_INT_MAX;
        $push = function (string $state, float $cost, ?string $before, array $how) use (&$best, &$came, $queue, &$serial) {
            if ($cost < ($best[$state] ?? INF)) {
                $best[$state] = $cost;
                $came[$state] = [$before, $how];
                $queue->insert([$state, $cost], [-$cost, $serial--]);
            }
        };

        foreach ($starts as $start) {
            $push("in:{$start['station']}", $start['minutes'] + self::ENTER, null, ['walk' => $start]);
        }

        while (! $queue->isEmpty()) {
            [$state, $cost] = $queue->extract();

            if ($cost > ($best[$state] ?? INF)) {
                continue;
            }

            if ($state === 'end') {
                break;
            }

            [$kind, $rest] = explode(':', $state, 2);

            if ($kind === 'in' || $kind === 'off') {
                $station = $rest;

                foreach ($this->calls[$station] ?? [] as [$route, $position]) {
                    if ($position + 1 < count($this->routes[$route]['stops']) && $this->routes[$route]['line']['id'] !== $without) {
                        $push("on:{$route}:{$position}", $cost + self::WAIT + ($kind === 'off' ? self::CHANGE : 0), $state, ['board' => true]);
                    }
                }

                if ($kind === 'off') {
                    if (isset($endAt[$station])) {
                        $push('end', $cost + self::ENTER + $endAt[$station]['minutes'], $state, ['walk' => $endAt[$station]]);
                    }

                    foreach ($this->nearby[$station] ?? [] as [$other, $metres]) {
                        $push("in:{$other}", $cost + $this->walkMinutes($metres) + self::ENTER, $state, ['between' => $metres]);
                    }
                }

                continue;
            }

            [$route, $position] = array_map('intval', explode(':', $rest));
            $stops = $this->routes[$route]['stops'];
            $push("off:{$stops[$position]}", $cost, $state, ['alight' => true]);

            if ($position + 1 < count($stops)) {
                $push("on:{$route}:".($position + 1), $cost + $this->routes[$route]['minutes'][$position], $state, ['ride' => true]);
            }
        }

        if (! isset($best['end'])) {
            return null;
        }

        $path = [];

        for ($state = 'end'; $state !== null; $state = $came[$state][0]) {
            array_unshift($path, [$state, $came[$state][1], $best[$state]]);
        }

        return $this->describe($path, $from, $to, $walkOnly);
    }

    /**
     * The path found, as steps to take: walk, ride, change, ride, walk.
     *
     * @param  list<array{string, array<string, mixed>, float}>  $path
     * @param  array{lat: float, lng: float}  $from
     * @param  array{lat: float, lng: float}  $to
     * @return array<string, mixed>
     */
    private function describe(array $path, array $from, array $to, int $walkOnly): array
    {
        $steps = [];
        $ride = null;
        // Where the ride in hand has got to, its last platform, and the track it runs on
        $rideEnd = $platform = [0.0, 0.0];
        $rideShape = '';
        $last = 0.0;
        $changes = 0;

        foreach ($path as $at => [$state, $how, $cost]) {
            $spent = $cost - $last;
            $last = $cost;

            if (isset($how['walk'])) {
                $walk = $how['walk'];
                $first = $at === 0;
                $station = $this->stations[$walk['station']];
                $steps[] = [
                    'kind' => 'walk',
                    'minutes' => (int) round($walk['minutes']),
                    'metres' => (int) round($walk['metres']),
                    'station' => $this->named($walk['station']),
                    'exit' => $walk['exit'],
                    'to_station' => $first,
                    'line' => $first
                        ? [[$from['lng'], $from['lat']], $walk['at']]
                        : [$walk['at'], [$to['lng'], $to['lat']]],
                ];

                continue;
            }

            if (isset($how['between'])) {
                [, $was] = explode(':', $path[$at - 1][0], 2);
                [, $now] = explode(':', $state, 2);
                $changes++;
                $steps[] = [
                    'kind' => 'transfer',
                    'minutes' => (int) round($spent),
                    'metres' => (int) round($how['between'] * self::DETOUR),
                    'from' => $this->named($was),
                    'station' => $this->named($now),
                    'line' => [$this->point($was), $this->point($now)],
                ];

                continue;
            }

            if (isset($how['board'])) {
                [, $route, $position] = explode(':', $state);
                $route = (int) $route;
                $position = (int) $position;
                $stop = $this->routes[$route]['stops'][$position];

                $lineId = $this->routes[$route]['line']['id'];

                if ($steps !== [] && $steps[count($steps) - 1]['kind'] === 'ride') {
                    $changes++;
                    // From one line's platform to the other's
                    $steps[] = ['kind' => 'change', 'minutes' => (int) round($spent), 'station' => $this->named($stop), 'line' => [$steps[count($steps) - 1]['path'][count($steps[count($steps) - 1]['path']) - 1], $this->platform($stop, $lineId)]];
                }

                $ride = [
                    'kind' => 'ride',
                    'line' => $this->routes[$route]['line'],
                    'towards' => $this->routes[$route]['towards'],
                    'from' => $this->named($stop),
                    'to' => $this->named($stop),
                    'stops' => 0,
                    'minutes' => 0.0,
                    'path' => [$this->platform($stop, $lineId)],
                ];
                $rideEnd = $platform = $this->platform($stop, $lineId);
                $rideShape = $this->routes[$route]['shape'];
                $steps[] = &$ride;

                continue;
            }

            if (isset($how['ride']) && $ride !== null) {
                [, $route, $position] = explode(':', $state);
                $stop = $this->routes[(int) $route]['stops'][(int) $position];
                $ride['to'] = $this->named($stop);
                $ride['stops']++;
                $ride['minutes'] += $spent;
                // Along the track, on from where the last stop left it
                $platform = $this->platform($stop, $this->routes[(int) $route]['line']['id']);
                $way = $this->track($rideShape, $rideEnd, $platform);
                array_push($ride['path'], ...array_slice($way, 1));
                $rideEnd = $way[count($way) - 1];

                continue;
            }

            if (isset($how['alight'])) {
                // Off at the platform
                if ($ride !== null && $platform !== $rideEnd) {
                    $ride['path'][] = $platform;
                }

                unset($ride);
                $ride = null;
            }
        }

        unset($ride);

        foreach ($steps as $at => &$step) {
            if ($step['kind'] === 'ride') {
                $step['minutes'] = (int) max(1, round($step['minutes']));
            }

            // Walks drawn on to the platforms they lead to and from
            $before = $steps[$at - 1] ?? null;
            $after = $steps[$at + 1] ?? null;

            if ($step['kind'] === 'walk' && $step['to_station'] && ($after['kind'] ?? '') === 'ride') {
                $step['line'][] = $after['path'][0];
            } elseif ($step['kind'] === 'walk' && ($before['kind'] ?? '') === 'ride') {
                array_unshift($step['line'], $before['path'][count($before['path']) - 1]);
            } elseif ($step['kind'] === 'transfer' && ($before['kind'] ?? '') === 'ride' && ($after['kind'] ?? '') === 'ride') {
                $step['line'] = [$before['path'][count($before['path']) - 1], ...$step['line'], $after['path'][0]];
            }
        }
        unset($step);

        $minutes = (int) round($last);

        return [
            'minutes' => $minutes,
            'walk_minutes' => $walkOnly,
            'changes' => $changes,
            'steps' => $steps,
            'note' => $note = $this->note($steps),
            'ride_note' => mb_strlen($note) <= TripDocument::MAX_RIDE_NOTE ? $note : $this->shortNote($steps),
        ];
    }

    /**
     * The route where its whole note is longer than a trip's ride keeps: its
     * rides, and the exit -- "Line 13 to Wuning Road, Line 14 to Yuyuan
     * Garden; exit 7".
     *
     * @param  list<array<string, mixed>>  $steps
     */
    private function shortNote(array $steps): string
    {
        $rides = array_map(
            fn (array $step) => "{$step['line']['label']} to {$step['to']['name']}",
            array_filter($steps, fn (array $step) => $step['kind'] === 'ride'),
        );
        $out = $steps[count($steps) - 1];
        $exit = $out['kind'] === 'walk' && $out['exit'] ? "; exit {$out['exit']}" : '';

        return mb_substr(implode(', ', $rides).$exit, 0, TripDocument::MAX_RIDE_NOTE);
    }

    /**
     * The route in a line, as a trip's leg keeps it: "Line 13 towards
     * Zhangjiang Road, 6 stops; change at Wuning Road to Line 14, 3 stops;
     * exit 7".
     *
     * @param  list<array<string, mixed>>  $steps
     */
    private function note(array $steps): string
    {
        $parts = [];
        $first = true;

        foreach ($steps as $step) {
            if ($step['kind'] === 'ride') {
                $stops = $step['stops'].' '.($step['stops'] === 1 ? 'stop' : 'stops');
                $parts[] = $first
                    ? "{$step['line']['label']} from {$step['from']['name']} towards {$step['towards']}, {$stops}"
                    : "{$step['line']['label']} towards {$step['towards']}, {$stops}";
                $first = false;
            } elseif ($step['kind'] === 'change') {
                $parts[] = "change at {$step['station']['name']}";
            } elseif ($step['kind'] === 'transfer') {
                $parts[] = "walk to {$step['station']['name']}";
            } elseif ($step['kind'] === 'walk' && ! $step['to_station']) {
                $parts[] = "get off at {$step['station']['name']}".($step['exit'] ? ", exit {$step['exit']}" : '');
            }
        }

        // "change at X" joins the ride after it
        return preg_replace('/(change at [^;]+); /', '$1 to ', implode('; ', $parts)) ?? implode('; ', $parts);
    }

    /**
     * The stations nearest a point, each with the walk to its nearest
     * entrance and that entrance's number.
     *
     * @param  array{lat: float, lng: float}  $point
     * @return list<array{station: string, metres: float, minutes: int, exit: string|null, at: array{float, float}}>
     */
    private function nearest(array $point): array
    {
        $found = [];

        foreach ($this->stations as $id => $station) {
            if (! isset($this->calls[$id])) {
                continue;
            }

            $metres = Geo::metres($point['lat'], $point['lng'], $station['lat'], $station['lng']);

            if ($metres > self::ACCESS) {
                continue;
            }

            // To its nearest entrance, where the map has them, not its middle
            $exit = null;
            $at = [$station['lng'], $station['lat']];
            $entrance = INF;

            foreach ($this->exits[$id] ?? [] as $one) {
                $toExit = Geo::metres($point['lat'], $point['lng'], $one['lat'], $one['lng']);

                if ($toExit < $entrance) {
                    $entrance = $toExit;
                    $exit = $one['ref'];
                    $at = [$one['lng'], $one['lat']];
                }
            }

            // In and out by an entrance, where there are any
            if ($entrance < INF) {
                $metres = $entrance;
            }

            $found[] = ['station' => $id, 'metres' => $metres * self::DETOUR, 'minutes' => $this->walkMinutes($metres), 'exit' => $exit, 'at' => $at];
        }

        usort($found, fn (array $a, array $b) => $a['metres'] <=> $b['metres']);

        return array_slice($found, 0, self::NEAREST);
    }

    /** @param array<string, mixed> $line */
    private function addLine(array $line, string $shape): void
    {
        $about = ['id' => (string) $line['id'], 'label' => (string) $line['label'], 'colour' => (string) $line['colour']];
        $routes = $line['routes'];

        // A line mapped one way only runs both
        if (count($routes) === 1) {
            $back = array_reverse($routes[0]['stops']);
            $routes[] = ['towards' => $this->stations[$back[count($back) - 1]]['name'] ?? '', 'stops' => $back, 'minutes' => $routes[0]['minutes'] ?? null];
        }

        foreach ($routes as $route) {
            $stops = array_values(array_filter($route['stops'], fn (string $id) => isset($this->stations[$id])));

            if (count($stops) < 2) {
                continue;
            }

            $index = count($this->routes);
            $this->routes[] = [
                'line' => $about,
                'towards' => (string) $route['towards'],
                'stops' => $stops,
                'minutes' => $this->rideMinutes($stops, isset($route['minutes']) ? (float) $route['minutes'] : null),
                'shape' => $shape,
            ];

            foreach ($stops as $position => $station) {
                $this->calls[$station][] = [$index, $position];
            }
        }
    }

    /**
     * Each stretch's minutes: its share of the line's whole time by its
     * length, or by distance when the line gives none.
     *
     * @param  list<string>  $stops
     * @return list<float>
     */
    private function rideMinutes(array $stops, ?float $whole): array
    {
        $lengths = [];

        for ($i = 0; $i + 1 < count($stops); $i++) {
            $a = $this->stations[$stops[$i]];
            $b = $this->stations[$stops[$i + 1]];
            $lengths[] = Geo::metres($a['lat'], $a['lng'], $b['lat'], $b['lng']);
        }

        $total = array_sum($lengths);

        // A time given that would mean under 15 km/h or over 120 km/h is a slip
        $given = $whole !== null && $total > 0 && $total / $whole > 250 && $total / $whole < 2000;

        return array_map(
            fn (float $metres) => $given ? $whole * $metres / $total : 0.4 + $metres / self::RIDE,
            $lengths,
        );
    }

    /** Stations near enough to walk between, for a change between two lines or networks. */
    private function findNearby(): void
    {
        $ids = array_keys($this->calls);

        foreach ($ids as $i => $a) {
            for ($j = $i + 1; $j < count($ids); $j++) {
                $b = $ids[$j];
                $one = $this->stations[$a];
                $two = $this->stations[$b];

                if (abs($one['lat'] - $two['lat']) > 0.004) {
                    continue;
                }

                $metres = Geo::metres($one['lat'], $one['lng'], $two['lat'], $two['lng']);

                if ($metres * self::DETOUR <= self::TRANSFER) {
                    $this->nearby[$a][] = [$b, $metres];
                    $this->nearby[$b][] = [$a, $metres];
                }
            }
        }
    }

    private function walkMinutes(float $metres): int
    {
        return (int) ceil($metres * self::DETOUR / self::WALK);
    }

    /** @return array{id: string, name: string, local: string|null} */
    private function named(string $station): array
    {
        return ['id' => $station, 'name' => $this->stations[$station]['name'], 'local' => $this->stations[$station]['local']];
    }

    /**
     * Where a line stops at a station: its platform, or the station's point.
     *
     * @return array{float, float}
     */
    private function platform(string $station, string $line): array
    {
        return $this->platforms[$station][$line] ?? $this->point($station);
    }

    /**
     * The way along a line's track from one point to another. A line mostly
     * has a track for each way its trains go, side by side and seldom joined,
     * so a point is put on every stretch near it, and the shortest way between
     * any two is taken: both ends then are on one track. Ends on the track;
     * straight across when there is none near, or a gap in it.
     *
     * @param  array{float, float}  $from
     * @param  array{float, float}  $to
     * @return list<array{float, float}>
     */
    private function track(string $shape, array $from, array $to): array
    {
        $graph = $this->tracks[$shape] ??= $this->graphOf($this->shapes[$shape] ?? []);
        $starts = $this->snap($graph, $from);
        $ends = $this->snap($graph, $to);
        $points = $graph['points'];
        $length = fn (array $p, array $q) => hypot(($p[0] - $q[0]) * cos(deg2rad($p[1])), $p[1] - $q[1]);

        // Dijkstra from the first point: -1 is it, -2 the last, and what is
        // between is the track's. Each edge: where to, its cost, and the
        // points it goes by
        $first = [];
        $last = [];

        foreach ($starts as $n => [$on, $off]) {
            foreach ($graph['segments'][$n] as $end) {
                $first[] = [$end, $off * self::OFF_TRACK + $length($on, $points[$end]), [$on]];
            }

            // Both on one stretch
            if (isset($ends[$n])) {
                [$there, $offThere] = $ends[$n];
                $first[] = [-2, ($off + $offThere) * self::OFF_TRACK + $length($on, $there), [$on, $there]];
            }
        }

        foreach ($ends as $n => [$on, $off]) {
            foreach ($graph['segments'][$n] as $end) {
                $last[$end][] = [-2, $off * self::OFF_TRACK + $length($points[$end], $on), [$on]];
            }
        }

        $best = [-1 => 0.0];
        $came = [];
        $queue = new SplPriorityQueue;
        $queue->setExtractFlags(SplPriorityQueue::EXTR_DATA);
        $queue->insert(-1, 0.0);

        while (! $queue->isEmpty()) {
            $node = $queue->extract();

            if ($node === -2) {
                break;
            }

            $edges = $node === -1 ? $first : [...$graph['next'][$node] ?? [], ...$last[$node] ?? []];

            foreach ($edges as $edge) {
                $cost = $best[$node] + $edge[1];

                if ($cost < ($best[$edge[0]] ?? INF)) {
                    $best[$edge[0]] = $cost;
                    $came[$edge[0]] = [$node, $edge[2] ?? []];
                    $queue->insert($edge[0], -$cost);
                }
            }
        }

        if (! isset($came[-2])) {
            return [$from, $to];
        }

        $way = [];

        for ($node = -2; $node !== -1; $node = $came[$node][0]) {
            array_unshift($way, ...$came[$node][1], ...($node === -2 ? [] : [$points[$node]]));
        }

        // Gone on from a stop, the first of them is where one already is
        return $way[0] === $from ? $way : [$from, ...$way];
    }

    /**
     * A line's track as points joined where they meet, its ways end to end.
     *
     * @param  list<list<array{float, float}>>  $shape
     * @return array{points: list<array{float, float}>, next: array<int, list<array{int, float}>>, segments: list<array{int, int}>}
     */
    private function graphOf(array $shape): array
    {
        $index = [];
        $points = [];
        $next = [];
        $segments = [];
        $id = function (array $point) use (&$index, &$points): int {
            $key = round($point[0], 5).','.round($point[1], 5);

            if (! isset($index[$key])) {
                $index[$key] = count($points);
                $points[] = [(float) $point[0], (float) $point[1]];
            }

            return $index[$key];
        };

        foreach ($shape as $way) {
            for ($n = 0; $n + 1 < count($way); $n++) {
                $p = $id($way[$n]);
                $q = $id($way[$n + 1]);

                if ($p === $q) {
                    continue;
                }

                $length = hypot(($points[$p][0] - $points[$q][0]) * cos(deg2rad($points[$p][1])), $points[$p][1] - $points[$q][1]);
                $next[$p][] = [$q, $length];
                $next[$q][] = [$p, $length];
                $segments[] = [$p, $q];
            }
        }

        return ['points' => $points, 'next' => $next, 'segments' => $segments];
    }

    /**
     * The stretches of track within 150 m of a point, each with the point put
     * on it and how far off that is, in degrees of latitude.
     *
     * @param  array{points: list<array{float, float}>, next: array<int, list<array{int, float}>>, segments: list<array{int, int}>}  $graph
     * @param  array{float, float}  $point
     * @return array<int, array{array{float, float}, float}>
     */
    private function snap(array $graph, array $point): array
    {
        $scale = cos(deg2rad($point[1]));
        $near = [];

        foreach ($graph['segments'] as $n => [$p, $q]) {
            [$ax, $ay] = $graph['points'][$p];
            [$bx, $by] = $graph['points'][$q];
            $dx = ($bx - $ax) * $scale;
            $dy = $by - $ay;
            $length = $dx * $dx + $dy * $dy;
            $t = $length > 0 ? max(0.0, min(1.0, ((($point[0] - $ax) * $scale) * $dx + ($point[1] - $ay) * $dy) / $length)) : 0.0;
            $on = [$ax + $t * ($bx - $ax), $ay + $t * $dy];
            $off = hypot(($point[0] - $on[0]) * $scale, $point[1] - $on[1]);

            // About 150 m
            if ($off < 0.00135) {
                $near[$n] = [[round($on[0], 6), round($on[1], 6)], $off];
            }
        }

        return $near;
    }

    /** @return array{float, float} */
    private function point(string $station): array
    {
        return [$this->stations[$station]['lng'], $this->stations[$station]['lat']];
    }
}
