<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Payment gateways' steps: Opn, 2C2P and GB Prime Pay (zyrenn-62's).
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Gateways
{
    /**
     * Payment gateways that take cards, PromptPay and wallets for a shop,
     * with test keys on sign-up: payments asked for, read, listed and
     * refunded, and charges on a schedule. Run by OpnCall, TwoC2PCall and
     * GbPrimePayCall; each says in "test" whether it is a test payment.
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $amount = ['name' => 'amount', 'label' => 'Amount', 'type' => 'template', 'required' => true, 'placeholder' => '150.00', 'help' => 'In baht, as people write it: 150 or 150.50.'];
        $back = ['name' => 'back', 'label' => 'Then go to', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/thanks', 'help' => 'The page the payer comes back to after paying. Needed when they are sent away to pay.'];
        $folder = ['name' => 'folder', 'label' => 'Keep the QR picture in', 'type' => 'folder', 'required' => false, 'placeholder' => 'Payments/QR'];
        $metadata = ['name' => 'metadata', 'label' => 'Kept with it', 'type' => 'fields', 'required' => false, 'default' => [], 'help' => 'Your own values kept with the payment, like order 1234: they come back with it.'];
        $count = ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 20, 'help' => 'At most 100.'];
        $unseen = ' Not yet tried against the gateway: it is written as its API documents it.';

        // --- Opn Payments ---
        $opn = ['name' => 'connection', 'label' => 'Opn', 'type' => 'connection', 'required' => true, 'services' => ['opn']];
        $charge = ['name' => 'charge', 'label' => 'Payment', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.id }}', 'help' => 'Its id: chrg_…'];
        $customer = ['name' => 'customer', 'label' => 'Customer', 'type' => 'template', 'required' => true, 'placeholder' => 'cust_…'];
        $reference = ['name' => 'reference', 'label' => 'Your reference', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.order }}', 'help' => 'An order number, say: kept with the payment and given back as ref1 when it is paid.'];
        $chargeOut = 'Gives out id, status (pending, successful, failed, expired or reversed), paid, amount, refunded, method, url, reference, customer, failure, paid_at and test (true for a test key: nothing is really paid).';
        $o = fn (string $type, string $label, string $icon, string $description, array $settings) => Kind::of($type, Steps\OpnCall::class, $label, $icon, $description, [$opn, ...array_values($settings)]);

        // --- 2C2P ---
        $c2p = ['name' => 'connection', 'label' => '2C2P', 'type' => 'connection', 'required' => true, 'services' => ['twoc2p']];
        $invoice = ['name' => 'invoice', 'label' => 'Invoice', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.order }}', 'help' => 'Letters and digits, at most 20, new for each payment: the payment is found by it. Empty, one is made.'];
        $c = fn (string $type, string $label, string $icon, string $description, array $settings) => Kind::of($type, Steps\TwoC2PCall::class, $label, $icon, $description.$unseen, [$c2p, ...array_values($settings)]);

        // --- GB Prime Pay ---
        $gb = ['name' => 'connection', 'label' => 'GB Prime Pay', 'type' => 'connection', 'required' => true, 'services' => ['gbprimepay']];
        $gbReference = ['name' => 'reference', 'label' => 'Reference', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.order }}', 'help' => 'Letters and digits, at most 15, new for each payment: the payment is found by it.'];
        $g = fn (string $type, string $label, string $icon, string $description, array $settings) => Kind::of($type, Steps\GbPrimePayCall::class, $label, $icon, $description.$unseen, [$gb, ...array_values($settings)]);

        return [
            $o('opn.charge_create', 'Opn: take a payment', 'credit-card', 'Asks for a payment through Opn: a PromptPay QR kept in the Drive as a picture to send, or the address the payer goes to, to pay by TrueMoney, Rabbit LINE Pay, ShopeePay or a bank\'s app -- or a saved card charged at once. '.$chargeOut.' A QR also gives out file, its picture.', [
                ['name' => 'method', 'label' => 'Paid by', 'type' => 'choice', 'required' => true, 'default' => 'promptpay', 'options' => Steps\OpnCall::METHODS],
                $amount,
                $reference,
                ['name' => 'description', 'label' => 'What it is for', 'type' => 'template', 'required' => false],
                ['name' => 'phone', 'label' => 'Their phone', 'type' => 'template', 'required' => false, 'placeholder' => '0812345678', 'when' => ['method' => 'truemoney']],
                [...$customer, 'required' => false, 'help' => 'Its id; its saved card is charged.', 'when' => ['method' => 'customer']],
                ['name' => 'minutes', 'label' => 'Lasts, minutes', 'type' => 'number', 'required' => false, 'help' => 'Up to 24 hours. Empty, a day.', 'when' => ['method' => 'promptpay']],
                $back,
                $folder,
                $metadata,
            ]),
            $o('opn.link_create', 'Opn: make a payment link', 'link', 'Makes a link to Opn\'s own payment page, to pay by card and whatever else the account takes -- to send in a chat or an email. Gives out url, id, amount and test.', [
                ['name' => 'title', 'label' => 'What it is for', 'type' => 'template', 'required' => true, 'placeholder' => 'Khao soi for two'],
                ['name' => 'description', 'label' => 'More about it', 'type' => 'template', 'required' => false],
                $amount,
                ['name' => 'multiple', 'label' => 'Paid', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'Once', 'yes' => 'By anyone, any number of times']],
            ]),
            $o('opn.charge', 'Opn: read a payment', 'file-text', 'Reads a payment as Opn has it. '.$chargeOut, [$charge]),
            $o('opn.charges', 'Opn: list payments', 'list', 'Lists payments, the newest first. Gives out payments -- each as "Opn: read a payment" gives it -- count and total.', [
                ['name' => 'since', 'label' => 'Since', 'type' => 'template', 'required' => false, 'placeholder' => '7 days ago'],
                ['name' => 'status', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'Any', 'successful' => 'Paid', 'pending' => 'Not paid yet', 'failed' => 'Failed', 'expired' => 'Run out']],
                $count,
            ]),
            $o('opn.refund_create', 'Opn: refund a payment', 'undo-2', 'Gives money back: all of what is left of a payment, or the amount said. A card, TrueMoney, Rabbit LINE Pay or ShopeePay payment can be; PromptPay and bank app payments are given back by the shop itself. Gives out id, amount, voided (given back before it was paid out) and test.', [
                $charge,
                [...$amount, 'required' => false, 'help' => 'Empty, all that is left.'],
                ['name' => 'reason', 'label' => 'Why', 'type' => 'template', 'required' => false],
                $metadata,
            ]),
            $o('opn.mark', 'Opn: mark a test payment', 'circle-check', 'Marks a test payment paid or failed, as the payer would -- to try a workflow through, its trigger and all, without paying. Only with a test key. Gives out the payment, as "Opn: read a payment" does.', [
                $charge,
                ['name' => 'as', 'label' => 'As', 'type' => 'choice', 'required' => true, 'default' => 'paid', 'options' => ['paid' => 'Paid', 'failed' => 'Failed']],
            ]),
            $o('opn.customer_create', 'Opn: add a customer', 'user-plus', 'Adds a customer to Opn, with their card when a card token is given (from Opn\'s card form on a page of yours). Gives out id, email, cards, has_card and test.', [
                ['name' => 'email', 'label' => 'Email', 'type' => 'template', 'required' => false],
                ['name' => 'description', 'label' => 'Note', 'type' => 'template', 'required' => false],
                ['name' => 'card', 'label' => 'Card token', 'type' => 'template', 'required' => false, 'placeholder' => 'tokn_…', 'help' => 'A card, saved with the customer to charge again.'],
                $metadata,
            ]),
            $o('opn.customer', 'Opn: read a customer', 'user', 'Reads a customer: email, note, cards (each with brand, last_digits and expires), has_card and test.', [$customer]),
            $o('opn.schedule_create', 'Opn: charge a customer on a schedule', 'calendar-clock', 'Charges a customer\'s saved card every so many days, weeks or months, from a day until a day -- a subscription, or rent. Each charge is a payment, and starts "Something happens on Opn". Gives out id, status, active, in_words ("Every 1 month(s) on the 1st"), amount, next (the next days it charges) and test.', [
                $customer,
                $amount,
                ['name' => 'description', 'label' => 'What it is for', 'type' => 'template', 'required' => false],
                ['name' => 'every', 'label' => 'Every', 'type' => 'number', 'required' => true, 'default' => 1],
                ['name' => 'period', 'label' => 'Of', 'type' => 'choice', 'required' => true, 'default' => 'month', 'options' => ['day' => 'Days', 'week' => 'Weeks', 'month' => 'Months']],
                ['name' => 'on', 'label' => 'On', 'type' => 'template', 'required' => false, 'placeholder' => '1, 15  or  monday  or  last_friday', 'help' => 'For weeks, the days: monday, friday. For months, the days of the month (1, 15) or a weekday of it (2nd_monday, last_friday). Empty, the start day\'s.'],
                ['name' => 'start', 'label' => 'From', 'type' => 'template', 'required' => false, 'placeholder' => 'today'],
                ['name' => 'end', 'label' => 'Until', 'type' => 'template', 'required' => true, 'placeholder' => '2027-12-31'],
            ]),
            $o('opn.schedules', 'Opn: list schedules', 'repeat', 'Lists the charges on a schedule: everyone\'s, or one customer\'s. Gives out schedules -- each as "Opn: charge a customer on a schedule" gives it -- and count.', [
                [...$customer, 'required' => false, 'help' => 'Empty, everyone\'s.'],
                $count,
            ]),
            $o('opn.schedule_cancel', 'Opn: stop a schedule', 'circle-x', 'Stops a customer\'s charges on a schedule. Gives out the schedule, ended.', [
                ['name' => 'schedule', 'label' => 'Schedule', 'type' => 'template', 'required' => true, 'placeholder' => 'schd_…'],
            ]),
            $o('opn.request', 'Opn: any call', 'globe', 'Any call of Opn\'s API, as docs.omise.co writes it, with the connection\'s key. Gives out answer: what Opn answered.', [
                ['name' => 'method', 'label' => 'Method', 'type' => 'choice', 'required' => true, 'default' => 'GET', 'options' => ['GET' => 'GET', 'POST' => 'POST', 'PATCH' => 'PATCH', 'DELETE' => 'DELETE']],
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => '/events'],
                ['name' => 'params', 'label' => 'Parameters', 'type' => 'fields', 'required' => false, 'default' => [], 'labels' => true, 'help' => 'Named as the docs name them; brackets for what is inside: metadata[order] 1234.'],
            ]),

            $c('twoc2p.page_create', '2C2P: make a payment page', 'credit-card', 'Makes a 2C2P payment page for one payment, to pay by card, PromptPay, wallets and banks -- every way the merchant takes, or those named. Gives out url (to send the payer to), invoice, amount and test. When it is paid, "Something happens on 2C2P" starts.', [
                $amount,
                $invoice,
                ['name' => 'description', 'label' => 'What it is for', 'type' => 'template', 'required' => false],
                ['name' => 'channels', 'label' => 'Only by', 'type' => 'text', 'required' => false, 'placeholder' => 'CC, QR, EWALLET', 'help' => '2C2P\'s names for ways to pay, split by commas: CC (card), IPP (instalments), QR, EWALLET, IMBANK (bank apps). Empty, every way.'],
                ['name' => 'minutes', 'label' => 'Lasts, minutes', 'type' => 'number', 'required' => false, 'help' => 'Empty, 20 minutes.'],
                $back,
                [...$metadata, 'help' => 'Up to five values kept with the payment: they come back with it.'],
            ]),
            $c('twoc2p.pay_create', '2C2P: take a payment', 'qr-code', 'Asks for a payment one way, straight away: a PromptPay QR kept in the Drive as a picture to send, or the address or app link the payer goes to, to pay by TrueMoney, Rabbit LINE Pay, ShopeePay or a bank\'s app. Gives out invoice, amount, channel, qr (its text), file (its picture), url and test.', [
                ['name' => 'channel', 'label' => 'Paid by', 'type' => 'choice', 'required' => true, 'default' => 'PPQR', 'options' => Steps\TwoC2PCall::CHANNELS],
                $amount,
                $invoice,
                ['name' => 'description', 'label' => 'What it is for', 'type' => 'template', 'required' => false],
                ['name' => 'name', 'label' => 'Their name', 'type' => 'template', 'required' => false],
                ['name' => 'email', 'label' => 'Their email', 'type' => 'template', 'required' => false],
                ['name' => 'phone', 'label' => 'Their phone', 'type' => 'template', 'required' => false, 'placeholder' => '0812345678', 'when' => ['channel' => 'TRUEMONEY']],
                $back,
                $folder,
                [...$metadata, 'help' => 'Up to five values kept with the payment: they come back with it.'],
            ]),
            $c('twoc2p.payment', '2C2P: read a payment', 'file-text', 'Reads a payment as 2C2P has it, by its invoice. Gives out paid, status (paid, pending, cancelled, in progress, not found, failed), amount, channel, paid_at, account (the card, masked), card_token, recurring, user_defined and test.', [
                [...$invoice, 'required' => true, 'help' => 'Its invoice number.'],
            ]),
            $c('twoc2p.refund_create', '2C2P: refund a payment', 'undo-2', 'Gives money back on a settled payment: all of it, or the amount said. Needs the connection\'s keys for it. Gives out status (refunded, pending or rejected), amount, refund_reference and test.', [
                [...$invoice, 'required' => true, 'help' => 'Its invoice number.'],
                [...$amount, 'required' => false, 'help' => 'Empty, all of it.'],
            ]),
            $c('twoc2p.recurring_create', '2C2P: charge a card on a schedule', 'calendar-clock', 'Makes a payment page whose card is charged now, then again every so many days -- a subscription. Each charge starts "Something happens on 2C2P", with its recurring ID. Gives out url (to send the payer to), invoice, amount and test.', [
                [...$amount, 'help' => 'Paid now, on the page.'],
                ['name' => 'recurring_amount', 'label' => 'Then each time', 'type' => 'template', 'required' => false, 'help' => 'Empty, the same.'],
                ['name' => 'every', 'label' => 'Every, days', 'type' => 'number', 'required' => true, 'default' => 30],
                ['name' => 'times', 'label' => 'How many times', 'type' => 'number', 'required' => false, 'help' => 'Empty, until it is stopped.'],
                ['name' => 'first', 'label' => 'Next on', 'type' => 'template', 'required' => false, 'placeholder' => '2026-11-21', 'help' => 'The day of the next charge. Empty, a period from now.'],
                ['name' => 'prefix', 'label' => 'Invoice prefix', 'type' => 'template', 'required' => false, 'help' => 'Each charge\'s invoice begins with it: letters and digits, at most 15.'],
                $invoice,
                ['name' => 'description', 'label' => 'What it is for', 'type' => 'template', 'required' => false],
                $back,
            ]),
            $c('twoc2p.recurring_stop', '2C2P: stop charging a card', 'circle-x', 'Stops a card\'s charges on a schedule, by the recurring ID its payments give. Needs the connection\'s keys for it. Gives out stopped.', [
                ['name' => 'recurring', 'label' => 'Recurring ID', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.recurring }}'],
            ]),

            $g('gbprimepay.qr_create', 'GB Prime Pay: make a PromptPay QR', 'qr-code', 'Makes a PromptPay QR for one payment, kept in the Drive as a picture to send. When it is paid, "Something happens on GB Prime Pay" starts. Gives out reference, gbp_reference, amount, qr (its text), file (its picture) and test.', [
                $amount,
                $gbReference,
                ['name' => 'detail', 'label' => 'What it is for', 'type' => 'template', 'required' => false],
                ['name' => 'name', 'label' => 'Their name', 'type' => 'template', 'required' => false],
                ['name' => 'phone', 'label' => 'Their phone', 'type' => 'template', 'required' => false],
                $folder,
                [...$metadata, 'help' => 'Up to five values kept with the payment: they come back with it.'],
            ]),
            $g('gbprimepay.wallet_create', 'GB Prime Pay: pay by wallet', 'wallet', 'Asks for a payment by Rabbit LINE Pay or ShopeePay: the address the payer goes to, to pay. When it is paid, "Something happens on GB Prime Pay" starts. Gives out url, reference, amount and test.', [
                ['name' => 'wallet', 'label' => 'Paid by', 'type' => 'choice', 'required' => true, 'default' => 'linepay', 'options' => ['linepay' => 'Rabbit LINE Pay', 'shopeepay' => 'ShopeePay']],
                $amount,
                $gbReference,
                ['name' => 'detail', 'label' => 'What it is for', 'type' => 'template', 'required' => false],
                [...$back, 'required' => true],
                ['name' => 'name', 'label' => 'Their name', 'type' => 'template', 'required' => false],
                ['name' => 'phone', 'label' => 'Their phone', 'type' => 'template', 'required' => false],
                [...$metadata, 'help' => 'Up to five values kept with the payment: they come back with it.'],
            ]),
            $g('gbprimepay.status', 'GB Prime Pay: is it paid', 'search-check', 'Asks GB Prime Pay what became of a payment of the last day, by its reference. Gives out found, paid, status (waiting, authorized, paid, voided, declined), amount, reference, gbp_reference, name, email and test.', [
                [...$gbReference, 'help' => 'The reference it was made with.'],
            ]),
            $g('gbprimepay.payments', 'GB Prime Pay: list payments', 'list', 'Lists payments between two days, the newest first. Gives out payments -- each with reference, gbp_reference, amount, status, method, fee and paid_at -- count and test.', [
                ['name' => 'from', 'label' => 'From', 'type' => 'template', 'required' => false, 'placeholder' => '7 days ago'],
                ['name' => 'to', 'label' => 'To', 'type' => 'template', 'required' => false, 'placeholder' => 'today'],
                [...$gbReference, 'required' => false, 'help' => 'Only this one.'],
                $count,
            ]),
            $g('gbprimepay.refund_create', 'GB Prime Pay: refund a payment', 'undo-2', 'Gives money back: all of a payment, or the amount said. Gives out reference, refund_reference, amount and test.', [
                [...$gbReference, 'help' => 'The reference it was made with.'],
                ['name' => 'gbp_reference', 'label' => 'GB Prime Pay\'s reference', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.id }}', 'help' => 'Needed for a payment older than a day.'],
                [...$amount, 'required' => false, 'help' => 'Empty, all of it.'],
            ]),
            $g('gbprimepay.recurring_create', 'GB Prime Pay: charge a card on a schedule', 'calendar-clock', 'Charges a saved card every month, quarter or year -- a subscription. The card is a token GB Prime Pay gave with "remember the card", from its card form on a page of yours. Each charge starts "Something happens on GB Prime Pay". Gives out recurring (its number, to stop it by), reference and test.', [
                $amount,
                $gbReference,
                ['name' => 'card', 'label' => 'Card token', 'type' => 'template', 'required' => true],
                ['name' => 'every', 'label' => 'Every', 'type' => 'choice', 'required' => true, 'default' => 'M', 'options' => ['M' => 'Month', 'Q' => 'Quarter', 'Y' => 'Year']],
                ['name' => 'day', 'label' => 'On the day', 'type' => 'number', 'required' => false, 'default' => 1, 'help' => 'Of the month, 1 to 28.'],
                ['name' => 'times', 'label' => 'How many times', 'type' => 'number', 'required' => false, 'help' => 'Empty, until it is stopped.'],
                ['name' => 'catch_up', 'label' => 'A failed charge', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'Is let go', 'yes' => 'Is added to the next']],
            ]),
            $g('gbprimepay.recurring_cancel', 'GB Prime Pay: stop charging a card', 'circle-x', 'Stops a card\'s charges on a schedule. Gives out recurring and stopped.', [
                ['name' => 'recurring', 'label' => 'Recurring number', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("subscribe").recurring }}'],
            ]),
            $g('gbprimepay.request', 'GB Prime Pay: any call', 'globe', 'Any call of GB Prime Pay\'s API that takes JSON with the secret key, as its docs write it. Gives out answer.', [
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => '/v1/check_status_txn'],
                ['name' => 'params', 'label' => 'Parameters', 'type' => 'fields', 'required' => false, 'default' => [], 'labels' => true],
            ]),
        ];
    }
}
