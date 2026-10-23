<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\ScbCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * SCB's partner API (developer.scb), one call to a step: QR payments and
 * slips, SCB EASY app payments, B scan C, Alipay+ and WeChat Pay QRs, the
 * customer profile -- signed in as ScbCall signs in (its token, the API
 * key as resourceOwnerId, a requestUId each time).
 */
final class Scb extends Plain
{
    private const DOCS = 'https://developer.scb/assets/documents/api-reference-index';

    public function name(): string
    {
        return 'scb';
    }

    public function label(): string
    {
        return 'SCB';
    }

    public function base(Connection $connection): string
    {
        return ScbCall::base($connection);
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return ScbCall::http($connection);
    }

    public function refusal(array $body): ?string
    {
        $code = $body['status']['code'] ?? null;

        return $code === null || (int) $code === 1000 ? null : trim($code.' '.($body['status']['description'] ?? ''));
    }

    public function endpoints(): array
    {
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $op = fn (string $op, string $label, string $method, string $path, string $docs, array $fields = []) => Fields::endpoint($op, "SCB API: {$label}", $method, $path, self::DOCS."/{$docs}.html", $fields);
        $wallet = [
            $body('tranType', 'Type', ['required' => true, 'options' => ['A' => 'Alipay+ (picture)', 'X' => 'Alipay+ (raw data)', 'W' => 'WeChat Pay']]),
            $body('companyId', 'Company ID', ['required' => true]),
            $body('terminalId', 'Terminal ID', ['required' => true]),
            $body('outTradeNo', 'Your order ID', ['required' => true, 'help' => 'Unique, at most 20; in the sandbox it begins SCB.']),
        ];
        $refs = [
            $body('ref1', 'Reference 1', ['required' => true, 'help' => 'Capital letters and digits, at most 20.']),
            $body('ref2', 'Reference 2'),
            $body('ref3', 'Reference 3', ['help' => 'Begins with the app\'s reference 3 prefix.']),
        ];

        return [
            // QR payments: C scan B
            $op('qr_create', 'create a QR (v1)', 'POST', '/v1/payment/qrcode/create', 'qr-payments/post-qrcode-create', [
                $body('qrType', 'QR type', ['required' => true, 'options' => ['PP' => 'Thai QR (PP)', 'CS' => 'Card (CS)', 'PPCS' => 'Both (PPCS)']]),
                $body('amount', 'Amount', ['required' => true, 'placeholder' => '100.00']),
                $body('ppType', 'PromptPay type', ['default' => 'BILLERID']),
                $body('ppId', 'Biller ID', ['placeholder' => '15 digits']),
                ...$refs,
                $body('merchantId', 'Merchant ID'), $body('terminalId', 'Terminal ID'), $body('invoice', 'Invoice'),
                $body('csExtExpiryTime', 'Card QR lasts, minutes'), $body('csNote', 'Card QR note'),
            ]),
            $op('qr_create_v2', 'create a QR (v2, picture URL)', 'POST', '/v2/payment/qrcode/create', 'qr-payments/post-qrcode-create-v2', [
                $body('qrType', 'QR type', ['required' => true, 'default' => 'PP']),
                $body('amount', 'Amount', ['cast' => 'number', 'placeholder' => '100.00']),
                $body('ppType', 'PromptPay type', ['required' => true, 'default' => 'BILLERID']),
                $body('ppId', 'Biller ID', ['required' => true, 'placeholder' => '15 digits']),
                ...$refs,
                $body('numberOfTimes', 'Can be paid, times', ['cast' => 'number']),
                $body('expiryDate', 'Until', ['placeholder' => '2026-12-31 23:59:59']),
            ]),
            $op('slip_verify', 'verify a slip', 'GET', '/v1/payment/billpayment/transactions/{transRef}', 'qr-payments/get-billpayment-transactions', [
                ['name' => 'transRef', 'label' => 'Transaction reference', 'in' => 'path', 'required' => true],
                $query('sendingBank', 'Sending bank', ['required' => true, 'default' => '014', 'help' => 'Its three-digit code: 014 for SCB.']),
            ]),
            $op('billpayment_inquiry', 'find a QR payment', 'GET', '/v1/payment/billpayment/inquiry', 'qr-payments/get-billpayment-inquiry', [
                $query('eventCode', 'Event code', ['required' => true, 'default' => '00300100', 'options' => ['00300100' => 'Thai QR (C scan B)', '00300104' => 'My Prompt QR (B scan C)']]),
                $query('transactionDate', 'Transaction date', ['required' => true, 'auto' => 'today']),
                $query('billerId', 'Biller ID'), $query('reference1', 'Reference 1'), $query('reference2', 'Reference 2'),
                $query('partnerTransactionId', 'Partner transaction ID'), $query('amount', 'Amount'),
            ]),
            $op('billpayment_inquiry_v3', 'find a QR payment (v3)', 'POST', '/v3/payment/billpayment/inquiry', 'qr-payments/post-billpayment-inquiry', [
                $body('searchPayment', 'Search', ['required' => true, 'cast' => 'json', 'help' => 'The searchPayment object, as the reference sets it out (ISO 20022): paymentSearchCriteria, supplementaryData.']),
            ]),
            $op('qrcs_inquiry', 'find a card QR payment', 'GET', '/v1/payment/qrcode/creditcard/{qrId}', 'qr-payments/get-qrcs-inquiry', [
                ['name' => 'qrId', 'label' => 'QR ID', 'in' => 'path', 'required' => true],
            ]),
            $op('qr_void', 'void a QR payment', 'POST', '/v1/payment/qrcode/void', 'qr-payments/post-qrcode-void', [
                $body('channelDateTime', 'Channel date time', ['required' => true, 'auto' => 'now']),
                $body('bp.reversalType', 'Reversal type', ['default' => 'CANCELLATION_REQUEST']),
                $body('bp.bpReference', 'Bill payment reference'),
                $body('originalPaymentInformationAndReversal.originalEndToEndIdentification', 'Original end-to-end ID'),
                $body('originalPaymentInformationAndReversal.originalInstructedAmount.transactionAmount', 'Amount', ['cast' => 'number']),
                $body('originalPaymentInformationAndReversal.originalInstructedAmount.transactionCurrency', 'Currency', ['default' => 'THB']),
            ]),
            // B scan C
            $op('bscanc_pay', 'charge a customer\'s QR (B scan C)', 'POST', '/v1/payment/merchant/rtp/confirm', 'qr-payments/post-bscanc-confirm-payment', [
                $body('qrData', 'QR data', ['required' => true]),
                $body('payeeBillerId', 'Biller ID', ['required' => true]),
                $body('transactionAmount', 'Amount', ['required' => true]),
                $body('reference1', 'Reference 1', ['required' => true]), $body('reference2', 'Reference 2'), $body('reference3', 'Reference 3'),
                $body('partnerTransactionID', 'Partner transaction ID', ['required' => true, 'auto' => 'uuid']),
                $body('payeeTerminalNo', 'Terminal number'),
            ]),
            $op('bscanc_refund', 'refund a B scan C payment', 'POST', '/v1/payment/merchant/rtp/refund', 'qr-payments/post-bscanc-refund-payment', [
                $body('partnerTransactionID', 'Partner transaction ID', ['required' => true, 'help' => 'The one its payment was made with.']),
            ]),
            // SCB EASY app payments
            $op('deeplink_create', 'create an app payment link', 'POST', '/v3/deeplink/transactions', 'payment/post-deeplink-transaction', [
                ['name' => 'channel', 'label' => 'Channel', 'in' => 'header', 'required' => true, 'default' => 'scbeasy'],
                $body('transactionType', 'Transaction type', ['required' => true, 'default' => 'PURCHASE']),
                $body('transactionSubType', 'Subtypes', ['required' => true, 'cast' => 'list', 'default' => 'BP', 'help' => 'BP, CCFA, CCIPP.']),
                $body('sessionValidityPeriod', 'Lasts, seconds', ['cast' => 'number']),
                $body('billPayment.paymentAmount', 'Amount', ['cast' => 'number']),
                $body('billPayment.accountTo', 'Biller ID'),
                $body('billPayment.ref1', 'Reference 1'), $body('billPayment.ref2', 'Reference 2'), $body('billPayment.ref3', 'Reference 3'),
                $body('creditCardFullAmount', 'Card payment', ['cast' => 'json']),
                $body('installmentPaymentPlan', 'Instalment plan', ['cast' => 'json']),
                $body('merchantMetaData', 'Merchant metadata', ['cast' => 'json', 'placeholder' => '{"callbackUrl": "https://…"}']),
            ]),
            $op('transaction_get', 'get an app payment', 'GET', '/v2/transactions/{transactionId}', 'payment/retrieving-transaction-detail', [
                ['name' => 'transactionId', 'label' => 'Transaction ID', 'in' => 'path', 'required' => true],
            ]),
            // Alipay+ and WeChat Pay
            $op('ewallet_qr_create', 'create an Alipay+/WeChat Pay QR', 'POST', '/v1/payment/ewallets/qrcode/create', 'qr-payments/post-ewallets-qrcode-create', [...$wallet, $body('totalFee', 'Amount', ['required' => true, 'placeholder' => '100.00'])]),
            $op('ewallet_inquire', 'find an Alipay+/WeChat Pay payment', 'POST', '/v1/payment/ewallets/inquire', 'qr-payments/post-ewallets-inquire', $wallet),
            $op('ewallet_refund', 'refund an Alipay+/WeChat Pay payment', 'POST', '/v1/payment/ewallets/refund', 'qr-payments/post-ewallets-refund', [...$wallet, $body('totalFee', 'Amount', ['required' => true])]),
            $op('ewallet_cancel', 'cancel an Alipay+/WeChat Pay payment', 'POST', '/v1/payment/ewallets/cancel', 'qr-payments/post-ewallets-cancel', $wallet),
            // Customer
            $op('customer_profile', 'get the customer\'s profile', 'GET', '/v2/customers/profile', 'customer-profile/get-customer-profile-v2'),
        ];
    }
}
