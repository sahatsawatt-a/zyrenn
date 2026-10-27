<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\BotCall;
use App\Support\Workflow\Steps\StepFailed;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * The Bank of Thailand's APIs, one call to a step: each API on the
 * gateway with the token of its own the connection holds.
 */
final class Bot extends Plain
{
    public function name(): string
    {
        return 'bot';
    }

    public function label(): string
    {
        return 'Bank of Thailand';
    }

    public function base(Connection $connection): string
    {
        return 'https://gateway.api.bot.or.th';
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        $token = trim((string) $connection->secret($endpoint['op'] === 'holidays' ? 'holidays_token' : 'rates_token'));

        if ($token === '') {
            throw new StepFailed('The connection has no token for this API: subscribe to it on the Bank of Thailand\'s API portal and add its token.');
        }

        return Http::timeout(30)->acceptJson()->withHeaders(['Authorization' => $token]);
    }

    public function endpoints(): array
    {
        $period = [
            ['name' => 'start_period', 'label' => 'From', 'in' => 'query', 'required' => true, 'placeholder' => '2026-10-01'],
            ['name' => 'end_period', 'label' => 'To', 'in' => 'query', 'auto' => 'today', 'help' => 'Left empty, today.'],
        ];

        return [
            ['op' => 'daily_avg_exg_rate', 'label' => 'Bank of Thailand API: daily average exchange rate', 'method' => 'GET', 'path' => BotCall::RATES, 'docs' => 'https://portal.api.bot.or.th', 'fields' => [
                ...$period,
                ['name' => 'currency', 'label' => 'Currency', 'in' => 'query', 'placeholder' => 'USD'],
            ]],
            ['op' => 'holidays', 'label' => 'Bank of Thailand API: financial institutions\' holidays', 'method' => 'GET', 'path' => BotCall::HOLIDAYS, 'docs' => 'https://portal.api.bot.or.th', 'fields' => [
                ['name' => 'year', 'label' => 'Year', 'in' => 'query', 'required' => true, 'placeholder' => '2026'],
            ]],
        ];
    }
}
