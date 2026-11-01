<?php

namespace App\Support\Workflow\Kinds;

use App\Support\ThaiPay\Slip;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * SCB's steps (zyrenn-62's). Run by Steps\ScbCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Scb
{
    /**
     * SCB's partner API: slips checked, Thai QRs made and their payments
     * found, and payment links that open SCB EASY. Run by ScbCall.
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'SCB', 'type' => 'connection', 'required' => true, 'services' => ['scb']];
        $amount = ['name' => 'amount', 'label' => 'Amount', 'type' => 'template', 'required' => true, 'placeholder' => '150.00', 'help' => 'In baht, as people write it: 150 or 150.50.'];
        $ref = fn (int $n, bool $needed, string $help) => ['name' => "ref{$n}", 'label' => "Reference {$n}", 'type' => 'template', 'required' => $needed, 'placeholder' => $n === 1 ? '{{ trigger.order }}' : '', 'help' => $help];
        $refs = [
            $ref(1, true, 'What the payment is found by: capital letters and digits, at most 20 -- an order number.'),
            $ref(2, false, 'Only when the app on SCB\'s portal takes two references.'),
            $ref(3, false, 'Begins with the app\'s reference 3 prefix (the connection adds it when missing): it tells SCB where to send the payment\'s confirmation.'),
        ];
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings) => Kind::of($type, Steps\ScbCall::class, $label, $icon, $description.' Not yet tried against SCB: it is written as its API reference documents it.', [$as, ...array_values($settings)]);

        return [
            $kind('scb.slip_verify', 'SCB: check a slip', 'receipt-text', 'Checks a transfer slip with SCB, by the reference in its small QR code: whether SCB has the transfer, and what it says of it. Gives out valid (whether the transfer was found), amount, paid_at, reference, sender and receiver -- each with name, bank, bank_name and account -- message and raw: all it answered. Every slip check gives out the same names.', [Slip::SETTING]),
            $kind('scb.qr_create', 'SCB: make a QR to pay', 'qr-code', 'Makes a Thai QR code, through SCB, that pays into the shop\'s biller ID from any bank\'s app -- or by card (QR CS), or either. Keeps it in the Drive as a picture to send in a chat. Gives out file (its Drive file), qr (its text), url (SCB\'s own picture of it, for a Thai QR), amount, ref1, ref2 and ref3. When it is paid, SCB sends a confirmation: "A payment comes in to SCB" starts on it.', [
                ['name' => 'kind', 'label' => 'Paid by', 'type' => 'choice', 'required' => true, 'default' => 'PP', 'options' => ['PP' => 'Any bank\'s app (Thai QR)', 'CS' => 'A card (QR CS)', 'PPCS' => 'Either']],
                $amount,
                // Shown by what it is paid by, so checked by the step, not when it is published
                ...array_map(fn (array $one) => [...$one, 'required' => false, 'when' => ['kind' => ['PP', 'PPCS']]], $refs),
                ['name' => 'times', 'label' => 'Can be paid', 'type' => 'template', 'required' => false, 'placeholder' => '1', 'help' => 'How many times, up to 9999. Empty, as often as people like.', 'when' => ['kind' => 'PP']],
                ['name' => 'until', 'label' => 'Until', 'type' => 'template', 'required' => false, 'placeholder' => 'tomorrow 18:00', 'help' => 'When it stops being payable. Needed with "Can be paid".', 'when' => ['kind' => 'PP']],
                ['name' => 'invoice', 'label' => 'Invoice', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.order }}', 'help' => 'Unique for each card QR: capital letters and digits.', 'when' => ['kind' => ['CS', 'PPCS']]],
                ['name' => 'merchant', 'label' => 'Merchant ID', 'type' => 'template', 'required' => false, 'help' => 'Empty, the connection\'s.', 'when' => ['kind' => ['CS', 'PPCS']]],
                ['name' => 'terminal', 'label' => 'Terminal ID', 'type' => 'template', 'required' => false, 'help' => 'Empty, the connection\'s.', 'when' => ['kind' => ['CS', 'PPCS']]],
                ['name' => 'minutes', 'label' => 'Lasts, minutes', 'type' => 'template', 'required' => false, 'placeholder' => '15', 'when' => ['kind' => ['CS', 'PPCS']]],
                ['name' => 'note', 'label' => 'Note', 'type' => 'template', 'required' => false, 'when' => ['kind' => ['CS', 'PPCS']]],
                ['name' => 'folder', 'label' => 'Keep the picture in', 'type' => 'folder', 'required' => false, 'placeholder' => 'Payments/QR'],
            ]),
            $kind('scb.qr_payment', 'SCB: find a QR payment', 'search-check', 'Finds the payments made to one of the shop\'s Thai QR codes on a day, by its first reference: for when SCB\'s confirmation did not come. Gives out paid, payment (the first: id, amount, paid_at, ref1, ref2, ref3, payer, payer_account, from_bank, refunded) and payments, with count.', [
                ['name' => 'date', 'label' => 'Paid on', 'type' => 'template', 'required' => false, 'placeholder' => 'today', 'help' => 'A day: 2026-10-21, or yesterday. Empty, today.'],
                $refs[0],
                $refs[1],
                [...$amount, 'required' => false, 'help' => 'Only payments of this much.'],
            ]),
            $kind('scb.app_link', 'SCB: make an app payment link', 'smartphone', 'Makes a link that opens SCB EASY on the payer\'s phone with the bill filled in, to pay from their account. Gives out url (to open, or send in a chat), id (to look it up by), amount, ref1, ref2 and ref3. When it is paid, SCB sends a confirmation: "A payment comes in to SCB" starts on it. Made once, however often the step is tried.', [
                $amount,
                ...$refs,
                ['name' => 'minutes', 'label' => 'Lasts, minutes', 'type' => 'number', 'required' => false, 'help' => 'From 1 to 30. Empty, it does not run out.'],
                ['name' => 'shop', 'label' => 'Shop name', 'type' => 'template', 'required' => false, 'help' => 'Shown in SCB EASY.'],
                ['name' => 'back', 'label' => 'Then go to', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/thanks', 'help' => 'A page the payer comes back to after paying.'],
            ]),
            $kind('scb.app_payment', 'SCB: read an app payment', 'file-text', 'Reads what became of a link "SCB: make an app payment link" made. Gives out paid, status, amount (what was paid), method (account, card or card in instalments), ref1, ref2, ref3 and raw.', [
                ['name' => 'id', 'label' => 'Link', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("link").id }}', 'help' => 'Its id, as the step that made it gave out.'],
            ]),
            $kind('scb.request', 'SCB: any call', 'globe', 'Any call of SCB\'s partner API, as developer.scb writes it, with the connection\'s token. Gives out answer: what SCB answered, and code (1000 when it went through).', [
                ['name' => 'method', 'label' => 'Method', 'type' => 'choice', 'required' => true, 'default' => 'GET', 'options' => ['GET' => 'GET', 'POST' => 'POST', 'PUT' => 'PUT']],
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => '/v1/payment/billpayment/inquiry', 'help' => 'After /partners (or /partners/sandbox).'],
                ['name' => 'params', 'label' => 'Parameters', 'type' => 'fields', 'required' => false, 'default' => [], 'labels' => true, 'help' => 'Named as the reference names them: in the address for GET, as JSON otherwise.'],
            ]),
        ];
    }
}
