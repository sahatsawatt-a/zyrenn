<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\GbPrimePayCall;
use App\Support\Workflow\Steps\StepFailed;
use App\Support\Workflow\Steps\ThaiPayCalls;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * GB Prime Pay's API, one call to a step, each signed in its own way: a
 * QR by the token in its form, a status, a card charge or a recurring
 * charge by the secret key, a card made a token by the public key, and the
 * Unified API (lists, refunds, voids) by a token it gives for five minutes.
 * The wallets' pages are reached by "GB Prime Pay: pay by wallet": they
 * answer with a page for the payer, not with something to give out.
 */
final class GbPrimePay extends Plain
{
    private const DOCS = 'https://doc.gbprimepay.com';

    public function name(): string
    {
        return 'gbprimepay';
    }

    public function label(): string
    {
        return 'GB Prime Pay';
    }

    public function base(Connection $connection): string
    {
        return GbPrimePayCall::base($connection);
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        $request = Http::timeout(30)->acceptJson();

        return match (true) {
            str_starts_with($endpoint['path'], '/unified/') => $request->withHeaders(['Authorization' => $this->unifiedToken($connection)]),
            $endpoint['path'] === '/v2/tokens' => $request->withBasicAuth((string) $connection->secret('public_key'), ''),
            $endpoint['form'] ?? false => $request,
            default => $request->withBasicAuth((string) $connection->secret('secret_key'), ''),
        };
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return match (true) {
            $endpoint['form'] ?? false => ['body' => ['token' => (string) $connection->secret('token')]],
            str_starts_with($endpoint['op'], 'unified_') => ['body' => ['apiType' => strtoupper(substr($endpoint['op'], 8, 2))]],
            default => [],
        };
    }

    public function refusal(array $body): ?string
    {
        $code = $body['resultCode'] ?? null;

        return $code === null || $code === '00' ? null : trim($code.' '.($body['resultMessage'] ?? ''));
    }

    /**
     * A Unified API token, asked for with both keys.
     */
    private function unifiedToken(Connection $connection): string
    {
        $answer = ThaiPayCalls::answer('GB Prime Pay', fn () => Http::timeout(30)->acceptJson()->asJson()->post($this->base($connection).'/unified/authToken/create', [
            'secretKey' => (string) $connection->secret('secret_key'),
            'publicKey' => (string) $connection->secret('public_key'),
        ]), fn (array $body) => $this->refusal($body));

        return (string) ($answer['authToken'] ?? throw new StepFailed('GB Prime Pay gave no token for its Unified API.'));
    }

    public function endpoints(): array
    {
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $customer = [
            $body('detail', 'Detail'), $body('customerName', 'Customer name'), $body('customerEmail', 'Customer email'),
            $body('customerTelephone', 'Customer phone'), $body('customerAddress', 'Customer address'),
            $body('merchantDefined1', 'Merchant defined 1'), $body('merchantDefined2', 'Merchant defined 2'), $body('merchantDefined3', 'Merchant defined 3'),
        ];
        $form = fn (string $op, string $label, string $path, string $docs) => Fields::endpoint($op, "GB Prime Pay API: {$label}", 'POST', $path, self::DOCS.$docs, [
            $body('amount', 'Amount', ['required' => true, 'placeholder' => '150.00']),
            $body('referenceNo', 'Reference', ['required' => true, 'help' => 'Unique, at most 15.']),
            $body('backgroundUrl', 'Background URL'),
            ...$customer,
        ], 'The token is the connection\'s.', form: true);
        $unified = fn (string $type, string $label, string $part, array $fields) => Fields::endpoint('unified_'.strtolower($type), "GB Prime Pay API: {$label}", 'POST', '/unified/transaction', self::DOCS.'/unifiedAPI',
            array_map(fn (array $field) => [...$field, 'name' => "{$part}.{$field['name']}"], $fields));

        return [
            $form('qr_text', 'PromptPay QR (text)', '/v3/qrcode/text', '/qrcash'),
            $form('qr_credit_text', 'card QR (text)', '/v2/qrcredit/text', '/qrcredit'),
            $form('barcode_text', 'bill payment barcode (text)', '/v3/barcode/text', '/bill-payment'),
            ['op' => 'status', 'label' => 'GB Prime Pay API: check a payment', 'method' => 'POST', 'path' => '/v1/check_status_txn', 'docs' => self::DOCS.'/apiquery', 'fields' => [
                $body('referenceNo', 'Reference', ['required' => true]),
            ]],
            ['op' => 'card_token', 'label' => 'GB Prime Pay API: make a card a token', 'method' => 'POST', 'path' => '/v2/tokens', 'docs' => self::DOCS.'/Token-API', 'fields' => [
                $body('rememberCard', 'Remember it', ['cast' => 'bool']),
                $body('card.number', 'Card number', ['required' => true]),
                $body('card.expirationMonth', 'Expiry month', ['required' => true, 'placeholder' => '05']),
                $body('card.expirationYear', 'Expiry year', ['required' => true, 'placeholder' => '28']),
                $body('card.securityCode', 'CVV', ['required' => true]),
                $body('card.name', 'Name on the card'),
            ]],
            ['op' => 'card_charge', 'label' => 'GB Prime Pay API: charge a card token', 'method' => 'POST', 'path' => '/v2/tokens/charge', 'docs' => self::DOCS.'/full-payment-non-3d', 'fields' => [
                $body('amount', 'Amount', ['required' => true, 'cast' => 'number']),
                $body('referenceNo', 'Reference', ['required' => true]),
                $body('card.token', 'Card token', ['required' => true]),
                $body('otp', '3-D Secure', ['default' => 'N', 'options' => ['Y' => 'Yes', 'N' => 'No']]),
                $body('responseUrl', 'Response URL'), $body('backgroundUrl', 'Background URL'),
                ...$customer,
            ]],
            ['op' => 'recurring', 'label' => 'GB Prime Pay API: recurring', 'method' => 'POST', 'path' => '/v2/recurring', 'docs' => self::DOCS.'/recurring', 'fields' => [
                $body('processType', 'Do', ['required' => true, 'options' => ['I' => 'Make one', 'U' => 'Change one', 'C' => 'Stop one']]),
                $body('referenceNo', 'Reference'), $body('recurringNo', 'Recurring number'),
                $body('recurringAmount', 'Amount', ['cast' => 'number']),
                $body('recurringInterval', 'Every', ['options' => ['M' => 'Month', 'Q' => 'Quarter', 'Y' => 'Year']]),
                $body('recurringPeriod', 'On the day', ['placeholder' => '01']),
                $body('recurringCount', 'Times', ['cast' => 'number']),
                $body('allowAccumulate', 'Catch up', ['options' => ['Y' => 'Yes', 'N' => 'No']]),
                $body('cardToken', 'Card token'), $body('backgroundUrl', 'Background URL'),
            ]],
            $unified('PQ', 'list payments', 'queryTransactionRequest', [
                $body('fromDate', 'From', ['required' => true, 'auto' => 'today']), $body('toDate', 'To', ['required' => true, 'auto' => 'today']),
                $body('limit', 'At most', ['cast' => 'number']), $body('offset', 'Skip', ['cast' => 'number']),
                $body('referenceNo', 'Reference'), $body('orderBy', 'Order', ['options' => ['DESC' => 'Newest first', 'ASC' => 'Oldest first']]),
            ]),
            $unified('PR', 'refund', 'refundTransactionRequest', [
                $body('gbpReferenceNo', 'GB Prime Pay reference', ['required' => true]), $body('referenceNo', 'Reference'),
                $body('refundAmount', 'Amount', ['required' => true, 'cast' => 'number']), $body('backgroundUrl', 'Background URL'),
            ]),
            $unified('PV', 'void', 'voidTransactionRequest', [$body('gbpReferenceNo', 'GB Prime Pay reference', ['required' => true])]),
        ];
    }
}
