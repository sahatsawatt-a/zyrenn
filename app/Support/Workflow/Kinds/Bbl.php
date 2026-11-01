<?php

namespace App\Support\Workflow\Kinds;

use App\Support\ThaiPay\Slip;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Bangkok Bank's steps (zyrenn-62's). Run by Steps\BblCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Bbl
{
    /**
     * Bangkok Bank's QR Payment API: QRs made and whether they were paid,
     * and slips checked. Run by BblCall.
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'Bangkok Bank', 'type' => 'connection', 'required' => true, 'services' => ['bbl']];
        $amount = ['name' => 'amount', 'label' => 'Amount', 'type' => 'template', 'required' => true, 'placeholder' => '150.00', 'help' => 'In baht, as people write it: 150 or 150.50.'];
        $ref = fn (int $n, bool $needed) => ['name' => "ref{$n}", 'label' => "Reference {$n}", 'type' => 'template', 'required' => $needed, 'placeholder' => $n === 1 ? '{{ trigger.order }}' : '', 'help' => $n === 1 ? 'What the payment is found by: capital letters and digits, at most 20 -- an order number.' : 'Capital letters and digits, at most 20.'];
        $refs = [$ref(1, true), $ref(2, false), $ref(3, false)];
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings) => Kind::of($type, Steps\BblCall::class, $label, $icon, $description.' Not yet tried against the bank: it is written as its API documents it.', [$as, ...array_values($settings)]);

        return [
            $kind('bbl.qr_create', 'Bangkok Bank: make a QR to pay', 'qr-code', 'Makes a Thai QR code, through Bangkok Bank, that pays into the shop\'s biller ID from any bank\'s app. Keeps it in the Drive as a picture to send in a chat. Gives out file (its Drive file), qr (its text), qr_code_id (to ask after it by), reference (the bank\'s, to show), amount, ref1, ref2 and ref3. When it is paid, the bank says so: "A payment comes in to Bangkok Bank" starts on it.', [
                $amount,
                ...$refs,
                ['name' => 'shop', 'label' => 'Shop name', 'type' => 'template', 'required' => false, 'help' => 'In English. Empty, the connection\'s.'],
                ['name' => 'folder', 'label' => 'Keep the picture in', 'type' => 'folder', 'required' => false, 'placeholder' => 'Payments/QR'],
            ]),
            $kind('bbl.qr_payment', 'Bangkok Bank: is a QR paid', 'search-check', 'Asks whether a QR "Bangkok Bank: make a QR to pay" made has been paid: for when the bank\'s word did not come. Gives out paid, status (approved, voided, voidable, unknown -- ask again -- or failed), paid_at, transaction_id, approval_code, from_bank, payer and bank_ref.', [
                ['name' => 'qr_code_id', 'label' => 'QR', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("qr").qr_code_id }}'],
                $amount,
                ...$refs,
            ]),
            $kind('bbl.qr_lookup', 'Bangkok Bank: find a payment to my QR', 'search', 'Finds a payment to a Thai QR the shop drew itself (a printed one, or "Make a PromptPay QR" to its biller ID), by the day, the amount and its references. Gives out paid, amount, paid_at, from_bank, payer, bank_ref, approval_code, channel, ref1, ref2 and ref3.', [
                ['name' => 'date', 'label' => 'Paid on', 'type' => 'template', 'required' => false, 'placeholder' => 'today', 'help' => 'A day: 2026-10-21, or yesterday. Empty, today.'],
                $amount,
                ...$refs,
            ]),
            $kind('bbl.slip_verify', 'Bangkok Bank: check a slip', 'receipt-text', 'Checks a slip of a payment to the shop\'s Bangkok Bank QR, by the reference in its small QR code, against the amount and first reference the payment should have. Gives out valid (whether the payment was found), amount, paid_at, reference, sender and receiver -- each with name, bank, bank_name and account -- message and raw: all it answered. Every slip check gives out the same names.', [
                Slip::SETTING,
                [...$amount, 'help' => 'What it should have paid: the bank checks it.'],
                ...$refs,
            ]),
            $kind('bbl.request', 'Bangkok Bank: any call', 'globe', 'Any call of the bank\'s API, as its documents write it: signed, with the connection\'s token. Gives out answer: what the bank answered, and code (000 when it went through).', [
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => '/biller/v1/refund/verification'],
                ['name' => 'body', 'label' => 'JSON', 'type' => 'template', 'required' => false, 'placeholder' => '{"billerId": "…"}'],
                ['name' => 'sends', 'label' => 'It', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Makes or changes something: not sent again on its own', 'no' => 'Only asks']],
            ]),
        ];
    }
}
