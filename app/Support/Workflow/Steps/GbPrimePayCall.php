<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\Inbound\Hooks;
use App\Support\Workflow\Template;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * GB Prime Pay's calls (doc.gbprimepay.com), each a kind of step of its own
 * (ServiceKinds names them; this runs them): a PromptPay QR made, a payment
 * by Rabbit LINE Pay or ShopeePay asked for, whether one is paid, payments
 * listed and refunded, a saved card charged every month -- and any other
 * call, written out.
 *
 * Three keys: the token (the "customer key") makes QRs, the public key
 * goes with a payment asked for by a wallet, signed with the secret key,
 * which also asks after payments. Test keys work on globalprimepay.com,
 * live ones on gbprimepay.com: the connection says which.
 */
final class GbPrimePayCall implements Step
{
    public const TEST = 'https://api.globalprimepay.com';

    public const LIVE = 'https://api.gbprimepay.com';

    /** What a payment's status letter says. */
    public const STATUS = ['G' => 'waiting', 'A' => 'authorized', 'S' => 'paid', 'V' => 'voided', 'D' => 'declined'];

    /** The wallets a payer is sent to, to pay: their endpoints. */
    private const WALLETS = ['linepay' => '/v2/linepay', 'shopeepay' => '/v1/shopeePay'];

    public function run(StepContext $step): StepResult
    {
        $gb = self::connection($step);

        return new StepResult(match ($step->node['type']) {
            'gbprimepay.qr_create' => self::qrCreate($step, $gb),
            'gbprimepay.wallet_create' => self::walletCreate($step, $gb),
            'gbprimepay.status' => self::status($gb, SearchSteps::needs($step, 'reference', 'no reference to ask after')),
            'gbprimepay.payments' => self::payments($step, $gb),
            'gbprimepay.refund_create' => self::refund($step, $gb),
            'gbprimepay.recurring_create' => self::recurring($step, $gb, 'I'),
            'gbprimepay.recurring_cancel' => self::recurring($step, $gb, 'C'),
            'gbprimepay.request' => self::request($step, $gb),

            default => throw new StepFailed("This app doesn't know the GB Prime Pay step \"{$step->node['type']}\"."),
        });
    }

    /**
     * A PromptPay QR for one payment, kept in the Drive as a picture to send.
     * When it is paid, GB Prime Pay says so at the connection's address.
     *
     * @return array<string, mixed>
     */
    private static function qrCreate(StepContext $step, Connection $gb): array
    {
        $token = (string) $gb->secret('token');

        if ($token === '') {
            throw new StepFailed("\"{$gb->name}\" has no token (its customer key): a QR is made with it.");
        }

        $reference = self::reference($step);
        $amount = self::amount($step);
        $form = array_filter([
            'token' => $token,
            'amount' => $amount,
            'referenceNo' => $reference,
            'backgroundUrl' => self::hookUrl($gb),
            'detail' => mb_substr(trim($step->text('detail')), 0, 250) ?: null,
            'customerName' => mb_substr(trim($step->text('name')), 0, 150) ?: null,
            'customerTelephone' => preg_replace('/\D/', '', $step->text('phone')) ?: null,
            ...self::defined($step),
        ]);

        // The QR's text, drawn here; else the picture GB Prime Pay draws
        $text = self::post($step, $gb, '/v3/qrcode/text', $form);
        $qr = is_string($text['qrcode'] ?? null) && $text['qrcode'] !== '' ? $text['qrcode'] : null;
        $file = $qr !== null
            ? ThaiPayCalls::keepQr($step, $qr, "QR {$reference}")['file']
            : self::keepPicture($step, $gb, $form, "QR {$reference}.png");

        return ['reference' => $reference, 'gbp_reference' => $text['gbpReferenceNo'] ?? null, 'amount' => (float) $amount, 'qr' => $qr, 'file' => $file, 'test' => self::testing($gb)];
    }

    /**
     * A payment by Rabbit LINE Pay or ShopeePay: the address the payer goes
     * to, to pay. Signed with the secret key, as GB Prime Pay asks.
     *
     * @return array<string, mixed>
     */
    private static function walletCreate(StepContext $step, Connection $gb): array
    {
        $wallet = (string) ($step->setting('wallet') ?: 'linepay');
        $path = self::WALLETS[$wallet] ?? throw new StepFailed("GB Prime Pay has no wallet called \"{$wallet}\" here.");
        $reference = self::reference($step);
        $amount = self::amount($step);
        $back = SearchSteps::needs($step, 'back', 'no page for the payer to come back to after paying');
        $hook = self::hookUrl($gb) ?? '';
        $form = array_filter([
            'publicKey' => (string) $gb->secret('public_key'),
            'amount' => $amount,
            'referenceNo' => $reference,
            'responseUrl' => $back,
            'backgroundUrl' => $hook,
            'detail' => mb_substr(trim($step->text('detail')) ?: 'Payment '.$reference, 0, 250),
            'customerName' => mb_substr(trim($step->text('name')), 0, 150) ?: null,
            'customerTelephone' => preg_replace('/\D/', '', $step->text('phone')) ?: null,
            ...self::defined($step),
            'checksum' => self::checksum($gb, $amount.$reference.$back.$hook),
        ]);

        $response = $step->deliver(Services::GBPRIMEPAY, "POST {$path}", $step->sendKey(), function () use ($gb, $path, $form) {
            try {
                // It answers by sending the payer on: where it ends is the wallet's page
                return Http::timeout(30)->asForm()->post(self::base($gb).$path, $form);
            } catch (ConnectionException) {
                throw new StepFailed('Could not reach GB Prime Pay, or it did not answer in time.', retryable: true);
            }
        });
        $url = (string) ($response->effectiveUri() ?? '');

        if (! $response->successful() || $url === '' || str_starts_with($url, self::base($gb).$path)) {
            $said = $response->json('resultMessage') ?? "it answered {$response->status()}";

            throw new StepFailed("GB Prime Pay gave no page to pay on: {$said}.");
        }

        return ['url' => $url, 'reference' => $reference, 'amount' => (float) $amount, 'wallet' => $wallet, 'test' => self::testing($gb)];
    }

    /**
     * What has become of a payment, by its reference: GB Prime Pay keeps
     * the last day's.
     *
     * @return array<string, mixed>
     */
    public static function status(Connection $gb, string $reference): array
    {
        $answer = ThaiPayCalls::answer('GB Prime Pay', fn () => self::secret($gb)->asJson()->post(self::base($gb).'/v1/check_status_txn', ['referenceNo' => $reference]));
        $txn = is_array($answer['txn'] ?? null) ? $answer['txn'] : [];
        $letter = (string) ($txn['status'] ?? '');

        return [
            'found' => $txn !== [],
            'paid' => in_array($letter, ['A', 'S'], true),
            'status' => self::STATUS[$letter] ?? ($txn === [] ? 'not found' : $letter),
            'amount' => is_numeric($txn['amount'] ?? null) ? round((float) $txn['amount'], 2) : null,
            'reference' => $txn['referenceNo'] ?? $reference,
            'gbp_reference' => $txn['gbpReferenceNo'] ?? null,
            'name' => $txn['customerName'] ?? null,
            'email' => $txn['customerEmail'] ?? null,
            'detail' => $txn['detail'] ?? null,
            'test' => self::testing($gb),
        ];
    }

    /**
     * Payments between two days, the newest first.
     *
     * @return array<string, mixed>
     */
    private static function payments(StepContext $step, Connection $gb): array
    {
        $from = self::day(trim($step->text('from')) ?: '7 days ago');
        $to = self::day(trim($step->text('to')) ?: 'today');
        $answer = self::unified($gb, 'PQ', 'queryTransactionRequest', array_filter([
            'fromDate' => $from,
            'toDate' => $to,
            'limit' => SearchSteps::count($step, 'count', 20, 100),
            'offset' => 0,
            'referenceNo' => trim($step->text('reference')) ?: null,
            'orderBy' => 'DESC',
        ], fn ($value) => $value !== null));
        $rows = array_values(array_filter((array) ($answer['data'] ?? []), is_array(...)));
        $payments = array_map(fn (array $one) => [
            'reference' => $one['referenceNo'] ?? null,
            'gbp_reference' => $one['gbpReferenceNo'] ?? null,
            'amount' => is_numeric($one['amount'] ?? null) ? round((float) $one['amount'], 2) : null,
            'status' => self::STATUS[$one['status'] ?? ''] ?? ($one['status'] ?? null),
            'method' => self::method($one['paymentType'] ?? null),
            'fee' => is_numeric($one['fee'] ?? null) ? (float) $one['fee'] : null,
            'paid_at' => $one['transactionDate'] ?? $one['createDate'] ?? null,
        ], $rows);

        return ['payments' => $payments, 'count' => count($payments), 'test' => self::testing($gb)];
    }

    /**
     * Money given back: all of a payment, or the amount said.
     *
     * @return array<string, mixed>
     */
    private static function refund(StepContext $step, Connection $gb): array
    {
        $reference = SearchSteps::needs($step, 'reference', 'no payment to give back: give its reference');
        $gbp = trim($step->text('gbp_reference'));
        $written = trim($step->text('amount'));

        if ($gbp === '' || $written === '') {
            $found = self::status($gb, $reference);
            $gbp = $gbp ?: (string) $found['gbp_reference'];
            $written = $written ?: (string) $found['amount'];
        }

        $answer = $step->deliver(Services::GBPRIMEPAY, 'refund', $step->sendKey(), fn () => self::unified($gb, 'PR', 'refundTransactionRequest', array_filter([
            'gbpReferenceNo' => $gbp ?: throw new StepFailed('GB Prime Pay could not find that payment to give back: it keeps only the last day\'s, so give its gbp_reference too.'),
            'referenceNo' => $reference,
            'refundAmount' => round((float) $written, 2),
            'backgroundUrl' => self::hookUrl($gb),
        ], fn ($value) => $value !== null), sends: true));

        return ['reference' => $reference, 'refund_reference' => $answer['refundReferenceNo'] ?? null, 'amount' => round((float) $written, 2), 'test' => self::testing($gb)];
    }

    /**
     * A saved card charged every month, quarter or year -- or that stopped.
     * The card is a token GB Prime Pay gave with "remember the card",
     * from its card form on a page of the shop's own.
     *
     * @return array<string, mixed>
     */
    private static function recurring(StepContext $step, Connection $gb, string $process): array
    {
        $data = $process === 'C'
            ? ['processType' => 'C', 'recurringNo' => SearchSteps::needs($step, 'recurring', 'no recurring charge to stop: give its recurring number')]
            : array_filter([
                'processType' => 'I',
                'referenceNo' => self::reference($step),
                'recurringAmount' => round((float) self::amount($step), 2),
                'recurringInterval' => (string) ($step->setting('every') ?: 'M'),
                'recurringPeriod' => str_pad((string) max(1, min(28, (int) ($step->setting('day') ?: 1))), 2, '0', STR_PAD_LEFT),
                'recurringCount' => ($count = (int) ($step->setting('times') ?: 0)) > 0 ? $count : null,
                'allowAccumulate' => $step->setting('catch_up') === 'yes' ? 'Y' : 'N',
                'cardToken' => SearchSteps::needs($step, 'card', 'no card to charge: give the card token GB Prime Pay gave'),
                'backgroundUrl' => self::hookUrl($gb),
            ], fn ($value) => $value !== null);

        $answer = $step->deliver(Services::GBPRIMEPAY, 'POST /v2/recurring', $step->sendKey(), fn () => ThaiPayCalls::answer(
            'GB Prime Pay',
            fn () => self::secret($gb)->asJson()->post(self::base($gb).'/v2/recurring', $data),
            self::refused(...),
            sends: true,
        ));

        return ['recurring' => $answer['recurringNo'] ?? ($data['recurringNo'] ?? null), 'reference' => $answer['referenceNo'] ?? ($data['referenceNo'] ?? null), 'stopped' => $process === 'C', 'test' => self::testing($gb)];
    }

    /**
     * @return array<string, mixed>
     */
    private static function request(StepContext $step, Connection $gb): array
    {
        $path = '/'.ltrim(SearchSteps::needs($step, 'path', 'no path to call'), '/');
        $params = array_map(fn ($value) => Template::text($value), $step->fields('params'));
        $answer = $step->deliver(Services::GBPRIMEPAY, "POST {$path}", $step->sendKey(), fn () => ThaiPayCalls::answer(
            'GB Prime Pay',
            fn () => self::secret($gb)->asJson()->post(self::base($gb).$path, $params),
            sends: true,
        ));

        return ['answer' => $answer, 'test' => self::testing($gb)];
    }

    // --- Settings ---

    /** An amount, as GB Prime Pay takes it: 150.00. */
    private static function amount(StepContext $step): string
    {
        return number_format((float) ThaiPayCalls::baht($step), 2, '.', '');
    }

    /** The payment's own reference: at most 15 letters and digits, unique to it. */
    private static function reference(StepContext $step): string
    {
        $reference = trim($step->text('reference'));

        return preg_match('/^[A-Za-z0-9]{1,15}$/', $reference) === 1 ? $reference : throw new StepFailed("GB Prime Pay takes a reference of letters and digits, at most 15, new for each payment: \"{$reference}\" won't do.");
    }

    /**
     * @return array<string, string>
     */
    private static function defined(StepContext $step): array
    {
        $kept = [];

        foreach (array_values($step->fields('metadata')) as $at => $value) {
            if ($at < 5) {
                $kept['merchantDefined'.($at + 1)] = mb_substr(Template::text($value), 0, 250);
            }
        }

        return $kept;
    }

    private static function day(string $written): string
    {
        try {
            return now('Asia/Bangkok')->parse($written)->toDateString();
        } catch (\Throwable) {
            throw new StepFailed("\"{$written}\" is not a day: write it as 2026-10-21, or 7 days ago.");
        }
    }

    /** How a payment was made, by GB Prime Pay's letter for it. */
    public static function method(mixed $letter): ?string
    {
        return match ((string) $letter) {
            'C' => 'card', 'R' => 'recurring card', 'I' => 'instalments', 'Q' => 'promptpay', 'B' => 'bill payment',
            'W' => 'wechat pay', 'L' => 'rabbit line pay', 'T' => 'truemoney', 'M' => 'mobile banking', 'D' => 'direct debit',
            'S' => 'shopeepay', 'A' => 'alipay',
            default => null,
        };
    }

    // --- Calling GB Prime Pay ---

    private static function connection(StepContext $step): Connection
    {
        $gb = ThaiPayCalls::connection($step, Services::GBPRIMEPAY, 'GB Prime Pay');

        return filled($gb->secret('secret_key')) ? $gb : throw new StepFailed("\"{$gb->name}\" has no secret key: give it one on the connection.");
    }

    public static function testing(Connection $gb): bool
    {
        return $gb->setting('env') !== 'production';
    }

    public static function base(Connection $gb): string
    {
        return self::testing($gb) ? self::TEST : self::LIVE;
    }

    /**
     * What GB Prime Pay's word of a payment is sent with in its address: it
     * signs nothing, so the address is the secret -- and each payment is
     * asked after before a workflow starts on it.
     */
    public static function hookToken(Connection $gb): string
    {
        return substr(hash_hmac('sha256', "gbprimepay-paid:{$gb->ref_id}", (string) config('app.key')), 0, 32);
    }

    public static function hookUrl(Connection $gb): ?string
    {
        return Hooks::url('gbprimepay/'.$gb->ref_id.'/'.self::hookToken($gb));
    }

    /** The checksum GB Prime Pay asks of a payment: HMAC-SHA256 of its fields, with the secret key. */
    public static function checksum(Connection $gb, string $fields): string
    {
        return hash_hmac('sha256', $fields, (string) $gb->secret('secret_key'));
    }

    private static function secret(Connection $gb): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->withBasicAuth((string) $gb->secret('secret_key'), '');
    }

    /**
     * A form posted, kept as a send of the step's own.
     *
     * @param  array<string, mixed>  $form
     * @return array<mixed>
     */
    private static function post(StepContext $step, Connection $gb, string $path, array $form): array
    {
        return $step->deliver(Services::GBPRIMEPAY, "POST {$path}", $step->sendKey(), fn () => ThaiPayCalls::answer(
            'GB Prime Pay',
            fn () => Http::timeout(30)->acceptJson()->asForm()->post(self::base($gb).$path, $form),
            self::refused(...),
        ));
    }

    /**
     * A call of the Unified API: a token for five minutes, then the call.
     *
     * @param  array<string, mixed>  $request
     * @return array<mixed>
     */
    private static function unified(Connection $gb, string $type, string $part, array $request, bool $sends = false): array
    {
        $token = ThaiPayCalls::answer('GB Prime Pay', fn () => Http::timeout(30)->acceptJson()->asJson()->post(self::base($gb).'/unified/authToken/create', [
            'secretKey' => (string) $gb->secret('secret_key'),
            'publicKey' => (string) $gb->secret('public_key'),
        ]), self::refused(...));

        return ThaiPayCalls::answer('GB Prime Pay', fn () => Http::timeout(30)->acceptJson()->asJson()
            ->withHeaders(['Authorization' => (string) ($token['authToken'] ?? '')])
            ->post(self::base($gb).'/unified/transaction', ['apiType' => $type, $part => $request]), self::refused(...), $sends);
    }

    /**
     * What a 200 says went wrong: GB Prime Pay says so in resultCode, 00 when it went through.
     *
     * @param  array<string, mixed>  $body
     */
    private static function refused(array $body): ?string
    {
        $code = (string) ($body['resultCode'] ?? '00');

        return $code === '00' ? null : (($body['resultMessage'] ?? 'it was refused')." ({$code})");
    }

    /**
     * The QR as GB Prime Pay draws it, when it gave no text to draw it from.
     *
     * @param  array<string, mixed>  $form
     * @return array<string, mixed>|null
     */
    private static function keepPicture(StepContext $step, Connection $gb, array $form, string $name): ?array
    {
        try {
            /** @var Response $response */
            $response = Http::timeout(30)->asForm()->post(self::base($gb).'/v3/qrcode', $form);
        } catch (ConnectionException) {
            return null;
        }

        if (! $response->successful() || ! str_starts_with((string) $response->header('Content-Type'), 'image/')) {
            return null;
        }

        return QrPictures::keep($step, $response->body(), $name);
    }
}
