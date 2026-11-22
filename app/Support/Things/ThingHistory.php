<?php

namespace App\Support\Things;

use App\Models\Thing\Thing;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A thing's readings kept for days (#173): each reading its parts name,
 * as calibrated, folded into one point a minute -- the minute's average,
 * low and high -- in thing_readings; read back over an hour, a day or a
 * week in steps; given as CSV; old points let go after the thing's days
 * (30 unless set).
 */
final class ThingHistory
{
    /** How long its readings are kept unless its settings say, days. */
    public const DAYS = 30;

    public const MOST_DAYS = 365;

    /** The spans a page shows, and the step each is drawn in, s. */
    public const SPANS = ['hour' => [3600, 60], 'day' => [86400, 900], 'week' => [604800, 3600]];

    private static ?bool $ready = null;

    /** Whether its table is there yet (its migration run). */
    public static function ready(): bool
    {
        return self::$ready ??= Schema::hasTable('thing_readings');
    }

    /** For tests: asked again. */
    public static function forget(): void
    {
        self::$ready = null;
    }

    /**
     * What it said, folded into this minute's points: each reading's
     * average, low and high so far this minute, and how many.
     *
     * @param  array<string, mixed>  $message
     */
    public static function keep(Thing $thing, array $message, ?CarbonInterface $at = null): void
    {
        if (! self::ready()) {
            return;
        }

        $minute = ($at ?? now())->copy()->startOfMinute()->toDateTimeString();

        foreach (ThingParts::readingsOf($thing->partsOf(), $message) as $reading) {
            $value = $reading['value'];

            // Folded in where the minute has one already: a running average, the lowest and highest
            DB::statement(
                'insert into thing_readings (thing_id, path, minute, avg, low, high, count) values (?, ?, ?, ?, ?, ?, 1)
                 on conflict (thing_id, path, minute) do update set
                    avg = (thing_readings.avg * thing_readings.count + excluded.avg) / (thing_readings.count + 1),
                    low = case when excluded.low < thing_readings.low then excluded.low else thing_readings.low end,
                    high = case when excluded.high > thing_readings.high then excluded.high else thing_readings.high end,
                    count = thing_readings.count + 1',
                [$thing->id, $reading['path'], $minute, $value, $value, $value],
            );
        }
    }

    /**
     * A reading over a span, in steps: each step's average, low and high,
     * and when it began. Steps it said nothing in are left out.
     *
     * @return list<array{at: string, avg: float, low: float, high: float}>
     */
    public static function series(Thing $thing, string $path, CarbonInterface $from, CarbonInterface $to, int $step): array
    {
        if (! self::ready()) {
            return [];
        }

        $points = [];

        $rows = DB::table('thing_readings')
            ->where('thing_id', $thing->id)
            ->where('path', $path)
            ->whereBetween('minute', [$from->toDateTimeString(), $to->toDateTimeString()])
            ->orderBy('minute')
            ->get(['minute', 'avg', 'low', 'high', 'count']);

        // Folded into steps here, the same on any database: a step's average weighed by how many each minute had
        // Steps on the clock -- each quarter hour, each hour -- not counted from when it was asked
        foreach ($rows as $row) {
            $at = Carbon::parse($row->minute)->getTimestamp();
            $key = intdiv($at, $step);
            $point = $points[$key] ?? ['at' => Carbon::createFromTimestamp($key * $step)->toIso8601String(), 'sum' => 0.0, 'count' => 0, 'low' => INF, 'high' => -INF];
            $point['sum'] += (float) $row->avg * (int) $row->count;
            $point['count'] += (int) $row->count;
            $point['low'] = min($point['low'], (float) $row->low);
            $point['high'] = max($point['high'], (float) $row->high);
            $points[$key] = $point;
        }

        return array_values(array_map(fn (array $point) => [
            'at' => $point['at'],
            'avg' => round($point['sum'] / max(1, $point['count']), 4),
            'low' => $point['low'],
            'high' => $point['high'],
        ], $points));
    }

    /**
     * The readings it has history for, over a span.
     *
     * @return list<string>
     */
    public static function paths(Thing $thing, CarbonInterface $from): array
    {
        if (! self::ready()) {
            return [];
        }

        return array_values(DB::table('thing_readings')->where('thing_id', $thing->id)->where('minute', '>=', $from->toDateTimeString())
            ->distinct()->orderBy('path')->pluck('path')->map(fn (mixed $path) => (string) $path)->all());
    }

    /**
     * Its minutes over a span as CSV: one line a minute and reading.
     *
     * @return iterable<string>
     */
    public static function csv(Thing $thing, CarbonInterface $from, CarbonInterface $to): iterable
    {
        yield "minute,reading,average,low,high,readings\n";

        if (! self::ready()) {
            return;
        }

        $rows = DB::table('thing_readings')->where('thing_id', $thing->id)
            ->whereBetween('minute', [$from->toDateTimeString(), $to->toDateTimeString()])
            ->orderBy('minute')->orderBy('path')
            ->lazy(500);

        foreach ($rows as $row) {
            yield Carbon::parse($row->minute)->toIso8601String().','.$row->path.','.round((float) $row->avg, 4).','.$row->low.','.$row->high.','.$row->count."\n";
        }
    }

    /** How many days its readings are kept. */
    public static function daysOf(Thing $thing): int
    {
        $settings = $thing->getAttribute('settings');
        $days = is_array($settings) ? ($settings['history_days'] ?? null) : null;

        return is_numeric($days) ? max(1, min(self::MOST_DAYS, (int) $days)) : self::DAYS;
    }

    /** Each thing's points older than its days let go; how many went. */
    public static function prune(): int
    {
        if (! self::ready()) {
            return 0;
        }

        $gone = 0;

        Thing::query()->whereIn('id', DB::table('thing_readings')->distinct()->select('thing_id'))->each(function (Thing $thing) use (&$gone) {
            $gone += DB::table('thing_readings')->where('thing_id', $thing->id)
                ->where('minute', '<', now()->subDays(self::daysOf($thing))->toDateTimeString())->delete();
        });

        return $gone;
    }
}
