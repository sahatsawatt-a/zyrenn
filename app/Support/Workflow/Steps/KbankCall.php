<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\ThaiPay\Slip;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * Kasikornbank's K API (apiportal.kasikornbank.com): slips checked with its
 * Slip Verification, and Thai QR payments made, followed, cancelled and
 * voided -- each a step of the KBank group. It signs in by OAuth client
 * credentials, the token kept until shortly before it runs out; in
 * production it asks for the app's client certificate too (two-way TLS).
 *
 * A payment made is told of by KBank itself, at the connection's webhook
 * (HookController::kbank): "A KBank QR payment is paid".
 */
final class KbankCall implements Step
{
    public const SANDBOX = 'https://openapi-sandbox.kasikornbank.com';

    public const PRODUCTION = 'https://openapi.kasikornbank.com';

    /** KBank's code for a QR payment request it took. */
    private const QR_DONE = '00';

    /** Its code for a slip it found. */
    private const SLIP_FOUND = '0000';

    public function run(StepContext $step): StepResult
    {
        $kbank = ThaiPayCalls::connection($step, Services::KBANK, 'KBank');

        return new StepResult(match ($step->node['type']) {
            'kbank.verify_slip' => self::verifySlip($step, $kbank),
            'kbank.qr_create' => self::qrCreate($step, $kbank),
            'kbank.qr_check' => self::qrAbout($step, $kbank, '/v1/qrpayment/v4/inquiry'),
            'kbank.qr_cancel' => self::qrAbout($step, $kbank, '/v1/qrpayment/cancel', sends: true),
            'kbank.qr_void' => self::qrAbout($step, $kbank, '/v1/qrpayment/void', sends: true),
            default => throw new StepFailed("This app doesn't know the KBank step \"{$step->node['type']}\"."),
        });
    }

    /** @return array<string, mixed> */
    private static function verifySlip(StepContext $step, Connection $kbank): array
    {
        $given = Slip::input($step);
        $body = ThaiPayCalls::answer('KBank', fn () => self::request($kbank)->post(self::base($kbank).'/v1/verslip/kbank/verify', [
            'rqUID' => (string) Str::uuid(),
            'rqDt' => Carbon::now('Asia/Bangkok')->format('Y-m-d\TH:i:sP'),
            'data' => [
                'sendingBank' => $given['slip']['sending_bank'],
                'transRef' => $given['slip']['reference'],
            ],
        ]));
        $data = is_array($body['data'] ?? null) ? $body['data'] : [];

        return Slip::shape('kbank', ($body['statusCode'] ?? null) === self::SLIP_FOUND, [
            ...Slip::fromBankRecord($data),
            'message' => $body['statusMessage'] ?? null,
        ], $body, $given['slip']);
    }

    /** @return array<string, mixed> */
    private static function qrCreate(StepContext $step, Connection $kbank): array
    {
        $amount = (float) ThaiPayCalls::baht($step);
        // The same for the step however often it is tried, so KBank makes it once
        $txn = self::txn($step->run->ref_id.':'.$step->node['id']);
        $refs = array_filter([
            'reference1' => trim($step->text('ref1')),
            'reference2' => trim($step->text('ref2')),
            'reference3' => trim($step->text('ref3')),
            'reference4' => trim($step->text('ref4')),
        ], fn (string $one) => $one !== '');
        $body = ThaiPayCalls::answer('KBank', fn () => self::request($kbank)->post(self::base($kbank).'/v1/qrpayment/request', [
            ...self::partner($kbank, $txn),
            'qrType' => 3,
            'txnAmount' => number_format($amount, 2, '.', ''),
            'txnCurrencyCode' => 'THB',
            ...$refs,
            ...(trim($step->text('metadata')) !== '' ? ['metadata' => trim($step->text('metadata'))] : []),
        ]), self::refusal(...), sends: true);
        $qr = (string) ($body['qrCode'] ?? '');

        if ($qr === '') {
            throw new StepFailed('KBank made the payment but gave no QR code for it.');
        }

        return [
            'txn' => (string) ($body['partnerTxnUid'] ?? $txn),
            ...ThaiPayCalls::keepQr($step, $qr, 'kbank-'.$txn),
            'payload' => $qr,
            'amount' => $amount,
            'account_name' => $body['accountName'] ?? null,
            'raw' => $body,
        ];
    }

    /**
     * A QR payment asked about, cancelled or voided: it goes by the ID its
     * making gave it, as origPartnerTxnUid, under an ID of its own.
     *
     * @return array<string, mixed>
     */
    private static function qrAbout(StepContext $step, Connection $kbank, string $path, bool $sends = false): array
    {
        $of = trim($step->text('txn'));

        if ($of === '') {
            throw new StepFailed('Say which QR payment: its txn, from "KBank: make a QR payment".');
        }

        $body = ThaiPayCalls::answer('KBank', fn () => self::request($kbank)->post(self::base($kbank).$path, [
            ...self::partner($kbank, self::txn($step->run->ref_id.':'.$step->node['id'].':'.$of)),
            'qrType' => 3,
            'origPartnerTxnUid' => $of,
        ]), self::refusal(...), sends: $sends);
        $status = is_string($body['txnStatus'] ?? null) ? strtoupper($body['txnStatus']) : null;

        return [
            'status' => $status,
            'paid' => $status === 'PAID',
            'amount' => is_numeric($body['txnAmount'] ?? null) ? (float) $body['txnAmount'] : null,
            'paid_at' => $body['txnDateTime'] ?? $body['transactionDate'] ?? null,
            'txn' => $of,
            'raw' => $body,
        ];
    }

    /** The key in the connection's webhook address: KBank signs nothing it sends. */
    public static function hookToken(Connection $kbank): string
    {
        return substr(hash_hmac('sha256', "kbank-notify:{$kbank->ref_id}", (string) config('app.key')), 0, 32);
    }

    // --- Shared ---

    /**
     * What every QR payment call carries: the partner, the merchant, when, under which ID.
     *
     * @return array<string, string>
     */
    private static function partner(Connection $kbank, string $txn): array
    {
        $merchant = (string) $kbank->setting('merchant_id');
        $partner = (string) $kbank->setting('partner_id');

        if ($merchant === '' || $partner === '' || (string) $kbank->secret('partner_secret') === '') {
            throw new StepFailed('QR payments need the merchant ID, partner ID and partner secret KBank gave: add them to the connection.');
        }

        return array_filter([
            'partnerTxnUid' => $txn,
            'partnerId' => $partner,
            'partnerSecret' => (string) $kbank->secret('partner_secret'),
            'requestDt' => Carbon::now('Asia/Bangkok')->format('Y-m-d\TH:i:sP'),
            'merchantId' => $merchant,
            'terminalId' => (string) $kbank->setting('terminal_id'),
        ], fn (string $one) => $one !== '');
    }

    /**
     * A QR payment call that came back 200 but not done: what KBank said.
     *
     * @param  array<string, mixed>  $body
     */
    private static function refusal(array $body): ?string
    {
        $code = $body['statusCode'] ?? null;

        return $code === null || $code === self::QR_DONE ? null : trim(($body['errorCode'] ?? $code).' '.($body['errorDesc'] ?? ''));
    }

    /** An ID KBank takes for a call: at most 15 letters and digits, the same for the same thing. */
    private static function txn(string $of): string
    {
        // 12 hex digits: within what PHP's numbers hold exactly
        return strtoupper(base_convert(substr(hash('sha256', $of), 0, 12), 16, 36));
    }

    public static function base(Connection $kbank): string
    {
        return $kbank->setting('env') === 'production' ? self::PRODUCTION : self::SANDBOX;
    }

    /** A call signed in: its token, and in production the app's certificate. */
    public static function request(Connection $kbank): PendingRequest
    {
        return self::client($kbank)->acceptJson()->asJson()->withToken(self::token($kbank));
    }

    private static function client(Connection $kbank): PendingRequest
    {
        $request = Http::timeout(30);

        if ($kbank->setting('env') !== 'production') {
            // KBank's sandbox answers its test cases for a call marked so
            return $request->withHeaders(['x-test-mode' => 'true']);
        }

        $certificate = (string) $kbank->secret('certificate');
        $key = (string) $kbank->secret('certificate_key');

        if ($certificate === '' || $key === '') {
            return $request;
        }

        return $request->withOptions(['cert' => self::kept($certificate, 'crt'), 'ssl_key' => self::kept($key, 'key')]);
    }

    /** A PEM given on the connection, as the file TLS wants: one per content, readable only here. */
    private static function kept(string $pem, string $ext): string
    {
        $path = sys_get_temp_dir().'/kbank-'.hash('sha256', $pem).'.'.$ext;

        if (! is_file($path)) {
            file_put_contents($path, $pem);
            chmod($path, 0600);
        }

        return $path;
    }

    /** The OAuth token, kept until a minute before KBank says it runs out. */
    private static function token(Connection $kbank): string
    {
        $key = 'kbank-token:'.$kbank->id.':'.hash('sha256', $kbank->secret('consumer_id').(string) $kbank->setting('env'));
        $kept = Cache::get($key);

        if (is_string($kept) && $kept !== '') {
            return $kept;
        }

        $body = ThaiPayCalls::answer('KBank', fn () => self::client($kbank)->acceptJson()->asForm()
            ->withBasicAuth((string) $kbank->secret('consumer_id'), (string) $kbank->secret('consumer_secret'))
            ->post(self::base($kbank).'/v2/oauth/token', ['grant_type' => 'client_credentials']));
        $token = (string) ($body['access_token'] ?? '');

        if ($token === '') {
            throw new StepFailed('KBank gave no access token for the connection\'s consumer ID and secret.');
        }

        Cache::put($key, $token, max(60, (int) ($body['expires_in'] ?? 1800) - 60));

        return $token;
    }
}
