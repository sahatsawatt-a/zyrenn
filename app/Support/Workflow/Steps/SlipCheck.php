<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Models\Drive\DriveFile;
use App\Support\Connections\Services;
use App\Support\ThaiPay\Slip;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

/**
 * Transfer slips checked by the services that do it for any Thai bank --
 * EasySlip, SlipOK, RDCW, Thunder -- and TrueMoney's own lookup, each a step
 * of its own group. Each is given the slip's QR text (read from its picture
 * when given that) and gives out the same names (Slip::shape), so one can
 * stand in for another.
 */
final class SlipCheck implements Step
{
    public const EASYSLIP = 'https://api.easyslip.com/v2';

    public const EASYSLIP_V1 = 'https://developer.easyslip.com/api/v1';

    public const SLIPOK = 'https://api.slipok.com/api/line/apikey';

    public const RDCW = 'https://suba.rdcw.co.th/v2';

    public const THUNDER = 'https://api.thunder.in.th/v2';

    public const TRUEMONEY = 'https://apis.truemoneyservices.com/utils/v1';

    /** SlipOK's code for a slip it has seen before. */
    private const SLIPOK_DUPLICATE = 1012;

    public function run(StepContext $step): StepResult
    {
        return new StepResult(match ($step->node['type']) {
            'easyslip.verify' => self::easySlip($step, self::on($step, Services::EASYSLIP, 'EasySlip')),
            'easyslip.truemoney' => self::easySlipTrueMoney($step, self::on($step, Services::EASYSLIP, 'EasySlip')),
            'easyslip.allowance' => self::easySlipAllowance(self::on($step, Services::EASYSLIP, 'EasySlip')),
            'slipok.verify' => self::slipOk($step, self::on($step, Services::SLIPOK, 'SlipOK')),
            'slipok.allowance' => self::slipOkAllowance(self::on($step, Services::SLIPOK, 'SlipOK')),
            'rdcw.verify' => self::rdcw($step, self::on($step, Services::RDCW, 'RDCW')),
            'thunder.verify' => self::thunder($step, self::on($step, Services::THUNDER, 'Thunder')),
            'truemoney.verify' => self::trueMoney($step, self::on($step, Services::TRUEMONEY, 'TrueMoney')),
            default => throw new StepFailed("This app doesn't know the slip step \"{$step->node['type']}\"."),
        });
    }

    // --- EasySlip ---

    /** @return array<string, mixed> */
    private static function easySlip(StepContext $step, Connection $easy): array
    {
        $given = Slip::input($step);
        $body = self::tried('EasySlip', fn () => Http::timeout(30)->acceptJson()->withToken((string) $easy->secret('access_token'))
            ->post(self::EASYSLIP.'/verify/bank', ['payload' => $given['payload']]),
            // Not found, or seen before (sent with the slip it was): its answer, not a failure
            fn (array $body, int $status) => in_array($body['error']['code'] ?? $body['message'] ?? null, ['SLIP_NOT_FOUND', 'slip_not_found', 'duplicate_slip'], true));
        $code = $body['error']['code'] ?? $body['message'] ?? null;

        return Slip::shape('easyslip', ($body['success'] ?? false) === true || $code === 'duplicate_slip', [
            ...self::easySlipSaid(is_array($body['data'] ?? null) ? $body['data'] : []),
            'duplicate' => $code === 'duplicate_slip' ? true : null,
            'message' => is_string($code) ? $code : null,
        ], $body, $given['slip']);
    }

    /** @return array<string, mixed> */
    private static function easySlipTrueMoney(StepContext $step, Connection $easy): array
    {
        $picture = DriveSteps::fileIfAny($step, 'slip')
            ?? throw new StepFailed('Give it the TrueMoney slip\'s picture.');
        $body = self::tried('EasySlip', fn () => Http::timeout(30)->acceptJson()->withToken((string) $easy->secret('access_token'))
            ->attach('file', (string) Storage::disk(DriveFile::DISK)->get($picture->path), $picture->name)
            ->post(self::EASYSLIP_V1.'/verify/truewallet'));
        $data = is_array($body['data'] ?? null) ? $body['data'] : [];

        return Slip::shape('easyslip', ($body['status'] ?? null) === 200 || ($body['success'] ?? false) === true, [
            'amount' => $data['amount'] ?? null,
            'paid_at' => $data['date'] ?? null,
            'reference' => $data['transactionId'] ?? null,
            'sender' => ['name' => $data['sender']['name'] ?? null, 'bank_name' => 'TrueMoney Wallet'],
            'receiver' => ['name' => $data['receiver']['name'] ?? null, 'account' => $data['receiver']['phone'] ?? null],
        ], $body);
    }

    /** @return array<string, mixed> */
    private static function easySlipAllowance(Connection $easy): array
    {
        $data = self::tried('EasySlip', fn () => Http::timeout(20)->acceptJson()->withToken((string) $easy->secret('access_token'))->get(self::EASYSLIP_V1.'/me'))['data'] ?? [];

        return [
            'used' => $data['usedQuota'] ?? null,
            'left' => $data['remainingQuota'] ?? null,
            'limit' => $data['maxQuota'] ?? null,
            'expires_at' => $data['expiredAt'] ?? null,
            'raw' => $data,
        ];
    }

    /**
     * EasySlip's slip, in our names: amount, date, transRef, and a sender
     * and receiver each with a bank and an account.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private static function easySlipSaid(array $data): array
    {
        $party = fn (mixed $one) => is_array($one) ? [
            'name' => $one['account']['name'] ?? null,
            'bank' => $one['bank']['id'] ?? $one['bank']['short'] ?? null,
            'bank_name' => $one['bank']['name'] ?? null,
            'account' => $one['account']['bank']['account'] ?? $one['account']['proxy']['account'] ?? null,
            'proxy' => $one['account']['proxy']['account'] ?? null,
        ] : [];

        return [
            'amount' => is_array($data['amount'] ?? null) ? ($data['amount']['amount'] ?? null) : ($data['amount'] ?? null),
            'paid_at' => $data['date'] ?? $data['transactionDate'] ?? null,
            'reference' => $data['transRef'] ?? $data['reference'] ?? null,
            'sender' => $party($data['sender'] ?? null),
            'receiver' => $party($data['receiver'] ?? null),
        ];
    }

    // --- SlipOK ---

    /** @return array<string, mixed> */
    private static function slipOk(StepContext $step, Connection $slipOk): array
    {
        $given = Slip::input($step);
        $amount = ThaiPayCalls::baht($step, required: false);
        $body = self::tried('SlipOK', fn () => Http::timeout(30)->acceptJson()->withHeaders(['x-authorization' => (string) $slipOk->secret('api_key')])
            ->post(self::SLIPOK.'/'.rawurlencode((string) $slipOk->setting('branch_id')), [
                'data' => $given['payload'],
                'log' => $step->setting('log') !== 'no',
                ...$amount === null ? [] : ['amount' => $amount],
            ]),
            // A slip it would not pass -- seen before, of another amount, to someone else -- is its answer, not a failure
            fn (array $body, int $status) => $status === 400 && is_numeric($body['code'] ?? null));
        $data = is_array($body['data'] ?? null) ? $body['data'] : [];
        $code = is_numeric($body['code'] ?? null) ? (int) $body['code'] : null;

        return Slip::shape('slipok', ($data['success'] ?? false) === true, [
            ...Slip::fromBankRecord($data),
            'duplicate' => $code === self::SLIPOK_DUPLICATE ? true : ($code === null ? false : null),
            'message' => $body['message'] ?? $data['message'] ?? null,
        ], $body, $given['slip']);
    }

    /** @return array<string, mixed> */
    private static function slipOkAllowance(Connection $slipOk): array
    {
        $body = self::tried('SlipOK', fn () => Http::timeout(20)->acceptJson()->withHeaders(['x-authorization' => (string) $slipOk->secret('api_key')])
            ->get(self::SLIPOK.'/'.rawurlencode((string) $slipOk->setting('branch_id')).'/quota'));
        $data = is_array($body['data'] ?? null) ? $body['data'] : [];

        return ['left' => $data['quota'] ?? null, 'raw' => $data];
    }

    // --- RDCW, Thunder ---

    /** @return array<string, mixed> */
    private static function rdcw(StepContext $step, Connection $rdcw): array
    {
        $given = Slip::input($step);
        $body = self::tried('RDCW', fn () => Http::timeout(30)->acceptJson()
            ->withBasicAuth((string) $rdcw->setting('client_id'), (string) $rdcw->secret('client_secret'))
            ->post(self::RDCW.'/inquiry', ['payload' => $given['payload']]));
        $data = is_array($body['data'] ?? null) ? $body['data'] : $body;

        return Slip::shape('rdcw', ($body['valid'] ?? false) === true, [
            ...Slip::fromBankRecord($data),
            'duplicate' => is_bool($body['isCached'] ?? null) ? $body['isCached'] : null,
        ], $body, $given['slip']);
    }

    /** @return array<string, mixed> */
    private static function thunder(StepContext $step, Connection $thunder): array
    {
        $given = Slip::input($step);
        $body = self::tried('Thunder', fn () => Http::timeout(30)->acceptJson()->withToken((string) $thunder->secret('api_key'))
            ->post(self::THUNDER.'/verify/bank', ['payload' => $given['payload']]),
            fn (array $body, int $status) => ($body['error']['code'] ?? null) === 'SLIP_NOT_FOUND');

        return Slip::shape('thunder', ($body['success'] ?? false) === true, [
            ...self::easySlipSaid(is_array($body['data'] ?? null) ? $body['data'] : []),
            'message' => $body['error']['code'] ?? null,
        ], $body, $given['slip']);
    }

    // --- TrueMoney ---

    /** @return array<string, mixed> */
    private static function trueMoney(StepContext $step, Connection $trueMoney): array
    {
        $given = Slip::input($step);

        if ($given['slip']['kind'] !== 'truemoney') {
            throw new StepFailed('That is a bank\'s slip, not a TrueMoney one: check it with a slip check for banks.');
        }

        $body = self::tried('TrueMoney', fn () => Http::timeout(30)->acceptJson()->withToken((string) $trueMoney->secret('access_token'))
            ->post(self::TRUEMONEY.'/trans-qr-info', ['qr_value' => $given['payload']]),
            fn (array $body, int $status) => ($body['message'] ?? null) === 'Transaction not found');
        $data = is_array($body['data'] ?? null) ? $body['data'] : [];
        $found = ($body['message'] ?? null) !== 'Transaction not found' && $data !== [];

        return Slip::shape('truemoney', $found, [
            'amount' => $data['amount'] ?? null,
            'paid_at' => $data['transaction_date'] ?? $data['date'] ?? $given['slip']['date'],
            'reference' => $data['transaction_id'] ?? $given['slip']['reference'],
            'sender' => ['name' => $data['sender_name'] ?? $data['sender']['name'] ?? null, 'bank_name' => 'TrueMoney Wallet'],
            'receiver' => ['name' => $data['receiver_name'] ?? $data['receiver']['name'] ?? null, 'account' => $data['receiver_mobile'] ?? null],
            'message' => $body['message'] ?? null,
        ], $body, $given['slip']);
    }

    // --- Shared ---

    private static function on(StepContext $step, string $service, string $label): Connection
    {
        return $step->connection([$service], "{$label} connection");
    }

    /**
     * A service's answer as JSON: a slip it would not pass, when `$answered`
     * says the refusal is its answer, comes back to be said as not valid.
     *
     * @param  callable(): Response  $call
     * @param  (callable(array<string, mixed>, int): bool)|null  $answered
     * @return array<string, mixed>
     */
    private static function tried(string $label, callable $call, ?callable $answered = null): array
    {
        $response = null;
        $body = null;

        try {
            return ThaiPayCalls::answer($label, function () use ($call, &$response) {
                return $response = $call();
            });
        } catch (StepFailed $failed) {
            $body = $response?->json();

            if ($answered !== null && is_array($body) && $answered($body, $response->status())) {
                return $body;
            }

            throw $failed;
        }
    }
}
