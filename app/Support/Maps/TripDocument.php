<?php

namespace App\Support\Maps;

/**
 * What a trip's document may hold, and the one place that makes it so.
 *
 * The page writes it, and so does MCP; either may send something odd -- a
 * stale shape, a stray key, a number as text, a list of a thousand stops.
 * Whatever comes in leaves here in the shape the page reads, with every
 * string, number and list held to a size a trip could really need:
 *
 *     startDate   YYYY-MM-DD, the first day
 *     currency    what costs are shown in, "¥"
 *     budget      what the whole trip may cost, in that currency; null for none
 *     fromHotel   whether days start and end at the hotel
 *     avoid       what its routes keep off: tolls, highways, ferries (Valhalla::AVOIDS)
 *     arrival     {airport, at, clearMinutes, restMinutes}
 *     departure   {airport, at, earlyMinutes}
 *     stays       [{id, place, checkIn, checkOut, cost}] -- cost for the whole stay
 *     days        [{id, mode, start, stops: [stop], legs: {from>to: leg}}]
 *
 * A place (a stop, a hotel, an airport) is {id, name, address, kind, lat,
 * lng, minutes, cost, note}, with `hours` once looked up, `rest` for a
 * rest ("here" or "hotel"), `at` when it is set for a time ("HH:MM") and `until` when that is the start of a while, and `placeRef` when it is one of the owner's
 * saved places -- the rest of it then a copy of that place (PlaceRefs). Times are local, YYYY-MM-DDTHH:MM or HH:MM.
 */
class TripDocument
{
    public const MAX_DAYS = 60;

    public const MAX_STOPS = 40;

    public const MAX_STAYS = 30;

    public const MAX_LEGS = 80;

    public const TRAVEL_MODES = ['pedestrian', 'auto', 'bicycle'];

    public const LEG_MODES = ['metro', 'bus', 'taxi', 'train', 'walk', 'cycle', 'other'];

    /** The most other ways a ride keeps to go back to. */
    public const MAX_OTHER_WAYS = 10;

    /** The longest note a ride typed in by hand keeps, in letters. */
    public const MAX_RIDE_NOTE = 200;

    private const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

    /**
     * The document in its known shape.
     *
     * @return array<string, mixed>
     */
    public static function normalize(mixed $content): array
    {
        $doc = is_array($content) ? $content : [];

        return [
            'startDate' => self::date($doc['startDate'] ?? null) ?? now()->toDateString(),
            'currency' => self::text($doc['currency'] ?? '', 8),
            // Other currencies costs are in, each with what one of it is in the trip's own
            'rates' => self::listOf($doc['rates'] ?? [], 10, function (array $one) {
                $currency = self::text($one['currency'] ?? '', 8);
                $rate = self::number($one['rate'] ?? null, 0.000001, 1000000);

                return $currency === '' || $rate === null ? null : ['currency' => $currency, 'rate' => $rate];
            }),
            // What the whole trip may cost, in its own currency: none, or above nothing
            'budget' => self::number($doc['budget'] ?? null, 0.01, 1e9),
            'fromHotel' => (bool) ($doc['fromHotel'] ?? true),
            // Only what a route can keep off, each once, in one order
            'avoid' => array_values(array_intersect(Valhalla::AVOIDS, array_filter(is_array($doc['avoid'] ?? null) ? $doc['avoid'] : [], 'is_string'))),
            'arrival' => [
                'airport' => self::place($doc['arrival']['airport'] ?? null),
                'at' => self::moment($doc['arrival']['at'] ?? null),
                'clearMinutes' => self::minutes($doc['arrival']['clearMinutes'] ?? 60),
                'restMinutes' => self::minutes($doc['arrival']['restMinutes'] ?? 0),
            ],
            'departure' => [
                'airport' => self::place($doc['departure']['airport'] ?? null),
                'at' => self::moment($doc['departure']['at'] ?? null),
                'earlyMinutes' => self::minutes($doc['departure']['earlyMinutes'] ?? 180),
            ],
            'stays' => self::inOrderOfStay(self::listOf($doc['stays'] ?? [], self::MAX_STAYS, function (array $stay) {
                $place = self::place($stay['place'] ?? null);

                return $place === null ? null : [
                    'id' => self::id($stay['id'] ?? null),
                    'place' => $place,
                    'checkIn' => self::moment($stay['checkIn'] ?? null),
                    'checkOut' => self::moment($stay['checkOut'] ?? null),
                    'cost' => self::money($stay['cost'] ?? 0),
                ];
            })),
            // A trip always has a day to plan in
            'days' => self::listOf($doc['days'] ?? [], self::MAX_DAYS, fn (array $day) => self::day($day))
                ?: [self::day([])],
        ];
    }

    /**
     * Hotels in the order they are stayed in, as the trip page keeps them --
     * whoever added them, in whatever order -- so the first is always the
     * first: formulas name a stay by its place. One with no check-in yet
     * goes last.
     *
     * @param  list<array<string, mixed>>  $stays
     * @return list<array<string, mixed>>
     */
    private static function inOrderOfStay(array $stays): array
    {
        // usort is stable: stays checking in together keep the order given
        usort($stays, fn (array $a, array $b) => [$a['checkIn'] === '', $a['checkIn']] <=> [$b['checkIn'] === '', $b['checkIn']]);

        return $stays;
    }

    /**
     * What a trip comes to: the one reckoning that get-trip, the trip page's
     * header and formulas all read, so they never disagree.
     *
     * A day costs its stops plus the rides typed in by hand along its route
     * (as the page counts them: a ride left over from a route since changed
     * is not on it); a hotel costs what its stay does, once.
     *
     * @param  array<string, mixed>  $doc  as normalize leaves it
     * @return array{
     *     currency: string,
     *     start_date: string,
     *     end_date: string,
     *     day_count: int,
     *     nights: int,
     *     stops_cost: float,
     *     rides_cost: float,
     *     stays_cost: float,
     *     total_cost: float,
     *     days: list<array{day: int, id: string, date: string, stops: int, cost: float}>,
     *     stays: list<array{id: string, name: string, nights: int, cost: float}>,
     * }
     */
    public static function totals(array $doc): array
    {
        $days = [];
        $stopsCost = $ridesCost = 0.0;

        foreach (array_values($doc['days']) as $index => $day) {
            // Each stop's cost in the trip's own currency, at the rate kept for its own
            $stops = round(array_sum(array_map(fn (array $stop) => (float) ($stop['cost'] ?? 0) * self::rateOf($doc, $stop['currency'] ?? null), $day['stops'])), 2);
            $legs = (array) $day['legs'];
            $ids = array_column(TripParts::route($doc, $index), 'id');
            $rides = 0.0;

            foreach (array_slice($ids, 1) as $at => $to) {
                $rides += (float) ($legs["{$ids[$at]}>{$to}"]['cost'] ?? 0);
            }

            $stopsCost += $stops;
            $ridesCost += $rides;
            $days[] = [
                'day' => $index + 1,
                'id' => $day['id'],
                'date' => TripParts::dateOf($doc, $index),
                'stops' => count(array_filter($day['stops'], fn (array $stop) => ! isset($stop['rest']))),
                'cost' => round($stops + $rides, 2),
            ];
        }

        $stays = array_map(fn (array $stay) => [
            'id' => $stay['id'],
            'name' => $stay['place']['name'],
            'nights' => self::nights($stay),
            'cost' => (float) ($stay['cost'] ?? 0),
        ], array_values($doc['stays']));
        $staysCost = round(array_sum(array_column($stays, 'cost')), 2);

        return [
            'currency' => $doc['currency'],
            'start_date' => $doc['startDate'],
            'end_date' => TripParts::dateOf($doc, max(0, count($days) - 1)),
            'day_count' => count($days),
            'nights' => array_sum(array_column($stays, 'nights')),
            'stops_cost' => round($stopsCost, 2),
            'rides_cost' => round($ridesCost, 2),
            'stays_cost' => $staysCost,
            'total_cost' => round($stopsCost + $ridesCost + $staysCost, 2),
            'days' => $days,
            'stays' => $stays,
        ];
    }

    /**
     * Nights a stay books: check-in day to check-out day.
     *
     * @param  array<string, mixed>  $stay
     */
    private static function nights(array $stay): int
    {
        $in = substr((string) $stay['checkIn'], 0, 10);
        $out = substr((string) $stay['checkOut'], 0, 10);

        return $in !== '' && $out !== '' ? max(0, (int) round((strtotime("{$out} 12:00 UTC") - strtotime("{$in} 12:00 UTC")) / 86400)) : 0;
    }

    /**
     * Every place a trip names -- stops, hotels, airports -- and the notes on
     * them, as one searchable string.
     *
     * @param  array<string, mixed>  $doc
     */
    public static function writtenText(array $doc): string
    {
        $places = [
            $doc['arrival']['airport'] ?? null,
            $doc['departure']['airport'] ?? null,
            ...array_column($doc['stays'] ?? [], 'place'),
            ...array_merge(...array_map(fn ($day) => $day['stops'] ?? [], $doc['days'] ?? [[]])),
        ];

        $words = [];

        foreach ($places as $place) {
            if (! is_array($place) || ($place['rest'] ?? null) === 'here') {
                continue;
            }

            $words[] = trim(($place['name'] ?? '').' '.($place['note'] ?? ''));
        }

        return implode(' · ', array_unique(array_filter($words)));
    }

    /**
     * @param  array<string, mixed>  $day
     * @return array<string, mixed>
     */
    private static function day(array $day): array
    {
        $legs = [];

        foreach (array_slice(is_array($day['legs'] ?? null) ? $day['legs'] : [], 0, self::MAX_LEGS, true) as $key => $leg) {
            // A leg is named by the two places it joins: "fromId>toId"
            if (! is_string($key) || ! preg_match('/^[\w-]{1,32}>[\w-]{1,32}$/', $key) || ! is_array($leg)) {
                continue;
            }

            $way = self::way($leg);
            // The other ways there, as typed in: kept to go back to, one of
            // each -- by metro, one of each route
            $others = [];

            foreach (self::listOf($leg['others'] ?? [], self::MAX_OTHER_WAYS, fn (array $other) => self::way($other)) as $other) {
                $others[self::wayName($other)] = $other;
            }

            unset($others[self::wayName($way)]);
            $legs[$key] = [...$way, ...($others === [] ? [] : ['others' => array_values($others)])];
        }

        return [
            'id' => self::id($day['id'] ?? null),
            'mode' => in_array($day['mode'] ?? null, self::TRAVEL_MODES, true) ? $day['mode'] : 'pedestrian',
            'start' => self::clock($day['start'] ?? null) ?? '09:00',
            'stops' => self::listOf($day['stops'] ?? [], self::MAX_STOPS, fn (array $stop) => self::place($stop)),
            'legs' => (object) $legs,
        ];
    }

    /**
     * A way between two places, as it is typed in.
     *
     * @param  array<string, mixed>  $way
     * @return array{mode: string, minutes: int, cost: float, note: string}
     */
    private static function way(array $way): array
    {
        return [
            'mode' => in_array($way['mode'] ?? null, self::LEG_MODES, true) ? $way['mode'] : 'other',
            'minutes' => self::minutes($way['minutes'] ?? 0),
            'cost' => self::money($way['cost'] ?? 0),
            'note' => self::text($way['note'] ?? '', self::MAX_RIDE_NOTE),
        ];
    }

    /**
     * @param  array{mode: string, minutes: int, cost: float, note: string}  $way
     */
    private static function wayName(array $way): string
    {
        return $way['mode'] === 'metro' ? "metro {$way['note']}" : $way['mode'];
    }

    /**
     * A place on the trip, or null when it has nowhere to be. A rest "here"
     * has no place of its own and keeps no position.
     *
     * @return array<string, mixed>|null
     */
    private static function place(mixed $place): ?array
    {
        if (! is_array($place)) {
            return null;
        }

        $rest = in_array($place['rest'] ?? null, ['here', 'hotel'], true) ? $place['rest'] : null;
        $lat = self::number($place['lat'] ?? null, -90, 90);
        $lng = self::number($place['lng'] ?? null, -180, 180);

        if ($rest !== 'here' && ($lat === null || $lng === null)) {
            return null;
        }

        return array_filter([
            'id' => self::id($place['id'] ?? null),
            'name' => self::text($place['name'] ?? '', 200) ?: 'Unnamed place',
            'address' => self::text($place['address'] ?? '', 300),
            'kind' => self::text($place['kind'] ?? '', 120),
            'lat' => $lat ?? 0.0,
            'lng' => $lng ?? 0.0,
            'minutes' => self::minutes($place['minutes'] ?? 60),
            'cost' => self::money($place['cost'] ?? 0),
            'note' => self::text($place['note'] ?? '', 2000),
            // The currency its cost is in, when not the trip's own (rates)
            'currency' => self::text($place['currency'] ?? '', 8) ?: null,
            // A time it is set for, "HH:MM" (a booking): the day waits for it
            'at' => self::clock($place['at'] ?? null),
            // ...until when, for a booking that can be come to over a while
            'until' => self::clock($place['at'] ?? null) === null ? null : self::clock($place['until'] ?? null),
            // The saved place it is, when it is one (once called savedId): see PlaceRefs
            'placeRef' => self::ref($place['placeRef'] ?? $place['savedId'] ?? null),
            'hours' => array_key_exists('hours', $place) ? self::hours($place['hours']) : false,
            'rest' => $rest,
        ], fn ($value) => $value !== null && $value !== false);
    }

    /**
     * Opening hours, a day at a time as Google words them; null when looked
     * up and none were found (kept, so they aren't looked up again).
     *
     * @return array<string, string>|null
     */
    private static function hours(mixed $hours): ?array
    {
        if (! is_array($hours)) {
            return null;
        }

        $kept = [];

        foreach (self::WEEKDAYS as $weekday) {
            if (is_string($hours[$weekday] ?? null)) {
                $kept[$weekday] = self::text($hours[$weekday], 80);
            }
        }

        return $kept ?: null;
    }

    /**
     * @param  callable(array<string, mixed>): (array<string, mixed>|null)  $each
     * @return list<array<string, mixed>>
     */
    /**
     * What one of `$currency` is in the trip's own: 1 for the trip's own, or
     * one with no rate kept.
     *
     * @param  array<string, mixed>  $doc
     */
    public static function rateOf(array $doc, ?string $currency): float
    {
        if ($currency === null || $currency === '' || $currency === ($doc['currency'] ?? '')) {
            return 1.0;
        }

        foreach ($doc['rates'] ?? [] as $one) {
            if (($one['currency'] ?? null) === $currency) {
                return (float) $one['rate'];
            }
        }

        return 1.0;
    }

    /**
     * The first `$max` of a list, each made by `$each`; one it makes nothing of is left out.
     *
     * @template T
     *
     * @param  callable(array<mixed>): (T|null)  $each
     * @return list<T>
     */
    private static function listOf(mixed $items, int $max, callable $each): array
    {
        if (! is_array($items)) {
            return [];
        }

        $kept = [];

        foreach (array_slice(array_values($items), 0, $max) as $item) {
            if (is_array($item) && ($made = $each($item)) !== null) {
                $kept[] = $made;
            }
        }

        return $kept;
    }

    /**
     * An id for something new on a trip -- a day, a stop, a hotel.
     */
    public static function newId(): string
    {
        return strtolower(str()->random(8));
    }

    private static function id(mixed $id): string
    {
        return is_string($id) && preg_match('/^[\w-]{1,32}$/', $id) ? $id : self::newId();
    }

    private static function ref(mixed $ref): ?string
    {
        return is_string($ref) && preg_match('/^[a-z0-9]{1,16}$/', $ref) ? $ref : null;
    }

    private static function text(mixed $text, int $max): string
    {
        return is_scalar($text) ? mb_substr(trim((string) $text), 0, $max) : '';
    }

    private static function number(mixed $value, float $min, float $max): ?float
    {
        return is_numeric($value) && (float) $value >= $min && (float) $value <= $max ? (float) $value : null;
    }

    private static function minutes(mixed $value): int
    {
        return is_numeric($value) ? (int) min(max(round((float) $value), 0), 24 * 60 * 3) : 0;
    }

    private static function money(mixed $value): float
    {
        return is_numeric($value) ? round(min(max((float) $value, 0), 1e9), 2) : 0.0;
    }

    private static function date(mixed $value): ?string
    {
        return is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) && strtotime($value) !== false ? $value : null;
    }

    /** YYYY-MM-DDTHH:MM, or '' for not set. */
    private static function moment(mixed $value): string
    {
        return is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/', $value) ? $value : '';
    }

    private static function clock(mixed $value): ?string
    {
        return is_string($value) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $value) ? $value : null;
    }
}
