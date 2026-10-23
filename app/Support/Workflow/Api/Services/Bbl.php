<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\BblCall;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Psr\Http\Message\RequestInterface;

/**
 * Bangkok Bank's QR Payment API (apiportal.bangkokbank.com), one call to a
 * step: QRs made and asked after, slips pulled, refunds verified, advised
 * and reversed. Signed in as BblCall signs in: its token, and each body as
 * the claims of a JWT signed with the merchant's private key -- made from
 * the body as it is sent, whatever "More" added to it.
 */
final class Bbl extends Plain
{
    private const DOCS = 'https://apiportal.bangkokbank.com/en/api/qr-payment/api-documents';

    public function name(): string
    {
        return 'bbl';
    }

    public function label(): string
    {
        return 'Bangkok Bank';
    }

    public function base(Connection $connection): string
    {
        return BblCall::base($connection);
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->withToken(BblCall::token($connection))
            ->withRequestMiddleware(fn (RequestInterface $request) => $request
                ->withHeader('Signature', BblCall::signature($connection, (string) $request->getBody()))
                ->withHeader('Request-Ref', 'ZY'.strtoupper(Str::random(24)))
                ->withHeader('Transmit-Date-Time', now('Asia/Bangkok')->format('Y-m-d\TH:i:s.vP')));
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        $biller = (string) $connection->setting('biller_id');

        return $biller === '' ? [] : ['body' => match (true) {
            in_array($endpoint['op'], ['qr_inquiry', 'pull_payment'], true) => ['billerId' => $biller],
            default => ['qrPromptpayInfo' => ['billerId' => $biller]],
        }];
    }

    public function refusal(array $body): ?string
    {
        $code = $body['responseCode'] ?? null;

        return $code === null || $code === '000' ? null : trim($code.' '.($body['responseMesg'] ?? ''));
    }

    public function endpoints(): array
    {
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $amount = $body('amount', 'Amount', ['required' => true, 'placeholder' => '500.00', 'help' => 'Two decimals: 500.00.']);
        $refs = fn (string $at) => [
            $body("{$at}reference1", 'Reference 1', ['required' => true, 'help' => 'Capital letters and digits.']),
            $body("{$at}reference2", 'Reference 2'),
            $body("{$at}reference3", 'Reference 3'),
        ];
        $refund = [
            $body('transDate', 'Paid on', ['required' => true, 'placeholder' => '2026-10-21']),
            $body('transTime', 'At', ['required' => true, 'placeholder' => '15:21:35']),
            $amount,
            $body('approvalCode', 'Approval code', ['required' => true]),
            $body('cardNetworkCode', 'Card network', ['required' => true, 'default' => '01']),
            ...$refs('qrPromptpayInfo.'),
        ];
        $op = fn (string $op, string $label, string $path, array $fields, ?string $description = null) => Fields::endpoint($op, "Bangkok Bank API: {$label}", 'POST', $path, self::DOCS, $fields, $description);

        return [
            $op('qr_generate', 'make a QR', '/biller/v1/qr-generate', [
                $body('requestDate', 'Date', ['required' => true, 'auto' => 'today']),
                $body('requestTime', 'Time', ['required' => true, 'placeholder' => '17:50:50']),
                $body('merchantName', 'Shop name', ['required' => true, 'help' => 'In English.']),
                $body('merchantCountry', 'Country', ['required' => true, 'default' => 'TH']),
                $amount,
                $body('cardNetworkPermList', 'Card networks', ['required' => true, 'cast' => 'json', 'default' => '[{"cardNetworkPerm": "01"}]']),
                ...$refs('qrPromptpayInfo.'),
            ], 'The biller ID is the connection\'s.'),
            $op('payment_inquiry', 'is a QR paid', '/biller/v1/payment-inquiry', [
                $body('inquiryDate', 'Date', ['required' => true, 'auto' => 'today']),
                $body('inquiryTime', 'Time', ['required' => true, 'placeholder' => '17:57:50']),
                $amount,
                $body('qrCodeId', 'QR code ID', ['required' => true]),
                ...$refs('qrPromptpayInfo.'),
            ]),
            $op('qr_inquiry', 'find a payment to my QR', '/biller/v1/qr-inquiry', [
                $amount,
                $body('transDate', 'Paid on', ['required' => true, 'auto' => 'today']),
                ...$refs(''),
            ]),
            $op('pull_payment', 'pull a payment by its slip', '/biller/v1/pull-payment', [
                $body('transRef', 'Slip reference', ['required' => true]),
                $body('destBank', 'Payer\'s bank', ['required' => true, 'placeholder' => '002']),
                ...$refs(''),
                $amount,
            ]),
            $op('refund_verification', 'check a refund can be made', '/biller/v1/refund/verification', $refund),
            $op('refund_advice', 'make a refund', '/biller/v1/refund/advice', $refund),
            $op('refund_reversal', 'reverse a refund', '/biller/v1/refund/reversal', $refund),
        ];
    }
}
