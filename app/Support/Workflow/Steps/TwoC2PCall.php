<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\Inbound\Hooks;
use App\Support\Workflow\Template;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * 2C2P's payment gateway (PGW v4, developer.2c2p.com), each call a kind of
 * step of its own (ServiceKinds names them; this runs them): a payment page
 * for every way the merchant takes, one way paid straight away -- a
 * PromptPay QR, TrueMoney, Rabbit LINE Pay, ShopeePay, a bank's app -- a
 * payment read, refunded, and a card charged on a schedule from a payment
 * page, and stopped.
 *
 * Payments are JWTs signed with the merchant's secret key; refunds and
 * recurring changes go to the maintenance API encrypted to 2C2P's public
 * key and signed with the merchant's private key (TwoC2PCrypto).
 */
final class TwoC2PCall implements Step
{
    public const SANDBOX = 'https://sandbox-pgw.2c2p.com';

    public const PRODUCTION = 'https://pgw.2c2p.com';

    public const MAINTENANCE_SANDBOX = 'https://demo2.2c2p.com/2C2PFrontend/PaymentAction/2.0/action';

    public const MAINTENANCE_PRODUCTION = 'https://t.2c2p.com/PaymentAction/2.0/action';

    /** A payment's respCode, in words. */
    public const STATUS = ['0000' => 'paid', '0001' => 'pending', '0003' => 'cancelled', '0004' => 'needs 3-D Secure', '2001' => 'in progress', '2002' => 'not found', '2003' => 'failed', '4200' => 'card saved'];

    /** The ways a payment can be made straight away, as 2C2P names their channels. */
    public const CHANNELS = [
        'PPQR' => 'PromptPay QR',
        'TRUEMONEY' => 'TrueMoney',
        'LINE' => 'Rabbit LINE Pay',
        'SHPPAY' => 'ShopeePay',
        'THKBANK' => 'K PLUS',
        'THSCB' => 'SCB EASY',
        'THBBL' => 'Bualuang mBanking',
        'THBAY' => 'KMA (Krungsri)',
        'THKTB' => 'Krungthai NEXT',
    ];

    public function run(StepContext $step): StepResult
    {
        $c2p = self::connection($step);

        return new StepResult(match ($step->node['type']) {
            'twoc2p.page_create' => self::pageCreate($step, $c2p),
            'twoc2p.pay_create' => self::payCreate($step, $c2p),
            'twoc2p.payment' => self::payment($c2p, SearchSteps::needs($step, 'invoice', 'no invoice to read: give its invoice number')),
            'twoc2p.refund_create' => self::refund($step, $c2p),
            'twoc2p.recurring_create' => self::pageCreate($step, $c2p, recurring: true),
            'twoc2p.recurring_stop' => self::recurringStop($step, $c2p),

            default => throw new StepFailed("This app doesn't know the 2C2P step \"{$step->node['type']}\"."),
        });
    }

    /**
     * A payment page on 2C2P, for every way the merchant takes -- or those
     * chosen. With recurring: the card paid by is charged again on a schedule.
     *
     * @return array<string, mixed>
     */
    private static function pageCreate(StepContext $step, Connection $c2p, bool $recurring = false): array
    {
        $channels = array_values(array_filter(array_map('trim', explode(',', (string) ($step->setting('channels') ?: '')))));
        $made = self::token($step, $c2p, [
            'paymentChannel' => $recurring ? ['CC'] : $channels,
            ...$recurring ? self::schedule($step) : [],
        ]);

        return [
            'url' => $made['webPaymentUrl'] ?? null,
            'token' => $made['paymentToken'] ?? null,
            'invoice' => $made['invoiceNo'],
            'amount' => (float) $made['amount'],
            'test' => self::testing($c2p),
        ];
    }

    /**
     * A payment by one way straight away: a PromptPay QR kept in the Drive
     * as a picture to send, or the address or app link the payer goes to.
     *
     * @return array<string, mixed>
     */
    private static function payCreate(StepContext $step, Connection $c2p): array
    {
        $channel = (string) ($step->setting('channel') ?: 'PPQR');

        if (! isset(self::CHANNELS[$channel])) {
            throw new StepFailed("2C2P has no way to pay called \"{$channel}\" here.");
        }

        $made = self::token($step, $c2p, ['paymentChannel' => [$channel]]);
        $phone = preg_replace('/\D/', '', $step->text('phone')) ?? '';
        $answer = self::plain($c2p, '/payment', array_filter([
            'paymentToken' => $made['paymentToken'] ?? throw new StepFailed('2C2P gave no payment token.'),
            'locale' => 'en',
            'responseReturnUrl' => trim($step->text('back')) ?: null,
            'payment' => [
                'code' => ['channelCode' => $channel],
                'data' => array_filter([
                    'name' => trim($step->text('name')) ?: 'Customer',
                    'email' => trim($step->text('email')) ?: null,
                    'accountNo' => $channel === 'TRUEMONEY' ? ($phone ?: throw new StepFailed('TrueMoney needs the payer\'s phone number.')) : null,
                    'qrType' => $channel === 'PPQR' ? 'RAW' : null,
                ]),
            ],
        ]));
        $code = (string) ($answer['respCode'] ?? '');

        if (! in_array($code, ['1000', '1001', '1002', '1004', '1005', '2000'], true)) {
            throw new StepFailed('2C2P said: '.($answer['respDesc'] ?? 'nothing it could be read by')." ({$code})");
        }

        $data = is_string($answer['data'] ?? null) ? $answer['data'] : null;
        $type = $answer['type'] ?? null;
        // The QR's text, from its extras or as the data asked for; else its picture
        $isQr = $channel === 'PPQR';
        $qr = $isQr ? ($answer['extras']['qrData'] ?? ($type === 'RAW' ? $data : null)) : null;
        $file = match (true) {
            $qr !== null => ThaiPayCalls::keepQr($step, (string) $qr, "QR {$made['invoiceNo']}")['file'],
            $isQr && $type === 'BASE64' && $data !== null => QrPictures::keep($step, (string) base64_decode($data, true), "QR {$made['invoiceNo']}.png"),
            default => null,
        };

        return [
            'invoice' => $made['invoiceNo'],
            'amount' => (float) $made['amount'],
            'channel' => $channel,
            'qr' => $qr,
            'file' => $file,
            // Where the payer goes: a page, or an app's own link
            'url' => $isQr ? ($type === 'URL' ? $data : null) : $data,
            'test' => self::testing($c2p),
        ];
    }

    /**
     * A payment as 2C2P has it, by its invoice number.
     *
     * @return array<string, mixed>
     */
    public static function payment(Connection $c2p, string $invoice): array
    {
        return self::shape(self::jwtCall($c2p, '/paymentInquiry', ['merchantID' => self::merchant($c2p), 'invoiceNo' => $invoice, 'locale' => 'en'], ['0000', '0001', '0003', '0004', '2001', '2002', '2003', '4200']), $c2p);
    }

    /**
     * A payment as a step and its trigger give it out.
     *
     * @param  array<string, mixed>  $one
     * @return array<string, mixed>
     */
    public static function shape(array $one, Connection $c2p): array
    {
        $code = (string) ($one['respCode'] ?? '');
        $at = (string) ($one['transactionDateTime'] ?? '');

        return [
            'invoice' => $one['invoiceNo'] ?? null,
            'paid' => $code === '0000',
            'status' => self::STATUS[$code] ?? 'failed',
            'message' => $one['respDesc'] ?? null,
            'amount' => is_numeric($one['amount'] ?? null) ? round((float) $one['amount'], 2) : null,
            'currency' => $one['currencyCode'] ?? null,
            'channel' => $one['channelCode'] ?? null,
            'agent' => $one['agentCode'] ?? null,
            'paid_at' => preg_match('/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/', $at, $m) === 1 ? "{$m[1]}-{$m[2]}-{$m[3]}T{$m[4]}:{$m[5]}:{$m[6]}+07:00" : null,
            'reference' => $one['referenceNo'] ?? null,
            'tran_ref' => $one['tranRef'] ?? null,
            'account' => $one['accountNo'] ?? $one['cardNo'] ?? null,
            'card_token' => $one['customerToken'] ?? null,
            'recurring' => $one['recurringUniqueID'] ?? null,
            'user_defined' => array_values(array_filter([$one['userDefined1'] ?? null, $one['userDefined2'] ?? null, $one['userDefined3'] ?? null, $one['userDefined4'] ?? null, $one['userDefined5'] ?? null], fn ($value) => $value !== null && $value !== '')),
            'test' => self::testing($c2p),
        ];
    }

    /**
     * Money given back on a settled payment: all of it, or the amount said.
     *
     * @return array<string, mixed>
     */
    private static function refund(StepContext $step, Connection $c2p): array
    {
        $invoice = SearchSteps::needs($step, 'invoice', 'no payment to give back: give its invoice number');
        $written = trim($step->text('amount'));
        $amount = $written === '' ? (float) (self::payment($c2p, $invoice)['amount'] ?? 0) : (float) ThaiPayCalls::baht($step);
        $answer = $step->deliver(Services::TWOC2P, 'refund', $step->sendKey(), fn () => self::maintain($c2p, 'PaymentProcessRequest', [
            'version' => '4.3',
            'timeStamp' => now('Asia/Bangkok')->format('dmyHis'),
            'merchantID' => self::merchant($c2p),
            'invoiceNo' => $invoice,
            'actionAmount' => number_format($amount, 2, '.', ''),
            'processType' => 'R',
            'idempotencyID' => $step->sendKey(),
        ]));

        return [
            'invoice' => $invoice,
            'amount' => is_numeric($answer['amount'] ?? null) ? (float) $answer['amount'] : $amount,
            'status' => match ($answer['status'] ?? null) {
                'RF' => 'refunded', 'RP' => 'pending', 'RR' => 'rejected', default => $answer['status'] ?? null,
            },
            'refund_reference' => $answer['refundReferenceNo'] ?? null,
            'test' => self::testing($c2p),
        ];
    }

    /**
     * A card's charges on a schedule stopped, by the recurring ID its first
     * payment gave: asked after first, for the amount the change must carry.
     *
     * @return array<string, mixed>
     */
    private static function recurringStop(StepContext $step, Connection $c2p): array
    {
        $id = SearchSteps::needs($step, 'recurring', 'no recurring payment to stop: give its recurring ID');
        $request = fn (string $process, array $more = []) => self::maintain($c2p, 'RecurringMaintenanceRequest', [
            'version' => '2.4',
            'timeStamp' => now('Asia/Bangkok')->format('dmyHis'),
            'merchantID' => self::merchant($c2p),
            'recurringUniqueID' => $id,
            'processType' => $process,
            ...$more,
        ]);
        $now = $request('I');
        $step->deliver(Services::TWOC2P, 'recurring stop', $step->sendKey(), fn () => $request('U', ['recurringStatus' => 'N', 'amount' => (string) ($now['amount'] ?? '')]));

        return ['recurring' => $id, 'stopped' => true, 'test' => self::testing($c2p)];
    }

    // --- Settings ---

    /**
     * The schedule a recurring payment page charges the card on.
     *
     * @return array<string, mixed>
     */
    private static function schedule(StepContext $step): array
    {
        $first = trim($step->text('first'));

        return array_filter([
            'recurring' => true,
            'invoicePrefix' => substr(preg_replace('/[^A-Za-z0-9]/', '', $step->text('prefix')) ?: 'zy'.now()->format('ymdHis'), 0, 15),
            'recurringAmount' => round((float) (ThaiPayCalls::baht($step, 'recurring_amount', false) ?? ThaiPayCalls::baht($step)), 2),
            'recurringInterval' => max(1, min(365, (int) ($step->setting('every') ?: 30))),
            'recurringCount' => max(0, (int) ($step->setting('times') ?: 0)),
            'allowAccumulate' => false,
            'chargeNextDate' => $first === '' ? null : now('Asia/Bangkok')->parse($first)->format('dmY'),
        ], fn ($value) => $value !== null);
    }

    /**
     * A payment token asked for: the invoice, its amount and the step's
     * own fields, with what the kind of payment adds.
     *
     * @param  array<string, mixed>  $more
     * @return array<string, mixed>
     */
    private static function token(StepContext $step, Connection $c2p, array $more): array
    {
        $invoice = preg_replace('/[^A-Za-z0-9]/', '', $step->text('invoice')) ?: 'ZY'.strtoupper(substr(str_replace('-', '', $step->sendKey()), 0, 18));
        $amount = round((float) ThaiPayCalls::baht($step), 2);
        $minutes = (int) ($step->setting('minutes') ?: 0);
        $defined = [];

        foreach (array_values($step->fields('metadata')) as $at => $value) {
            if ($at < 5) {
                $defined['userDefined'.($at + 1)] = mb_substr(Template::text($value), 0, 150);
            }
        }

        $claims = array_filter([
            'merchantID' => self::merchant($c2p),
            'invoiceNo' => substr($invoice, 0, 20),
            'description' => htmlspecialchars(trim($step->text('description')) ?: "Invoice {$invoice}"),
            'amount' => $amount,
            'currencyCode' => 'THB',
            'frontendReturnUrl' => trim($step->text('back')) ?: null,
            'backendReturnUrl' => self::hookUrl($c2p),
            'paymentExpiry' => $minutes > 0 ? now('Asia/Bangkok')->addMinutes($minutes)->format('Y-m-d H:i:s') : null,
            ...$defined,
            ...$more,
        ], fn ($value) => $value !== null && $value !== []);

        $made = $step->deliver(Services::TWOC2P, 'POST /paymentToken', $step->sendKey(), fn () => self::jwtCall($c2p, '/paymentToken', $claims, ['0000']));

        return [...$made, 'invoiceNo' => $claims['invoiceNo'], 'amount' => $amount];
    }

    // --- Calling 2C2P ---

    private static function connection(StepContext $step): Connection
    {
        $c2p = ThaiPayCalls::connection($step, Services::TWOC2P, '2C2P');

        return filled($c2p->secret('secret_key')) && filled($c2p->setting('merchant_id')) ? $c2p : throw new StepFailed("\"{$c2p->name}\" needs its merchant ID and secret key: give them on the connection.");
    }

    public static function testing(Connection $c2p): bool
    {
        return $c2p->setting('env') !== 'production';
    }

    private static function merchant(Connection $c2p): string
    {
        return (string) $c2p->setting('merchant_id');
    }

    public static function base(Connection $c2p): string
    {
        $version = preg_match('/^4\.\d$/', (string) $c2p->setting('version')) === 1 ? $c2p->setting('version') : '4.3';

        return (self::testing($c2p) ? self::SANDBOX : self::PRODUCTION)."/payment/{$version}";
    }

    /**
     * What 2C2P's word of a payment is sent with in its address. It signs
     * that word with the secret key besides, which is checked too.
     */
    public static function hookToken(Connection $c2p): string
    {
        return substr(hash_hmac('sha256', "twoc2p-paid:{$c2p->ref_id}", (string) config('app.key')), 0, 32);
    }

    public static function hookUrl(Connection $c2p): ?string
    {
        return Hooks::url('twoc2p/'.$c2p->ref_id.'/'.self::hookToken($c2p));
    }

    /**
     * A call wrapped as 2C2P's payment API takes it: a JWT of the request,
     * answered with a JWT -- both signed with the secret key.
     *
     * @param  array<string, mixed>  $claims
     * @param  list<string>  $fine  the respCodes that are an answer
     * @return array<string, mixed>
     */
    private static function jwtCall(Connection $c2p, string $path, array $claims, array $fine): array
    {
        $secret = (string) $c2p->secret('secret_key');
        $body = ThaiPayCalls::answer('2C2P', fn () => Http::timeout(30)->acceptJson()->asJson()->post(self::base($c2p).$path, ['payload' => TwoC2PCrypto::jwt($claims, $secret)]));
        $answer = isset($body['payload'])
            ? (TwoC2PCrypto::claims((string) $body['payload'], $secret) ?? throw new StepFailed('2C2P\'s answer is not signed with this secret key: check it on the connection.'))
            : $body;
        $code = (string) ($answer['respCode'] ?? '');

        return in_array($code, $fine, true) ? $answer : throw new StepFailed('2C2P said: '.($answer['respDesc'] ?? 'nothing it could be read by')." ({$code})", retryable: $code === '0999');
    }

    /**
     * A call of the payment API that takes plain JSON.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    private static function plain(Connection $c2p, string $path, array $data): array
    {
        return ThaiPayCalls::answer('2C2P', fn () => Http::timeout(30)->acceptJson()->asJson()->post(self::base($c2p).$path, $data), sends: true);
    }

    /**
     * A request of the maintenance API: XML, encrypted and signed; its
     * answer opened the same way, and its fields read.
     *
     * @param  array<string, string>  $fields
     * @return array<string, string>
     */
    private static function maintain(Connection $c2p, string $root, array $fields): array
    {
        $theirs = (string) $c2p->secret('their_certificate');
        $ours = (string) $c2p->secret('private_key');

        if ($theirs === '' || $ours === '') {
            throw new StepFailed("\"{$c2p->name}\" needs 2C2P's public key and the merchant private key for refunds and recurring changes: give them on the connection.");
        }

        $xml = "<{$root}>".implode('', array_map(fn (string $name, string $value) => "<{$name}>".htmlspecialchars($value, ENT_XML1)."</{$name}>", array_keys($fields), $fields))."</{$root}>";

        try {
            $sealed = TwoC2PCrypto::seal($xml, $theirs, $ours);
            $response = Http::timeout(30)->withBody($sealed, 'text/plain')->post(self::testing($c2p) ? self::MAINTENANCE_SANDBOX : self::MAINTENANCE_PRODUCTION);
            $opened = TwoC2PCrypto::open($response->body(), $theirs, $ours);
        } catch (ConnectionException) {
            throw new StepFailed('Could not reach 2C2P, or it did not answer in time.', retryable: true);
        } catch (RuntimeException $e) {
            throw new StepFailed($e->getMessage());
        }

        $read = simplexml_load_string($opened, options: LIBXML_NONET);
        $answer = $read === false ? [] : array_map('strval', (array) $read);
        $code = $answer['respCode'] ?? '';

        return $code === '00' ? $answer : throw new StepFailed('2C2P said: '.($answer['respDesc'] ?? $answer['respReason'] ?? 'nothing it could be read by')." ({$code})");
    }
}
