<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\ThaiPay\Slip;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * Bangkok Bank's QR Payment API (apiportal.bangkokbank.com), each call a kind
 * of step of its own (ServiceKinds names them; this runs them): a Thai QR
 * made and whether it was paid, a payment to the shop's own QR looked up,
 * and a transfer slip checked by the reference on it ("pull payment") --
 * and any other call of the API, written out.
 *
 * Every call carries an access token (OAuth client credentials, kept for
 * the day it lasts) and a Signature: the request's JSON as the claims of a
 * JWT signed RS256 with the merchant's private key, whose public half the
 * bank was given. Not yet seen working against the bank's sandbox: written
 * from its API documents, and tested against those shapes.
 */
final class BblCall implements Step
{
    public const SANDBOX = 'https://api-sandbox.bangkokbank.com';

    public const PRODUCTION = 'https://api.bangkokbank.com';

    /** What a payment-inquiry's statusCode says. */
    private const STATUS = ['00' => 'approved', '01' => 'voided', '02' => 'voidable', 'UK' => 'unknown'];

    public function run(StepContext $step): StepResult
    {
        $bbl = self::connection($step);

        return new StepResult(match ($step->node['type']) {
            'bbl.qr_create' => self::qrCreate($step, $bbl),
            'bbl.qr_payment' => self::qrPayment($step, $bbl),
            'bbl.qr_lookup' => self::qrLookup($step, $bbl),
            'bbl.slip_verify' => self::slipVerify($step, $bbl),
            'bbl.request' => self::request($step, $bbl),

            default => throw new StepFailed("This app doesn't know the Bangkok Bank step \"{$step->node['type']}\"."),
        });
    }

    /**
     * A Thai QR (Tag 30) for one payment into the biller ID, made by the
     * bank: its text to draw, and the id to ask after it by.
     *
     * @return array<string, mixed>
     */
    private static function qrCreate(StepContext $step, Connection $bbl): array
    {
        $amount = self::amount($step);
        $refs = self::refs($step);
        $now = now('Asia/Bangkok');
        $answer = self::send($step, $bbl, '/biller/v1/qr-generate', [
            'requestDate' => $now->toDateString(),
            'requestTime' => $now->format('H:i:s'),
            'merchantName' => self::shop($step, $bbl),
            'merchantCountry' => 'TH',
            'amount' => $amount,
            'cardNetworkPermList' => [['cardNetworkPerm' => '01']],
            'qrPromptpayInfo' => ['billerId' => self::billerId($bbl), ...$refs],
        ]);
        $made = (array) ($answer['data'] ?? []);

        return [
            'qr' => $made['qrData'] ?? null,
            'file' => isset($made['qrData']) ? ThaiPayCalls::keepQr($step, (string) $made['qrData'], 'QR '.$refs['reference1'])['file'] : null,
            'qr_code_id' => $made['qrCodeId'] ?? null,
            'reference' => $made['qrReference'] ?? null,
            'amount' => (float) $amount,
            ...self::lower($refs),
        ];
    }

    /**
     * Whether a QR "Bangkok Bank: make a QR" made has been paid.
     *
     * @return array<string, mixed>
     */
    private static function qrPayment(StepContext $step, Connection $bbl): array
    {
        $now = now('Asia/Bangkok');
        $refs = self::refs($step);
        $answer = self::send($step, $bbl, '/biller/v1/payment-inquiry', [
            'inquiryDate' => $now->toDateString(),
            'inquiryTime' => $now->format('H:i:s'),
            'amount' => self::amount($step),
            'qrCodeId' => SearchSteps::needs($step, 'qr_code_id', 'no QR to ask after: give the qr_code_id "Bangkok Bank: make a QR" gave'),
            'qrPromptpayInfo' => ['billerId' => self::billerId($bbl), ...$refs],
        ], sends: false);
        $one = (array) ($answer['data'] ?? []);
        $code = (string) ($one['statusCode'] ?? '');
        $paid = (array) ($one['qrPromptpayInfo'] ?? []);

        return [
            'paid' => $code === '00',
            'status' => self::STATUS[$code] ?? 'failed',
            'message' => $one['statusMesg'] ?? null,
            'paid_at' => self::at($one['transDate'] ?? null, $one['transTime'] ?? null),
            'transaction_id' => $one['transactionId'] ?? null,
            'approval_code' => $one['approvalCode'] ?? null,
            'from_bank' => $paid['fromBank'] ?? null,
            'payer' => $paid['fromName'] ?? null,
            'bank_ref' => $paid['bankRef'] ?? null,
            'raw' => $one,
        ];
    }

    /**
     * A payment to a QR the shop drew itself (not one the bank made), by
     * the day, the amount and its references.
     *
     * @return array<string, mixed>
     */
    private static function qrLookup(StepContext $step, Connection $bbl): array
    {
        $date = trim($step->text('date'));
        $answer = self::send($step, $bbl, '/biller/v1/qr-inquiry', [
            'billerId' => self::billerId($bbl),
            'amount' => self::amount($step),
            'transDate' => $date === '' ? now('Asia/Bangkok')->toDateString() : self::day($date),
            ...self::refs($step, 30),
        ], sends: false, missing: true);
        $one = (array) ($answer['data'] ?? []);

        return [
            'paid' => $one !== [],
            'amount' => is_numeric($one['amount'] ?? null) ? (float) $one['amount'] : null,
            'paid_at' => self::at($one['transDate'] ?? null, $one['transTime'] ?? null),
            'from_bank' => $one['fromBank'] ?? null,
            'payer' => $one['fromName'] ?? null,
            'bank_ref' => $one['bankRef'] ?? null,
            'approval_code' => $one['approvalCode'] ?? null,
            'channel' => self::channel($one['termType'] ?? null),
            'ref1' => $one['reference1'] ?? null,
            'ref2' => $one['reference2'] ?? null,
            'ref3' => $one['reference3'] ?? null,
            'message' => $one === [] ? ($answer['responseMesg'] ?? 'No payment like that.') : null,
        ];
    }

    /**
     * A transfer slip checked with the bank ("pull payment"), by the
     * reference in its QR code -- with the amount and first reference the
     * payment should carry, which the bank checks it against.
     *
     * @return array<string, mixed>
     */
    private static function slipVerify(StepContext $step, Connection $bbl): array
    {
        ['slip' => $slip] = Slip::input($step);
        $answer = self::send($step, $bbl, '/biller/v1/pull-payment', [
            'billerId' => self::billerId($bbl),
            'transRef' => $slip['reference'],
            'destBank' => $slip['sending_bank'] ?? '002',
            ...self::refs($step),
            'amount' => self::amount($step),
        ], sends: false, missing: true);
        $found = is_array($answer['data'] ?? null) ? $answer['data'] : null;

        if ($found === null) {
            return Slip::shape(Services::BBL, false, ['message' => $answer['responseMesg'] ?? 'Bangkok Bank has no such payment.'], $answer, $slip);
        }

        $said = Slip::fromBankRecord($found);
        // The documents set the receiver inside the sender; either way is read
        $inside = $found['sender']['receiver'] ?? null;

        if (! is_array($found['receiver'] ?? null) && is_array($inside)) {
            $said['receiver'] = ['name' => $inside['displayName'] ?? null, 'bank' => $found['receivingBank'] ?? null, 'proxy' => $found['sender']['proxy']['value'] ?? null];
        }

        return Slip::shape(Services::BBL, true, $said, $answer, $slip);
    }

    /**
     * Any call of the API, as its documents write it: signed and with the
     * connection's token.
     *
     * @return array<string, mixed>
     */
    private static function request(StepContext $step, Connection $bbl): array
    {
        $path = '/'.ltrim(SearchSteps::needs($step, 'path', 'no path to call'), '/');
        $body = trim($step->text('body'));
        $data = $body === '' ? [] : json_decode($body, true);

        if (! is_array($data)) {
            throw new StepFailed('What it sends has to be JSON: an object, like {"billerId": "…"}.');
        }

        $answer = self::send($step, $bbl, $path, $data, sends: $step->setting('sends') !== 'no', missing: true);

        return ['answer' => $answer, 'code' => $answer['responseCode'] ?? null];
    }

    // --- Settings ---

    private static function amount(StepContext $step): string
    {
        return number_format((float) ThaiPayCalls::baht($step), 2, '.', '');
    }

    /**
     * The references, as the bank takes them: the first needed, capital
     * letters and digits, up to 20 each (30 for a QR the shop drew).
     *
     * @return array{reference1: string, reference2?: string, reference3?: string}
     */
    private static function refs(StepContext $step, int $most = 20): array
    {
        $clean = function (string $name) use ($step, $most): string {
            $value = strtoupper(trim($step->text($name)));

            return preg_match('/^[A-Z0-9]{0,'.$most.'}$/', $value) ? $value : throw new StepFailed("Bangkok Bank takes only capital letters and digits in a reference, up to {$most} of them: \"{$value}\" won't do.");
        };

        return array_filter([
            'reference1' => $clean('ref1') ?: throw new StepFailed('There is no first reference: the payment is found by it.'),
            'reference2' => $clean('ref2'),
            'reference3' => $clean('ref3'),
        ]);
    }

    /**
     * @param  array<string, string>  $refs
     * @return array{ref1: string|null, ref2: string|null, ref3: string|null}
     */
    private static function lower(array $refs): array
    {
        return ['ref1' => $refs['reference1'] ?? null, 'ref2' => $refs['reference2'] ?? null, 'ref3' => $refs['reference3'] ?? null];
    }

    private static function shop(StepContext $step, Connection $bbl): string
    {
        $name = strtoupper(trim($step->text('shop')) ?: trim((string) $bbl->setting('merchant_name')));

        return $name !== '' ? mb_substr($name, 0, 50) : throw new StepFailed("There is no shop name for the QR: give \"{$bbl->name}\" one, in English.");
    }

    private static function billerId(Connection $bbl): string
    {
        $id = preg_replace('/\D/', '', (string) $bbl->setting('biller_id'));

        return strlen((string) $id) === 15 ? (string) $id : throw new StepFailed("\"{$bbl->name}\" has no biller ID: give it the 15 digits -- the tax ID and its suffix -- the bank registered.");
    }

    private static function day(string $written): string
    {
        try {
            return now('Asia/Bangkok')->parse($written)->toDateString();
        } catch (\Throwable) {
            throw new StepFailed("\"{$written}\" is not a day: write it as 2026-10-21, or today.");
        }
    }

    /**
     * A day and a time the bank gives -- 2023-09-20 and 11:54:43, Bangkok time -- in ISO 8601.
     */
    public static function at(mixed $date, mixed $time): ?string
    {
        return is_string($date) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)
            ? $date.'T'.(is_string($time) && $time !== '' ? $time : '00:00:00').'+07:00'
            : null;
    }

    /** Where a payment was made from, by the bank's terminal type. */
    public static function channel(mixed $type): ?string
    {
        return match ((string) $type) {
            '10' => 'phone (IVR)', '20' => 'kiosk', '30' => 'ATM', '40' => 'card terminal', '50' => 'counter',
            '60' => 'internet banking', '70' => 'cash deposit machine', '80' => 'mobile banking',
            default => null,
        };
    }

    // --- Calling the bank ---

    private static function connection(StepContext $step): Connection
    {
        $bbl = ThaiPayCalls::connection($step, Services::BBL, 'Bangkok Bank');

        return match (true) {
            blank($bbl->secret('consumer_key')) || blank($bbl->secret('consumer_secret')) => throw new StepFailed("\"{$bbl->name}\" has no consumer key and secret: give them on the connection."),
            blank($bbl->secret('private_key')) => throw new StepFailed("\"{$bbl->name}\" has no private key: every request to Bangkok Bank is signed with it."),
            default => $bbl,
        };
    }

    public static function base(Connection $bbl): string
    {
        return $bbl->setting('env') === 'production' ? self::PRODUCTION : self::SANDBOX;
    }

    private static function kept(Connection $bbl): string
    {
        return 'bbl-token:'.$bbl->id.':'.md5($bbl->secret('consumer_key').$bbl->secret('consumer_secret').self::base($bbl));
    }

    /**
     * An access token, kept until a minute before the day it lasts is out.
     */
    public static function token(Connection $bbl): string
    {
        if (is_string($token = Cache::get(self::kept($bbl)))) {
            return $token;
        }

        try {
            $response = Http::timeout(30)->acceptJson()->asForm()
                ->withBasicAuth((string) $bbl->secret('consumer_key'), (string) $bbl->secret('consumer_secret'))
                ->post(self::base($bbl).'/oauth/accesstoken', ['grant_type' => 'client_credentials', 'scope' => 'READ CREATE']);
        } catch (ConnectionException) {
            throw new StepFailed('Could not reach Bangkok Bank, or it did not answer in time.', retryable: true);
        }

        $token = $response->json('accessToken');

        if (! $response->successful() || ! is_string($token) || $token === '') {
            throw new StepFailed(in_array($response->status(), [400, 401], true)
                ? 'Bangkok Bank refused the consumer key and secret: check them on the connection, and that it is set to the right place (sandbox or for real).'
                : 'Bangkok Bank gave no access token: '.($response->json('responseMesg') ?? "it answered {$response->status()}."), retryable: $response->serverError());
        }

        Cache::put(self::kept($bbl), $token, max(60, (int) ($response->json('expiresIn') ?: 86400) - 60));

        return $token;
    }

    /**
     * The Signature header: the JSON sent, as the claims of a JWT signed
     * RS256 with the merchant's private key.
     */
    public static function signature(Connection $bbl, string $json): string
    {
        $part = fn (string $raw) => rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
        $signing = $part((string) json_encode(['typ' => 'JWT', 'alg' => 'RS256'])).'.'.$part($json);
        $key = openssl_pkey_get_private((string) $bbl->secret('private_key'));

        if ($key === false || ! openssl_sign($signing, $signature, $key, OPENSSL_ALGO_SHA256)) {
            throw new StepFailed("\"{$bbl->name}\"'s private key can't sign: give it the key as PEM text, from -----BEGIN PRIVATE KEY----- to its END line.");
        }

        return $signing.'.'.$part($signature);
    }

    /**
     * A call, signed. `$sends`: it makes something, so is kept as a send of
     * the step's own. `$missing`: the bank having nothing is an answer.
     *
     * @param  array<string, mixed>  $data
     * @return array<mixed>
     */
    private static function send(StepContext $step, Connection $bbl, string $path, array $data, bool $sends = true, bool $missing = false): array
    {
        $json = (string) json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $call = function () use ($bbl, $path, $json, $step) {
            try {
                return Http::timeout(30)->acceptJson()->withToken(self::token($bbl))
                    ->withHeaders([
                        'Signature' => self::signature($bbl, $json),
                        // Unique to each request, and the same if this one is tried again
                        'Request-Ref' => 'ZY'.substr(str_replace('-', '', $step->sendKey()), 0, 24).substr(md5($path), 0, 6),
                        'Transmit-Date-Time' => now('Asia/Bangkok')->format('Y-m-d\TH:i:s.vP'),
                    ])
                    ->withBody($json, 'application/json')
                    ->post(self::base($bbl).$path);
            } catch (ConnectionException) {
                throw new StepFailed('Could not reach Bangkok Bank, or it did not answer in time.', retryable: true);
            }
        };

        return self::answered($sends ? $step->deliver(Services::BBL, "POST {$path}", $step->sendKey(), $call) : $call(), $bbl, $missing);
    }

    /**
     * The bank's answer, or why there is none worth having: responseCode
     * 000 is done.
     *
     * @return array<mixed>
     *
     * @throws StepFailed
     */
    private static function answered(Response $response, Connection $bbl, bool $missing): array
    {
        $json = (array) $response->json();
        $code = (string) ($json['responseCode'] ?? '');
        $said = mb_strimwidth((string) ($json['responseMesg'] ?? "nothing it could be read by ({$response->status()})"), 0, 300, '…');

        if ($response->successful() && $code === '000') {
            return $json;
        }

        // Asked after something, the bank's "no" is the answer: not paid, not valid
        if ($missing && $response->successful() && $code !== '' && ! in_array($code, ['054', '210', '341', '888'], true)) {
            return $json;
        }

        if ($response->status() === 401) {
            Cache::forget(self::kept($bbl));
        }

        throw match (true) {
            $response->status() === 401 => new StepFailed('Bangkok Bank refused the token or the signature: check the private key is the one whose public key the bank has.', retryable: true),
            $response->status() === 403 => new StepFailed("Bangkok Bank doesn't know the biller ID: {$said}"),
            $response->status() === 429 => new StepFailed('Bangkok Bank asked to slow down.', retryable: true, retryAfter: 5),
            in_array($code, ['054', '210', '341'], true) => new StepFailed("Bangkok Bank's system isn't ready: {$said}", retryable: true),
            default => new StepFailed("Bangkok Bank said: {$said}".($code === '' ? '' : " ({$code})"), retryable: $response->serverError()),
        };
    }
}
