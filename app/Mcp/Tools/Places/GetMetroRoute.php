<?php

namespace App\Mcp\Tools\Places;

use App\Mcp\Tools\UserTool;
use App\Support\Maps\MetroWay;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Sleep;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
The quickest way by metro from one place to the next, as the map's Directions finds it on
OpenStreetMap: a "leg" between each two places, with its steps -- the walk to a station, each ride (its
line, towards where, from and to, how many stops), each change, and the exit to leave by. search-places
finds a place's "lat" and "lng". Minutes are estimates, not a timetable: first and last trains and
fares aren't known, so say so when it matters. "on_foot" is the minutes walking the whole way would
take. Between just two places, "other_ways" are the routes worth taking instead -- by other lines
or to another station near -- slower by little or with less walking. To keep a leg on a trip, give its "minutes" and "ride_note" to update-trip's "set_rides", "mode":
"metro". A city asked about for the first time takes up to a minute to fetch: "state" is then
"fetching", and asking again gets it.
TEXT)]
class GetMetroRoute extends UserTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'places' => $schema->array()->min(2)->max(MetroWay::MOST_STOPS)->items($schema->object([
                'lat' => $schema->number()->min(-90)->max(90)->required(),
                'lng' => $schema->number()->min(-180)->max(180)->required(),
            ]))->description('From the first, through each in turn, to the last.')->required(),
            'wait' => $schema->integer()->min(0)->max(120)->default(60)->description('Seconds to wait for a city fetched for the first time.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $this->targetUser($request);
        $validated = $request->validate([
            'places' => ['required', 'array', 'min:2', 'max:'.MetroWay::MOST_STOPS],
            'places.*.lat' => ['required', 'numeric', 'between:-90,90'],
            'places.*.lng' => ['required', 'numeric', 'between:-180,180'],
            'wait' => ['nullable', 'integer', 'min:0', 'max:120'],
        ]);

        $places = array_values(array_map(fn (array $place) => ['lat' => (float) $place['lat'], 'lng' => (float) $place['lng']], $validated['places']));
        $until = now()->addSeconds($validated['wait'] ?? 60);
        // Between two places, with the others there are
        $ask = fn () => count($places) === 2 ? MetroWay::choices($places[0], $places[1]) : MetroWay::through($places);
        $way = $ask();

        while ($way['state'] === 'fetching' && now()->lt($until)) {
            Sleep::for(2)->seconds();
            $way = $ask();
        }

        return match ($way['state']) {
            'ready' => Response::structured([
                'state' => 'ready',
                'minutes' => $way['minutes'],
                'legs' => array_map(self::leg(...), $way['legs']),
                ...(count($way['choices'] ?? []) > 1 ? ['other_ways' => array_map(self::leg(...), array_slice($way['choices'], 1))] : []),
            ]),
            'fetching' => Response::structured(['state' => 'fetching', 'message' => 'This city\'s metro is still being fetched. Ask again in a moment.']),
            default => Response::error((string) ($way['message'] ?? 'The metro couldn\'t be looked up just now.')),
        };
    }

    /**
     * A leg in words: without the lines the map draws.
     *
     * @param  array<string, mixed>  $leg
     * @return array<string, mixed>
     */
    private static function leg(array $leg): array
    {
        return [
            'minutes' => $leg['minutes'],
            'on_foot' => $leg['walk_minutes'],
            'changes' => $leg['changes'],
            'ride_note' => $leg['ride_note'],
            'steps' => array_map(self::step(...), $leg['steps']),
        ];
    }

    /**
     * @param  array<string, mixed>  $step
     * @return array<string, mixed>
     */
    private static function step(array $step): array
    {
        return array_filter([
            'kind' => $step['kind'],
            ...match ($step['kind']) {
                'ride' => [
                    'line' => $step['line']['label'],
                    'towards' => $step['towards'],
                    'from' => self::station($step['from']),
                    'to' => self::station($step['to']),
                    'stops' => $step['stops'],
                ],
                'walk' => [
                    $step['to_station'] ? 'to' : 'from' => self::station($step['station']),
                    $step['to_station'] ? 'entrance' : 'exit' => $step['exit'],
                    'metres' => $step['metres'],
                ],
                'transfer' => [
                    'from' => self::station($step['from']),
                    'to' => self::station($step['station']),
                    'metres' => $step['metres'],
                ],
                default => ['at' => self::station($step['station'])],
            },
            'minutes' => $step['minutes'],
        ], fn ($value) => $value !== null);
    }

    /**
     * Its name, and as its signs there have it.
     *
     * @param  array{name: string, local: string|null}  $station
     */
    private static function station(array $station): string
    {
        return $station['local'] === null || $station['local'] === $station['name']
            ? $station['name']
            : "{$station['name']} ({$station['local']})";
    }
}
