<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\ThaiPay\Banks;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Bank of Ayudhya's APIs (developers.krungsri.com), for a business with a
 * Krungsri agreement: a transfer started, confirmed, followed and its
 * advice made -- the paths its portal publishes -- and any other call of
 * its catalogue written out. Krungsri gives each partner its API address
 * and keys with the app it approves; they are sent as it names them, the
 * key as x-api-key, a token as a bearer.
 */
final class KrungsriCall implements Step
{
    public const TRANSFER = '/rest/api/v4/accounts/deposits/fundTransfer';

    public function run(StepContext $step): StepResult
    {
        $krungsri = ThaiPayCalls::connection($step, Services::KRUNGSRI, 'Krungsri');

        return new StepResult(match ($step->node['type']) {
            'krungsri.transfer' => self::transfer($step, $krungsri),
            'krungsri.transfer_confirm' => self::confirm($step, $krungsri),
            'krungsri.transfer_status' => self::status($step, $krungsri),
            'krungsri.transfer_advice' => self::advice($step, $krungsri),
            'krungsri.request' => self::anyCall($step, $krungsri),
            default => throw new StepFailed("This app doesn't know the Krungsri step \"{$step->node['type']}\"."),
        });
    }

    /** @return array<string, mixed> */
    private static function transfer(StepContext $step, Connection $krungsri): array
    {
        $from = trim($step->text('from')) ?: (string) $krungsri->setting('account');
        $to = trim($step->text('to'));
        $promptPay = $step->setting('to_kind') === 'promptpay';
        $bank = $promptPay ? null : Banks::code($step->text('to_bank'));

        if ($from === '' || $to === '') {
            throw new StepFailed('Say which account it is from and whom it goes to.');
        }

        if (! $promptPay && $bank === null) {
            throw new StepFailed("\"{$step->text('to_bank')}\" is no Thai bank: give its three-digit code or short name, like 014 or SCB.");
        }

        $body = ThaiPayCalls::answer('Krungsri', fn () => self::request($krungsri)->post(self::at($krungsri, self::TRANSFER.'/initiation'), array_filter([
            'fromAccountNo' => preg_replace('/\D/', '', $from),
            'toAccountNo' => $promptPay ? null : preg_replace('/\D/', '', $to),
            'toBankCode' => $bank,
            'toProxyValue' => $promptPay ? preg_replace('/\D/', '', $to) : null,
            'amount' => number_format((float) ThaiPayCalls::baht($step), 2, '.', ''),
            'currency' => 'THB',
            'remark' => trim($step->text('note')) ?: null,
        ], fn ($one) => $one !== null && $one !== '')), sends: true);

        return [
            'id' => $body['transactionInitiationNumber'] ?? $body['data']['transactionInitiationNumber'] ?? null,
            'fee' => $body['fee'] ?? $body['data']['fee'] ?? null,
            'receiver' => $body['toAccountName'] ?? $body['data']['toAccountName'] ?? null,
            'raw' => $body,
        ];
    }

    /** @return array<string, mixed> */
    private static function confirm(StepContext $step, Connection $krungsri): array
    {
        $id = self::id($step);
        $body = ThaiPayCalls::answer('Krungsri', fn () => self::request($krungsri)->post(self::at($krungsri, self::TRANSFER.'/confirmation'), ['transactionInitiationNumber' => $id]), sends: true);

        return ['status' => $body['status'] ?? $body['data']['status'] ?? null, 'id' => $id, 'raw' => $body];
    }

    /** @return array<string, mixed> */
    private static function status(StepContext $step, Connection $krungsri): array
    {
        $id = self::id($step);
        $body = ThaiPayCalls::answer('Krungsri', fn () => self::request($krungsri)->get(self::at($krungsri, '/rest/api/v3/accounts/deposits/fundTransfer/inquiry/'.rawurlencode($id))));

        return ['status' => $body['status'] ?? $body['data']['status'] ?? null, 'id' => $id, 'raw' => $body];
    }

    /** @return array<string, mixed> */
    private static function advice(StepContext $step, Connection $krungsri): array
    {
        $id = self::id($step);
        $body = ThaiPayCalls::answer('Krungsri', fn () => self::request($krungsri)->post(self::at($krungsri, '/rest/api/v1/accounts/deposits/fundTransfer/paymentAdvice/generation'), ['transactionInitiationNumber' => $id]));

        return ['url' => $body['url'] ?? $body['data']['url'] ?? null, 'id' => $id, 'raw' => $body];
    }

    /** @return array<string, mixed> */
    private static function anyCall(StepContext $step, Connection $krungsri): array
    {
        $method = in_array($step->setting('method'), ['GET', 'POST', 'PUT', 'DELETE'], true) ? (string) $step->setting('method') : 'POST';
        $path = '/'.ltrim(trim($step->text('path')), '/');

        if (preg_match('#^/[A-Za-z0-9_\-/.{}]*$#', $path) !== 1 || $path === '/') {
            throw new StepFailed("\"{$path}\" is not a path of Krungsri's API.");
        }

        $given = trim($step->text('body'));
        $body = $given === '' ? [] : json_decode($given, true);

        if (! is_array($body)) {
            throw new StepFailed('Its body is not a JSON object.');
        }

        $response = null;
        $answer = ThaiPayCalls::answer('Krungsri', function () use ($krungsri, $method, $path, $body, &$response) {
            return $response = self::request($krungsri)->send($method, self::at($krungsri, $path), $method === 'GET' ? ['query' => $body] : ['json' => $body]);
        }, sends: $method !== 'GET');

        return ['status' => $response?->status(), 'body' => $answer];
    }

    // --- Shared ---

    private static function id(StepContext $step): string
    {
        return trim($step->text('id')) ?: throw new StepFailed('Say which transfer: its id, from "Krungsri: start a transfer".');
    }

    private static function at(Connection $krungsri, string $path): string
    {
        $base = rtrim((string) $krungsri->setting('base_url'), '/');

        if (! str_starts_with($base, 'https://')) {
            throw new StepFailed('The connection needs Krungsri\'s API address, starting https://.');
        }

        return $base.$path;
    }

    public static function request(Connection $krungsri): PendingRequest
    {
        $request = Http::timeout(30)->acceptJson()->asJson()->withHeaders(['x-api-key' => (string) $krungsri->secret('api_key')]);
        $token = (string) $krungsri->secret('access_token');

        return $token === '' ? $request : $request->withToken($token);
    }
}
