<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\ThaiPay\Slip;
use App\Support\Workflow\Template;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * SCB's calls (developer.scb), each a kind of step of its own (ServiceKinds
 * names them; this runs them): a transfer slip checked, a Thai QR made and
 * the payment to it looked up, a payment link that opens SCB EASY and what
 * became of it -- and any other call of SCB's partner API, written out.
 *
 * Every call carries an access token from /v1/oauth/token, asked for with
 * the app's key and secret and kept until shortly before it runs out (half
 * an hour). Not yet seen working against SCB's sandbox: written from its
 * reference pages, and tested against those shapes.
 */
final class ScbCall implements Step
{
    public const SANDBOX = 'https://api-sandbox.partners.scb/partners/sandbox';

    public const PRODUCTION = 'https://api.partners.scb/partners';

    /** The event code of a payment to a Thai QR (Tag 30) the shop made: C scan B. */
    private const QR30 = '00300100';

    public function run(StepContext $step): StepResult
    {
        $scb = self::connection($step);

        return new StepResult(match ($step->node['type']) {
            'scb.slip_verify' => self::slipVerify($step, $scb),
            'scb.qr_create' => self::qrCreate($step, $scb),
            'scb.qr_payment' => self::qrPayment($step, $scb),
            'scb.app_link' => self::appLink($step, $scb),
            'scb.app_payment' => self::appPayment($step, $scb),
            'scb.request' => self::request($step, $scb),

            default => throw new StepFailed("This app doesn't know the SCB step \"{$step->node['type']}\"."),
        });
    }

    /**
     * A transfer slip checked with SCB, by the reference in its QR code:
     * the transfer as SCB has it, in the shape every slip check gives.
     *
     * @return array<string, mixed>
     */
    private static function slipVerify(StepContext $step, Connection $scb): array
    {
        ['slip' => $slip] = Slip::input($step);
        $answer = self::call($scb, 'GET', '/v1/payment/billpayment/transactions/'.rawurlencode($slip['reference']), ['sendingBank' => $slip['sending_bank'] ?? '014'], missing: true);
        $found = is_array($answer['data'] ?? null) ? $answer['data'] : null;

        if ($found === null) {
            return Slip::shape(Services::SCB, false, ['message' => self::said($answer) ?? 'SCB has no transfer by that reference.'], $answer, $slip);
        }

        return Slip::shape(Services::SCB, true, Slip::fromBankRecord($found), $answer, $slip);
    }

    /**
     * A Thai QR to pay the shop by: Tag 30, paid from any bank's app into
     * the biller ID (as a picture SCB keeps, by v2) -- or for cards (QR CS),
     * or both in one, by v1.
     *
     * @return array<string, mixed>
     */
    private static function qrCreate(StepContext $step, Connection $scb): array
    {
        $kind = (string) ($step->setting('kind') ?: 'PP');
        $amount = self::amount($step);
        $refs = self::refs($step, $scb, $kind !== 'CS');

        if ($kind === 'PP') {
            $times = trim($step->text('times'));
            $until = trim($step->text('until'));
            $answer = self::send($step, $scb, '/v2/payment/qrcode/create', array_filter([
                'qrType' => 'PP',
                'amount' => (float) $amount,
                'ppType' => 'BILLERID',
                'ppId' => self::billerId($scb),
                ...$refs,
                'numberOfTimes' => is_numeric($times) ? (int) $times : null,
                'expiryDate' => $until === '' ? null : self::until($until),
            ], fn ($value) => $value !== null && $value !== ''));
            // v2 wraps its answer once more: data.data
            $made = (array) ($answer['data']['data'] ?? $answer['data'] ?? []);

            return ['qr' => $made['qrRawData'] ?? null, 'file' => self::picture($step, $made['qrRawData'] ?? null, 'QR '.($refs['ref1'] ?? '')), 'url' => $made['url'] ?? null, 'amount' => (float) $amount, ...self::lower($refs), 'times' => $made['numberOfTimes'] ?? null, 'expires_at' => $made['expiryDate'] ?? null];
        }

        $card = [
            'invoice' => strtoupper(SearchSteps::needs($step, 'invoice', 'no invoice number for a card QR')),
            'merchantId' => self::either($step, $scb, 'merchant', 'merchant_id', 'no merchant ID for a card QR: give one here or on the connection'),
            'terminalId' => self::either($step, $scb, 'terminal', 'terminal_id', 'no terminal ID for a card QR: give one here or on the connection'),
            'csExtExpiryTime' => trim($step->text('minutes')) ?: null,
            'csNote' => trim($step->text('note')) ?: null,
        ];
        $answer = self::send($step, $scb, '/v1/payment/qrcode/create', array_filter([
            'qrType' => $kind,
            'amount' => $amount,
            ...$kind === 'PPCS' ? ['ppType' => 'BILLERID', 'ppId' => self::billerId($scb), ...$refs] : [],
            ...$card,
        ], fn ($value) => $value !== null && $value !== ''));
        $made = (array) ($answer['data'] ?? []);

        return ['qr' => $made['qrRawData'] ?? null, 'file' => self::picture($step, $made['qrRawData'] ?? null, 'QR '.$card['invoice']), 'url' => null, 'amount' => (float) $amount, ...self::lower($refs), 'invoice' => $card['invoice'], 'qr_id' => $made['qrcodeId'] ?? $made['qrId'] ?? null];
    }

    /**
     * The payments made to one of the shop's QR codes on a day, by its
     * first reference: what SCB has when its confirmation did not come.
     *
     * @return array<string, mixed>
     */
    private static function qrPayment(StepContext $step, Connection $scb): array
    {
        $date = trim($step->text('date'));
        $amount = trim($step->text('amount'));
        $answer = self::call($scb, 'GET', '/v1/payment/billpayment/inquiry', array_filter([
            'eventCode' => self::QR30,
            'transactionDate' => $date === '' ? now('Asia/Bangkok')->toDateString() : self::day($date),
            'billerId' => self::billerId($scb),
            'reference1' => strtoupper(SearchSteps::needs($step, 'ref1', 'no first reference to look the payment up by')),
            'reference2' => strtoupper(trim($step->text('ref2'))) ?: null,
            'amount' => $amount === '' ? null : number_format((float) ThaiPayCalls::baht($step, 'amount', false), 2, '.', ''),
        ]), missing: true);
        $payments = array_map(self::payment(...), array_values(array_filter((array) ($answer['data'] ?? []), is_array(...))));

        return ['paid' => $payments !== [], 'payment' => $payments[0] ?? null, 'payments' => $payments, 'count' => count($payments)];
    }

    /**
     * A payment link that opens SCB EASY on the payer's phone, the amount
     * and references filled in: their bill paid there, from an account or a
     * card. Made once, however often the step is tried.
     *
     * @return array<string, mixed>
     */
    private static function appLink(StepContext $step, Connection $scb): array
    {
        $amount = (float) self::amount($step);
        $refs = self::refs($step, $scb, true);
        $minutes = (int) ($step->setting('minutes') ?: 0);
        $back = trim($step->text('back'));
        $answer = self::send($step, $scb, '/v3/deeplink/transactions', array_filter([
            'transactionType' => 'PURCHASE',
            'transactionSubType' => ['BP'],
            'sessionValidityPeriod' => $minutes > 0 ? max(60, min(1800, $minutes * 60)) : null,
            'billPayment' => ['paymentAmount' => $amount, 'accountTo' => self::billerId($scb), ...$refs],
            'merchantMetaData' => array_filter([
                'callbackUrl' => $back ?: null,
                'merchantInfo' => trim($step->text('shop')) === '' ? null : ['name' => trim($step->text('shop'))],
            ]) ?: null,
        ], fn ($value) => $value !== null), ['channel' => 'scbeasy']);
        $made = (array) ($answer['data'] ?? []);

        return ['url' => $made['deeplinkUrl'] ?? null, 'id' => $made['transactionId'] ?? null, 'amount' => $amount, ...self::lower($refs)];
    }

    /**
     * What became of a payment link: paid or not, how, and how much.
     *
     * @return array<string, mixed>
     */
    private static function appPayment(StepContext $step, Connection $scb): array
    {
        $id = SearchSteps::needs($step, 'id', 'no payment link to look up: give the id "SCB: make an app payment link" gave');
        $answer = self::call($scb, 'GET', '/v2/transactions/'.rawurlencode($id));
        $one = (array) ($answer['data'] ?? []);
        $status = $one['statusCode'] ?? $one['status'] ?? null;
        $paid = is_numeric($one['paidAmount'] ?? null) && (float) $one['paidAmount'] > 0;

        return [
            'id' => $one['transactionId'] ?? $id,
            'paid' => $paid,
            'status' => $status,
            'amount' => is_numeric($one['paidAmount'] ?? null) ? (float) $one['paidAmount'] : null,
            'method' => match ($one['transactionMethod'] ?? null) {
                'BP' => 'account',
                'CCFA' => 'card',
                'CCIPP' => 'card in instalments',
                default => null,
            },
            'ref1' => $one['billPayment']['ref1'] ?? null,
            'ref2' => $one['billPayment']['ref2'] ?? null,
            'ref3' => $one['billPayment']['ref3'] ?? null,
            'raw' => $one,
        ];
    }

    /**
     * Any call of SCB's partner API, as its reference writes it, with the
     * connection's token.
     *
     * @return array<string, mixed>
     */
    private static function request(StepContext $step, Connection $scb): array
    {
        $method = strtoupper((string) ($step->setting('method') ?: 'GET'));
        $path = '/'.ltrim(SearchSteps::needs($step, 'path', 'no path to call'), '/');
        $params = $step->fields('params');
        $answer = $method === 'GET'
            ? self::call($scb, 'GET', $path, array_map(fn ($value) => Template::text($value), $params))
            : self::send($step, $scb, $path, $params, method: $method);

        return ['answer' => $answer, 'code' => $answer['status']['code'] ?? null];
    }

    // --- What SCB gives back ---

    /**
     * The QR kept in the Drive as a picture to send, when SCB gave its text.
     *
     * @return array<string, mixed>|null
     */
    private static function picture(StepContext $step, ?string $payload, string $named): ?array
    {
        return $payload === null || $payload === '' ? null : ThaiPayCalls::keepQr($step, $payload, $named)['file'];
    }

    /**
     * One payment to a QR, as an inquiry gives it.
     *
     * @param  array<mixed>  $one
     * @return array<string, mixed>
     */
    public static function payment(array $one): array
    {
        return [
            'id' => $one['transactionId'] ?? null,
            'amount' => is_numeric($one['amount'] ?? null) ? round((float) $one['amount'], 2) : null,
            'paid_at' => $one['transactionDateandTime'] ?? null,
            'ref1' => ($one['billPaymentRef1'] ?? '') ?: null,
            'ref2' => ($one['billPaymentRef2'] ?? '') ?: null,
            'ref3' => ($one['billPaymentRef3'] ?? '') ?: null,
            'payer' => ($one['payerName'] ?? '') ?: null,
            'payer_account' => ($one['payerAccountNumber'] ?? '') ?: null,
            'from_bank' => ($one['sendingBankCode'] ?? '') ?: null,
            'to' => ($one['payeeProxyId'] ?? '') ?: null,
            'refunded' => ($one['reverseFlag'] ?? '') === 'R',
            'slip' => ($one['fastEasySlipNumber'] ?? '') ?: null,
        ];
    }

    // --- Settings ---

    /**
     * The amount, as SCB takes it: 100.00.
     */
    private static function amount(StepContext $step): string
    {
        return number_format((float) ThaiPayCalls::baht($step), 2, '.', '');
    }

    /**
     * A QR's or a link's references, as SCB takes them: capital letters and
     * digits, up to 20 each -- the third starting with the app's prefix,
     * which tells SCB where to send the payment's confirmation.
     *
     * @return array{ref1?: string, ref2?: string, ref3?: string}
     */
    private static function refs(StepContext $step, Connection $scb, bool $needed): array
    {
        if (! $needed) {
            return [];
        }

        $clean = function (string $name) use ($step): string {
            $value = strtoupper(trim($step->text($name)));

            return preg_match('/^[A-Z0-9]{0,20}$/', $value) ? $value : throw new StepFailed("SCB takes only capital letters and digits in a reference, up to 20 of them: \"{$value}\" won't do.");
        };
        $ref3 = $clean('ref3');
        $prefix = strtoupper(trim((string) $scb->setting('ref3_prefix')));

        if ($prefix !== '' && ! str_starts_with($ref3, $prefix)) {
            $ref3 = substr($prefix.$ref3, 0, 20);
        }

        return array_filter([
            'ref1' => $clean('ref1') ?: throw new StepFailed('There is no first reference: the payment is found by it.'),
            'ref2' => $clean('ref2'),
            'ref3' => $ref3,
        ]);
    }

    /**
     * The references as a step gives them out, each there even when empty.
     *
     * @param  array<string, string>  $refs
     * @return array{ref1: string|null, ref2: string|null, ref3: string|null}
     */
    private static function lower(array $refs): array
    {
        return ['ref1' => $refs['ref1'] ?? null, 'ref2' => $refs['ref2'] ?? null, 'ref3' => $refs['ref3'] ?? null];
    }

    /**
     * The step's own setting, or else the connection's.
     */
    private static function either(StepContext $step, Connection $scb, string $setting, string $usual, string $what): string
    {
        $value = trim($step->text($setting)) ?: trim((string) $scb->setting($usual));

        return $value !== '' ? $value : throw new StepFailed("There is {$what}.");
    }

    private static function billerId(Connection $scb): string
    {
        $id = preg_replace('/\D/', '', (string) $scb->setting('biller_id'));

        return strlen((string) $id) === 15 ? (string) $id : throw new StepFailed("\"{$scb->name}\" has no biller ID: give it the 15 digits on the app's merchant profile.");
    }

    private static function day(string $written): string
    {
        try {
            return now('Asia/Bangkok')->parse($written)->toDateString();
        } catch (\Throwable) {
            throw new StepFailed("\"{$written}\" is not a day: write it as 2026-10-21, or today.");
        }
    }

    private static function until(string $written): string
    {
        try {
            return now('Asia/Bangkok')->parse($written)->format('Y-m-d H:i:s');
        } catch (\Throwable) {
            throw new StepFailed("\"{$written}\" is not a time: write it as 2026-10-21 18:00, or tomorrow.");
        }
    }

    // --- Calling SCB ---

    private static function connection(StepContext $step): Connection
    {
        $scb = ThaiPayCalls::connection($step, Services::SCB, 'SCB');

        return filled($scb->secret('api_key')) && filled($scb->secret('api_secret')) ? $scb : throw new StepFailed("\"{$scb->name}\" has no API key and secret: give them on the connection.");
    }

    /**
     * What SCB's confirmations are sent with in their address: SCB signs
     * nothing, so the address itself is the secret.
     */
    public static function hookToken(Connection $scb): string
    {
        return substr(hash_hmac('sha256', "scb-confirm:{$scb->ref_id}", (string) config('app.key')), 0, 32);
    }

    public static function base(Connection $scb): string
    {
        return $scb->setting('env') === 'production' ? self::PRODUCTION : self::SANDBOX;
    }

    /**
     * An access token for the app, kept until a minute before it runs out.
     */
    public static function token(Connection $scb): string
    {
        $key = (string) $scb->secret('api_key');
        $kept = self::kept($scb);

        if (is_string($token = Cache::get($kept))) {
            return $token;
        }

        try {
            $response = Http::timeout(30)->acceptJson()
                ->withHeaders(['resourceOwnerId' => $key, 'requestUId' => self::uid(), 'accept-language' => 'EN'])
                ->post(self::base($scb).'/v1/oauth/token', ['applicationKey' => $key, 'applicationSecret' => (string) $scb->secret('api_secret')]);
        } catch (ConnectionException) {
            throw new StepFailed('Could not reach SCB, or it did not answer in time.', retryable: true);
        }

        $token = $response->json('data.accessToken');

        if (! $response->successful() || ! is_string($token) || $token === '') {
            throw new StepFailed(in_array($response->status(), [401, 403], true)
                ? 'SCB refused the API key and secret: check them on the connection, and that it is set to the right place (sandbox or for real).'
                : 'SCB gave no access token: '.(self::said((array) $response->json()) ?? "it answered {$response->status()}."), retryable: $response->serverError());
        }

        Cache::put($kept, $token, max(60, (int) ($response->json('data.expiresIn') ?: 1800) - 60));

        return $token;
    }

    /** Where the app's token is kept: new when its key, secret or place changes. */
    private static function kept(Connection $scb): string
    {
        return 'scb-token:'.$scb->id.':'.md5($scb->secret('api_key').$scb->secret('api_secret').self::base($scb));
    }

    /**
     * A call that only asks. `$missing`: SCB having nothing there is an answer, not a failure.
     *
     * @param  array<string, mixed>  $query
     * @return array<mixed>
     */
    private static function call(Connection $scb, string $method, string $path, array $query = [], bool $missing = false): array
    {
        try {
            $response = self::http($scb)->send($method, self::base($scb).$path, ['query' => $query]);
        } catch (ConnectionException) {
            throw new StepFailed('Could not reach SCB, or it did not answer in time.', retryable: true);
        }

        return self::answered($response, $scb, $missing);
    }

    /**
     * A call that makes something, kept as a send of the step's own.
     *
     * @param  array<string, mixed>  $data
     * @param  array<string, string>  $headers
     * @return array<mixed>
     */
    private static function send(StepContext $step, Connection $scb, string $path, array $data, array $headers = [], string $method = 'POST'): array
    {
        $response = $step->deliver(Services::SCB, "{$method} {$path}", $step->sendKey(), function () use ($scb, $path, $data, $headers, $method) {
            try {
                return self::http($scb)->withHeaders($headers)->send($method, self::base($scb).$path, ['json' => $data]);
            } catch (ConnectionException) {
                throw new StepFailed('Could not reach SCB, or it did not answer in time.', retryable: true);
            }
        });

        return self::answered($response, $scb);
    }

    public static function http(Connection $scb): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->withToken(self::token($scb))->withHeaders([
            'resourceOwnerId' => (string) $scb->secret('api_key'),
            'requestUId' => self::uid(),
            'accept-language' => 'EN',
        ]);
    }

    /** What SCB asks of each request: 32 letters and digits, new each time. */
    private static function uid(): string
    {
        return bin2hex(random_bytes(16));
    }

    /**
     * SCB's answer, or why there is none worth having. SCB says how it went
     * in status.code: 1000 is done.
     *
     * @return array<mixed>
     *
     * @throws StepFailed
     */
    private static function answered(Response $response, Connection $scb, bool $missing = false): array
    {
        $json = (array) $response->json();
        $code = (int) ($json['status']['code'] ?? 0);
        $said = self::said($json) ?? "nothing it could be read by ({$response->status()})";

        if ($response->successful() && $code === 1000) {
            return $json;
        }

        if ($missing && ($response->status() === 404 || $code === 1104)) {
            return $json;
        }

        if ($response->status() === 401) {
            // A token SCB stopped taking early is asked for afresh next time
            Cache::forget(self::kept($scb));
        }

        throw match (true) {
            $response->status() === 401 => new StepFailed("SCB refused the token: {$said}", retryable: true),
            $response->status() === 403 => new StepFailed("The app may not do that: {$said} The API needs to be on the app in SCB's developer portal."),
            $response->status() === 429 => new StepFailed('SCB asked to slow down.', retryable: true, retryAfter: 5),
            in_array($code, [1101, 1102, 1103, 1105], true) => new StepFailed("SCB turned down what it was given: {$said}"),
            default => new StepFailed("SCB said: {$said}", retryable: $response->serverError() || $code >= 9700),
        };
    }

    /**
     * @param  array<mixed>  $json
     */
    private static function said(array $json): ?string
    {
        $said = $json['status']['description'] ?? $json['data']['message'] ?? null;

        return is_string($said) && $said !== '' ? mb_strimwidth($said, 0, 300, '…') : null;
    }
}
