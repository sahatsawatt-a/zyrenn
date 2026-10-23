<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\KbankCall;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Carbon;

/**
 * KBank's K API, one call to a step: Slip Verification and Thai QR payment.
 * Signed in as KbankCall signs in (OAuth client credentials, the
 * certificate in production); a QR payment call carries the connection's
 * partner and merchant itself.
 */
final class Kbank extends Plain
{
    public function name(): string
    {
        return 'kbank';
    }

    public function label(): string
    {
        return 'KBank';
    }

    public function base(Connection $connection): string
    {
        return KbankCall::base($connection);
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return KbankCall::request($connection);
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        if (! str_starts_with($endpoint['path'], '/v1/qrpayment')) {
            return [];
        }

        return ['body' => array_filter([
            'partnerId' => (string) $connection->setting('partner_id'),
            'partnerSecret' => (string) $connection->secret('partner_secret'),
            'merchantId' => (string) $connection->setting('merchant_id'),
            'terminalId' => (string) $connection->setting('terminal_id'),
            'requestDt' => Carbon::now('Asia/Bangkok')->format('Y-m-d\TH:i:sP'),
            'qrType' => 3,
        ], fn ($one) => $one !== '')];
    }

    public function refusal(array $body): ?string
    {
        $code = $body['statusCode'] ?? null;

        return $code === null || $code === '00' || $code === '0000' ? null : trim(($body['errorCode'] ?? $code).' '.($body['errorDesc'] ?? $body['statusMessage'] ?? ''));
    }

    public function endpoints(): array
    {
        $txn = ['name' => 'partnerTxnUid', 'label' => 'Its transaction ID', 'in' => 'body', 'required' => true, 'help' => 'At most 15 letters and digits, new for each call.'];
        $of = ['name' => 'origPartnerTxnUid', 'label' => 'The payment\'s transaction ID', 'in' => 'body', 'required' => true, 'help' => 'The partnerTxnUid it was requested with.'];
        $docs = 'https://apiportal.kasikornbank.com';

        return [
            ['op' => 'slip_verify', 'label' => 'KBank API: verify a slip', 'method' => 'POST', 'path' => '/v1/verslip/kbank/verify', 'docs' => $docs, 'fields' => [
                ['name' => 'rqUID', 'label' => 'Request ID', 'in' => 'body', 'auto' => 'uuid', 'help' => 'Left empty, a new one.'],
                ['name' => 'rqDt', 'label' => 'Request time', 'in' => 'body', 'auto' => 'now', 'help' => 'Left empty, now.'],
                ['name' => 'data.sendingBank', 'label' => 'Sending bank', 'in' => 'body', 'required' => true, 'placeholder' => '{{ node("read").sending_bank }}'],
                ['name' => 'data.transRef', 'label' => 'Transaction reference', 'in' => 'body', 'required' => true, 'placeholder' => '{{ node("read").reference }}'],
            ]],
            ['op' => 'qr_request', 'label' => 'KBank API: request a Thai QR', 'method' => 'POST', 'path' => '/v1/qrpayment/request', 'docs' => $docs, 'description' => 'The partner, merchant and terminal are the connection\'s.', 'fields' => [
                $txn,
                ['name' => 'txnAmount', 'label' => 'Amount', 'in' => 'body', 'required' => true, 'placeholder' => '100.00', 'help' => 'With two decimals.'],
                ['name' => 'txnCurrencyCode', 'label' => 'Currency', 'in' => 'body', 'default' => 'THB'],
                ['name' => 'reference1', 'label' => 'Reference 1', 'in' => 'body'],
                ['name' => 'reference2', 'label' => 'Reference 2', 'in' => 'body'],
                ['name' => 'reference3', 'label' => 'Reference 3', 'in' => 'body'],
                ['name' => 'reference4', 'label' => 'Reference 4', 'in' => 'body'],
                ['name' => 'metadata', 'label' => 'Metadata', 'in' => 'body'],
            ]],
            ['op' => 'qr_inquiry', 'label' => 'KBank API: inquire a QR payment', 'method' => 'POST', 'path' => '/v1/qrpayment/v4/inquiry', 'docs' => $docs, 'fields' => [$txn, $of]],
            ['op' => 'qr_cancel', 'label' => 'KBank API: cancel a QR payment', 'method' => 'POST', 'path' => '/v1/qrpayment/cancel', 'docs' => $docs, 'fields' => [$txn, $of]],
            ['op' => 'qr_void', 'label' => 'KBank API: void a QR payment', 'method' => 'POST', 'path' => '/v1/qrpayment/void', 'docs' => $docs, 'fields' => [$txn, $of]],
        ];
    }
}
