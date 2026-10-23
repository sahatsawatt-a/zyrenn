<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

/**
 * The Bank of Thailand's public APIs (gateway.api.bot.or.th): the baht's
 * daily average exchange rates, and the days the banks are shut. Each of
 * its APIs is subscribed to on its own on the BoT's API portal, with a
 * token of its own, sent as it is in the Authorization header.
 */
final class BotCall implements Step
{
    public const RATES = 'https://gateway.api.bot.or.th/Stat-ExchangeRate/v2/DAILY_AVG_EXG_RATE/';

    public const HOLIDAYS = 'https://gateway.api.bot.or.th/financial-institutions-holidays/';

    public function run(StepContext $step): StepResult
    {
        $bot = ThaiPayCalls::connection($step, Services::BOT, 'Bank of Thailand');

        return new StepResult(match ($step->node['type']) {
            'bot.exchange_rate' => self::rates($step, $bot),
            'bot.holidays' => self::holidays($step, $bot),
            'bot.banking_day' => self::bankingDay($step, $bot),
            default => throw new StepFailed("This app doesn't know the Bank of Thailand step \"{$step->node['type']}\"."),
        });
    }

    /** @return array<string, mixed> */
    private static function rates(StepContext $step, Connection $bot): array
    {
        $currency = strtoupper(trim($step->text('currency'))) ?: 'USD';
        $to = self::date($step->text('to')) ?? Carbon::now('Asia/Bangkok');
        // Published the next working day: a week back finds the latest
        $from = self::date($step->text('from')) ?? $to->copy()->subDays(7);
        $body = ThaiPayCalls::answer('The Bank of Thailand', fn () => Http::timeout(30)->acceptJson()
            ->withHeaders(['Authorization' => self::token($bot, 'rates_token')])
            ->get(self::RATES, ['start_period' => $from->toDateString(), 'end_period' => $to->toDateString(), 'currency' => $currency]));
        $rates = array_map(fn (array $one) => [
            'date' => $one['period'] ?? null,
            'currency' => $one['currency_id'] ?? $currency,
            'name' => $one['currency_name_eng'] ?? null,
            'buying_sight' => self::number($one['buying_sight'] ?? null),
            'buying_transfer' => self::number($one['buying_transfer'] ?? null),
            'selling' => self::number($one['selling'] ?? null),
            'mid' => self::number($one['mid_rate'] ?? null),
        ], array_values(array_filter((array) ($body['result']['data']['data_detail'] ?? []), 'is_array')));
        usort($rates, fn (array $a, array $b) => strcmp((string) $b['date'], (string) $a['date']));

        return [
            'latest' => $rates[0] ?? null,
            'rates' => $rates,
            'count' => count($rates),
            'updated' => $body['result']['data']['data_header']['last_updated'] ?? null,
        ];
    }

    /** @return array<string, mixed> */
    private static function holidays(StepContext $step, Connection $bot): array
    {
        $year = (int) (trim($step->text('year')) ?: Carbon::now('Asia/Bangkok')->year);
        $year = $year > 2400 ? $year - 543 : $year;
        $days = self::holidayList($bot, $year);
        $today = Carbon::now('Asia/Bangkok')->toDateString();
        $next = collect($days)->first(fn (array $one) => $one['date'] >= $today);

        return ['holidays' => $days, 'count' => count($days), 'next' => $next, 'year' => $year];
    }

    /**
     * Whether the banks are open on a day: not a Saturday, a Sunday or one of
     * the BoT's holidays -- and the next day they are, for when a transfer
     * made that day arrives.
     *
     * @return array<string, mixed>
     */
    private static function bankingDay(StepContext $step, Connection $bot): array
    {
        $day = self::date($step->text('date')) ?? Carbon::now('Asia/Bangkok');
        $shut = fn (Carbon $one) => $one->isWeekend() || collect(self::holidayList($bot, $one->year))->contains('date', $one->toDateString());
        $holiday = collect(self::holidayList($bot, $day->year))->firstWhere('date', $day->toDateString());
        $next = $day->copy()->addDay();

        for ($i = 0; $i < 30 && $shut($next); $i++) {
            $next->addDay();
        }

        return [
            'date' => $day->toDateString(),
            'open' => ! $shut($day),
            'weekend' => $day->isWeekend(),
            'holiday' => $holiday['name'] ?? null,
            'next_open' => $next->toDateString(),
        ];
    }

    /**
     * A year's holidays, kept a day: they are set out a year ahead.
     *
     * @return list<array{date: string, name: string|null, name_th: string|null, weekday: string|null}>
     */
    private static function holidayList(Connection $bot, int $year): array
    {
        return Cache::remember("bot-holidays:{$bot->id}:{$year}", 86400, function () use ($bot, $year) {
            $body = ThaiPayCalls::answer('The Bank of Thailand', fn () => Http::timeout(30)->acceptJson()
                ->withHeaders(['Authorization' => self::token($bot, 'holidays_token')])
                ->get(self::HOLIDAYS, ['year' => $year]));

            return array_values(array_map(fn (array $one) => [
                'date' => (string) ($one['Date'] ?? ''),
                'name' => $one['HolidayDescription'] ?? null,
                'name_th' => $one['HolidayDescriptionThai'] ?? null,
                'weekday' => $one['HolidayWeekDay'] ?? null,
            ], array_filter((array) ($body['result']['data'] ?? []), 'is_array')));
        });
    }

    private static function token(Connection $bot, string $name): string
    {
        $token = trim((string) $bot->secret($name));

        if ($token === '') {
            throw new StepFailed('The connection has no token for this API: subscribe to it on the Bank of Thailand\'s API portal and add its token.');
        }

        return $token;
    }

    private static function date(string $written): ?Carbon
    {
        $written = trim($written);

        if ($written === '') {
            return null;
        }

        try {
            return Carbon::parse($written, 'Asia/Bangkok');
        } catch (Throwable) {
            throw new StepFailed("\"{$written}\" is not a date.");
        }
    }

    private static function number(mixed $value): ?float
    {
        return is_numeric($value) ? (float) $value : null;
    }
}
