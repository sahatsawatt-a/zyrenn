<?php

namespace App\Support\Workflow\Inbound\Envelope;

use App\Support\ThaiPay\Banks;
use App\Support\Workflow\Steps\BblCall;
use App\Support\Workflow\Steps\StripeCall;

/**
 * Envelope: what came in about a payment -- from Stripe, from a bank (SCB,
 * Bangkok Bank, KBank) or from a payment gateway -- in the common shape,
 * a bank's and a gateway's in the same names.
 */
trait ReadsPayments
{
    /**
     * Something that happened on a Stripe account, as its webhook tells it:
     * the event's type (checkout.session.completed, ...) and the thing it is
     * about -- a checkout, a payment, an invoice, a subscription -- with how
     * much, who paid, and a line saying what happened. The whole of it is in
     * object, unless it is too big to keep.
     *
     * @param  array<string, mixed>  $event
     * @return array<string, mixed>
     */
    public static function stripe(array $event): array
    {
        $object = is_array($event['data']['object'] ?? null) ? $event['data']['object'] : [];
        $at = fn (string $path) => data_get($object, $path);
        $kind = (string) ($at('object') ?? '');
        $type = (string) $event['type'];
        $live = (bool) ($event['livemode'] ?? false);
        $money = StripeCall::amount($at('amount_total') ?? $at('amount_paid') ?? $at('amount_received') ?? $at('amount_refunded') ?? $at('amount') ?? $at('amount_due'), $at('currency'));
        $email = $at('customer_details.email') ?? $at('customer_email') ?? $at('receipt_email') ?? $at('billing_details.email');
        $name = $at('customer_details.name') ?? $at('customer_name') ?? $at('billing_details.name');
        $customer = is_string($at('customer')) ? $at('customer') : $at('customer.id');
        $how = $money['amount'] === null ? '' : ' of '.number_format((float) $money['amount'], $money['amount'] == (int) $money['amount'] ? 0 : 2).' '.strtoupper((string) $money['currency']);
        $who = is_string($email) ? " from {$email}" : (is_string($name) ? " from {$name}" : '');
        $what = match (true) {
            str_starts_with($type, 'checkout.session.') && str_ends_with($type, 'failed') => "A checkout payment{$how} failed{$who}",
            str_starts_with($type, 'checkout.session.') => "A checkout{$how} was paid{$who}",
            $type === 'payment_intent.succeeded' => "A payment{$how} came in{$who}",
            $type === 'payment_intent.payment_failed' => "A payment{$how} failed{$who}: ".($at('last_payment_error.message') ?? 'no reason given'),
            $type === 'invoice.paid' => 'Invoice '.($at('number') ?? '')."{$how} was paid{$who}",
            $type === 'invoice.payment_failed' => 'Paying invoice '.($at('number') ?? '')."{$how} failed{$who}",
            $type === 'charge.refunded' => "A payment was refunded{$how}{$who}",
            str_starts_with($type, 'customer.subscription.') => 'A subscription was '.substr($type, 22).' ('.($at('status') ?? '').')',
            $type === 'charge.dispute.created' => "A payment{$how} is disputed: ".($at('reason') ?? ''),
            default => "Stripe: {$type}",
        };
        $page = match ($kind) {
            'checkout.session' => is_string($at('payment_intent')) ? "payments/{$at('payment_intent')}" : null,
            'payment_intent' => "payments/{$at('id')}",
            'charge' => is_string($at('payment_intent')) ? "payments/{$at('payment_intent')}" : null,
            'invoice' => "invoices/{$at('id')}",
            'subscription' => "subscriptions/{$at('id')}",
            'customer' => "customers/{$at('id')}",
            'dispute' => "disputes/{$at('id')}",
            default => null,
        };
        $whole = json_encode($object) ?: '';

        return [
            'service' => 'stripe',
            'type' => $type,
            'id' => $event['id'],
            'live' => $live,
            'kind' => $kind,
            'object_id' => $at('id'),
            'status' => $at('status'),
            ...$money,
            'customer' => $customer,
            'email' => $email,
            'name' => $name,
            'reference' => $at('client_reference_id'),
            'metadata' => (object) (is_array($at('metadata')) ? $at('metadata') : []),
            'payment' => is_string($at('payment_intent')) ? $at('payment_intent') : ($kind === 'payment_intent' ? $at('id') : null),
            'text' => $what.($live ? '' : ' (test)'),
            'url' => $page === null ? null : 'https://dashboard.stripe.com/'.($live ? '' : 'test/').$page,
            'object' => strlen($whole) <= 64 * 1024 ? $object : null,
        ];
    }

    /**
     * A payment SCB says came in, to a QR or an app payment link: how much,
     * the references it was made with, who paid and from which bank, and a
     * line saying so. The whole of it is in raw.
     *
     * @param  array<string, mixed>  $paid
     * @return array<string, mixed>
     */
    public static function scb(array $paid): array
    {
        $text = fn (string $name) => is_scalar($paid[$name] ?? null) && trim((string) $paid[$name]) !== '' ? trim((string) $paid[$name]) : null;
        $amount = is_numeric($paid['amount'] ?? null) ? round((float) $paid['amount'], 2) : null;
        $bank = $text('sendingBankCode');
        $how = match (true) {
            $text('paymentMethod') !== null => strtolower((string) $text('paymentMethod')),
            $text('payeeProxyType') === 'BILLERID' => 'account',
            default => strtolower((string) ($text('channelCode') ?? '')) ?: null,
        };

        return self::payment('scb', 'SCB', [
            'id' => $text('transactionId'),
            'amount' => $amount,
            'currency' => ($text('currencyCode') ?? '764') === '764' ? 'THB' : $text('currencyCode'),
            'paid_at' => $text('transactionDateandTime'),
            'ref1' => $text('billPaymentRef1'),
            'ref2' => $text('billPaymentRef2'),
            'ref3' => $text('billPaymentRef3'),
            'payer' => $text('payerName'),
            'payer_account' => $text('payerAccountNumber') ?? $text('consumerPAN'),
            'from_bank' => $bank,
            'to' => $text('payeeProxyId') ?? $text('merchantId'),
            'method' => $how,
            'retry' => false,
        ], $paid);
    }

    /**
     * A payment Bangkok Bank says came in to one of the shop's QRs, the same
     * way as SCB's.
     *
     * @param  array<string, mixed>  $paid  its data
     * @return array<string, mixed>
     */
    public static function bbl(array $paid): array
    {
        $text = fn (string $name) => is_scalar($paid[$name] ?? null) && trim((string) $paid[$name]) !== '' ? trim((string) $paid[$name]) : null;
        $at = BblCall::at($paid['transDate'] ?? null, $paid['transTime'] ?? null);

        return self::payment('bbl', 'Bangkok Bank', [
            // Sent again with the same bank reference: seen once
            'id' => $text('bankRef') ?? implode('-', array_filter([$text('approvalCode'), $at, $text('reference1'), $text('amount')])),
            'amount' => is_numeric($paid['amount'] ?? null) ? round((float) $paid['amount'], 2) : null,
            'currency' => 'THB',
            'paid_at' => $at,
            'ref1' => $text('reference1'),
            'ref2' => $text('reference2'),
            'ref3' => $text('reference3'),
            'payer' => $text('fromName'),
            'payer_account' => null,
            'from_bank' => $text('fromBank'),
            'to' => $text('billerId'),
            'method' => BblCall::channel($paid['termType'] ?? null),
            'approval_code' => $text('approvalCode'),
            'retry' => ($paid['retryFlag'] ?? null) === 'Y',
        ], $paid);
    }

    /**
     * KBank's word on a QR payment "KBank: make a QR payment" made (zyrenn-7d's):
     * paid, or not, the same way as SCB's and Bangkok Bank's -- with txn, its
     * status and whether it was paid beside.
     *
     * @param  array<string, mixed>  $told
     * @return array<string, mixed>
     */
    public static function kbank(array $told): array
    {
        $text = fn (string $name) => is_scalar($told[$name] ?? null) && trim((string) $told[$name]) !== '' ? trim((string) $told[$name]) : null;
        $status = strtoupper((string) ($text('txnStatus') ?? ''));

        return [
            ...self::payment('kbank', 'KBank', [
                'id' => $text('txnNo') ?? $text('partnerTxnUid'),
                'amount' => is_numeric($told['txnAmount'] ?? null) ? round((float) $told['txnAmount'], 2) : null,
                'currency' => $text('txnCurrencyCode') ?? 'THB',
                'paid_at' => $text('txnDateTime') ?? $text('transactionDate'),
                'ref1' => $text('reference1'),
                'ref2' => $text('reference2'),
                'ref3' => $text('reference3'),
                'payer' => $text('payerName'),
                'payer_account' => $text('payerAccountNo'),
                'from_bank' => $text('payerBankCode'),
                'to' => $text('merchantId'),
                'method' => 'qr',
                'retry' => false,
            ], $told),
            'txn' => $text('partnerTxnUid'),
            'ref4' => $text('reference4'),
            'metadata' => $text('metadata'),
            'status' => $status !== '' ? $status : null,
            'paid' => $status === 'PAID',
        ];
    }

    /**
     * Something a payment gateway (Opn, 2C2P, GB Prime Pay) says happened to
     * a payment, in the same names as a bank's: what is not given is left
     * empty, and the line says what happened -- paid, failed or given back.
     *
     * @param  array<string, mixed>  $said  id, amount, paid, status and what else the gateway told
     * @param  array<string, mixed>  $raw
     * @return array<string, mixed>
     */
    public static function gateway(string $service, string $name, array $said, array $raw): array
    {
        $said = [
            'currency' => 'THB', 'paid_at' => null, 'ref1' => null, 'ref2' => null, 'ref3' => null, 'payer' => null,
            'payer_account' => null, 'from_bank' => null, 'to' => null, 'method' => null, 'retry' => false, 'test' => false,
            ...$said,
        ];
        $envelope = self::payment($service, $name, $said, $raw);
        $how = $said['amount'] === null ? '' : ' of '.number_format((float) $said['amount'], fmod((float) $said['amount'], 1.0) == 0.0 ? 0 : 2).' baht';
        $line = match (true) {
            ($said['type'] ?? null) === 'refund' => "A payment{$how} was given back on {$name}",
            ! $said['paid'] => "A payment{$how} on {$name} is ".($said['status'] ?? 'not paid'),
            default => $envelope['text'],
        };

        return [...$envelope, 'type' => $said['type'] ?? 'payment', 'text' => $line.($said['ref1'] !== null && ! $said['paid'] ? ", reference {$said['ref1']}" : '').($said['test'] ? ' (test)' : '')];
    }

    /**
     * A bank's payment as its trigger gives it out, with the bank's name
     * and a line saying what came in.
     *
     * @param  array<string, mixed>  $said
     * @param  array<string, mixed>  $raw
     * @return array<string, mixed>
     */
    private static function payment(string $service, string $bank, array $said, array $raw): array
    {
        $from = Banks::name($said['from_bank']);
        $how = $said['amount'] === null ? '' : ' of '.number_format((float) $said['amount'], fmod((float) $said['amount'], 1.0) == 0.0 ? 0 : 2).' baht';

        return [
            'service' => $service,
            'type' => 'payment',
            ...$said,
            'from_bank_name' => $from,
            'text' => "A payment{$how} came in to {$bank}".($said['payer'] !== null ? " from {$said['payer']}" : '').($from !== null ? " ({$from})" : '').($said['ref1'] !== null ? ", reference {$said['ref1']}" : ''),
            'raw' => strlen(json_encode($raw) ?: '') <= 64 * 1024 ? $raw : null,
        ];
    }
}
