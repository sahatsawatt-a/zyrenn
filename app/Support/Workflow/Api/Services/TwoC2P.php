<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\TwoC2PCall;
use App\Support\Workflow\Steps\TwoC2PCrypto;
use GuzzleHttp\Psr7\Utils;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;

/**
 * 2C2P's payment API (PGW v4), one call to a step. The calls that 2C2P
 * takes as a JWT -- a payment token, a payment inquiry -- are wrapped and
 * their answers opened with the merchant's secret key on the way, so the
 * step reads them as plain fields; the others are plain JSON already.
 */
final class TwoC2P extends Plain
{
    private const DOCS = 'https://developer.2c2p.com/docs';

    /** The calls 2C2P takes and answers as a JWT. */
    private const SIGNED = ['/paymentToken', '/paymentInquiry'];

    public function name(): string
    {
        return 'twoc2p';
    }

    public function label(): string
    {
        return '2C2P';
    }

    public function base(Connection $connection): string
    {
        return TwoC2PCall::base($connection);
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        $request = Http::timeout(30)->acceptJson()->asJson();

        if (! in_array($endpoint['path'], self::SIGNED, true)) {
            return $request;
        }

        $secret = (string) $connection->secret('secret_key');

        return $request
            ->withRequestMiddleware(fn (RequestInterface $sent) => $sent->withBody(Utils::streamFor((string) json_encode([
                'payload' => TwoC2PCrypto::jwt((array) json_decode((string) $sent->getBody(), true), $secret),
            ]))))
            ->withResponseMiddleware(function (ResponseInterface $answer) use ($secret) {
                $payload = json_decode((string) $answer->getBody(), true)['payload'] ?? null;
                $claims = is_string($payload) ? TwoC2PCrypto::claims($payload, $secret) : null;

                // Opened when it is 2C2P's, signed with the key; else left as it came, an error said plainly
                return $claims === null ? $answer : $answer->withBody(Utils::streamFor((string) json_encode($claims)));
            });
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return in_array($endpoint['path'], self::SIGNED, true) ? ['body' => ['merchantID' => (string) $connection->setting('merchant_id')]] : [];
    }

    public function refusal(array $body): ?string
    {
        $code = (string) ($body['respCode'] ?? '0000');

        // 0000 done; 1xxx a payment that goes on elsewhere; 2000 done, read it by inquiry; 4200 a card saved
        return preg_match('/^(0000|0001|1\d{3}|2000|2001|4200)$/', $code) === 1 ? null : trim($code.' '.($body['respDesc'] ?? ''));
    }

    public function endpoints(): array
    {
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $token = $body('paymentToken', 'Payment token', ['required' => true]);

        return [
            ['op' => 'payment_token', 'label' => '2C2P API: payment token', 'method' => 'POST', 'path' => '/paymentToken', 'docs' => self::DOCS.'/api-payment-token', 'description' => 'The merchant ID is the connection\'s.', 'fields' => [
                $body('invoiceNo', 'Invoice', ['required' => true]),
                $body('description', 'Description', ['required' => true]),
                $body('amount', 'Amount', ['required' => true, 'cast' => 'number']),
                $body('currencyCode', 'Currency', ['default' => 'THB']),
                $body('paymentChannel', 'Payment channels', ['cast' => 'list', 'placeholder' => 'CC, QR, EWALLET']),
                $body('request3DS', '3-D Secure', ['options' => ['Y' => 'Yes', 'F' => 'Force', 'N' => 'No']]),
                $body('tokenize', 'Save the card', ['cast' => 'bool']),
                $body('customerToken', 'Saved cards', ['cast' => 'list']),
                $body('paymentExpiry', 'Expires', ['placeholder' => '2026-10-21 18:00:00']),
                $body('frontendReturnUrl', 'Frontend return URL'),
                $body('backendReturnUrl', 'Backend return URL'),
                $body('userDefined1', 'User defined 1'), $body('userDefined2', 'User defined 2'), $body('userDefined3', 'User defined 3'),
                $body('userDefined4', 'User defined 4'), $body('userDefined5', 'User defined 5'),
                $body('locale', 'Locale', ['placeholder' => 'th']),
                $body('recurring', 'Recurring', ['cast' => 'bool']),
                $body('invoicePrefix', 'Recurring invoice prefix'),
                $body('recurringAmount', 'Recurring amount', ['cast' => 'number']),
                $body('recurringInterval', 'Recurring every, days', ['cast' => 'number']),
                $body('recurringCount', 'Recurring times', ['cast' => 'number']),
                $body('chargeNextDate', 'Next charge (ddMMyyyy)'),
            ]],
            ['op' => 'do_payment', 'label' => '2C2P API: do payment', 'method' => 'POST', 'path' => '/payment', 'docs' => self::DOCS.'/api-do-payment', 'fields' => [
                $token,
                $body('payment.code.channelCode', 'Channel', ['required' => true, 'placeholder' => 'PPQR']),
                $body('payment.code.agentCode', 'Agent'),
                $body('payment.code.agentChannelCode', 'Agent channel'),
                $body('payment.data.name', 'Name'),
                $body('payment.data.email', 'Email'),
                $body('payment.data.mobileNo', 'Mobile number'),
                $body('payment.data.accountNo', 'Account number', ['help' => 'For TrueMoney: the wallet\'s phone number.']),
                $body('payment.data.qrType', 'QR as', ['options' => ['RAW' => 'Its text', 'URL' => 'A picture\'s address', 'BASE64' => 'A picture, base64']]),
                $body('payment.data.customerToken', 'Saved card'),
                $body('locale', 'Locale'),
                $body('responseReturnUrl', 'Return URL'),
                $body('clientIP', 'Payer\'s IP'),
            ]],
            ['op' => 'payment_inquiry', 'label' => '2C2P API: payment inquiry', 'method' => 'POST', 'path' => '/paymentInquiry', 'docs' => self::DOCS.'/api-payment-inquiry', 'fields' => [
                $body('invoiceNo', 'Invoice', ['help' => 'Or the payment token.']),
                $body('paymentToken', 'Payment token'),
                $body('locale', 'Locale', ['default' => 'en']),
            ]],
            ['op' => 'transaction_status', 'label' => '2C2P API: transaction status', 'method' => 'POST', 'path' => '/transactionStatus', 'docs' => self::DOCS.'/api-transaction-status-inquiry', 'fields' => [
                $token,
                $body('additionalInfo', 'More detail', ['cast' => 'bool', 'default' => true]),
                $body('locale', 'Locale', ['default' => 'en']),
            ]],
            ['op' => 'cancel_transaction', 'label' => '2C2P API: cancel a transaction', 'method' => 'POST', 'path' => '/cancelTransaction', 'docs' => self::DOCS.'/api-cancel-transaction', 'fields' => [
                $token,
                $body('locale', 'Locale', ['default' => 'en']),
            ]],
        ];
    }
}
