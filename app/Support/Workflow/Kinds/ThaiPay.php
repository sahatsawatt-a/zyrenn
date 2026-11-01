<?php

namespace App\Support\Workflow\Kinds;

use App\Support\ThaiPay\Slip;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Thai payments (zyrenn-7d's): PromptPay, slip checks, KBank, Krungsri
 * and the Bank of Thailand.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class ThaiPay
{
    /**
     * Thai payments (zyrenn-7d's): a PromptPay QR made and a slip read with
     * nothing asked of anyone; slips checked by the services that do it for
     * any bank; KBank's and Krungsri's own APIs. Every slip check gives out
     * the same names (ThaiPay\Slip::shape), whichever does it. SCB's and
     * Bangkok Bank's are zyrenn-62's, beside them.
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $slip = Slip::SETTING;
        $checked = ' Gives out valid (whether the transfer was found), amount, paid_at, reference, sender and receiver -- each with name, bank, bank_name and account -- duplicate (when it says it saw the slip before), message and raw: all it answered. Every slip check gives out the same names.';
        $folder = ['name' => 'folder', 'label' => 'Folder', 'type' => 'folder', 'required' => false, 'placeholder' => 'Payments/QR'];
        $on = fn (string $service, string $label) => ['name' => 'connection', 'label' => $label, 'type' => 'connection', 'required' => true, 'services' => [$service]];
        $kbank = $on('kbank', 'KBank');
        $krungsri = $on('krungsri', 'Krungsri');
        $amount = ['name' => 'amount', 'label' => 'Amount', 'type' => 'template', 'required' => true, 'placeholder' => '150.00', 'help' => 'In baht, as people write it: 150 or 150.50.'];
        $txn = ['name' => 'txn', 'label' => 'Its transaction ID', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("qr").txn }}', 'help' => 'What "KBank: make a QR payment" gave out as txn.'];
        $unseen = ' Not yet tried against the bank: it is written as its API documents it.';

        return [
            // --- Built in: no account, no key ---
            Kind::of('promptpay.qr', Steps\PromptPayStep::class, 'Make a PromptPay QR', 'qr-code', 'Makes a PromptPay QR code any Thai bank\'s app pays by -- to a phone number, a national or tax ID, an e-wallet, or a company\'s biller ID -- for an amount, or for the payer to type one. No bank account or key is needed. Keeps it in the Drive as a picture to send in a chat. Gives out file (its Drive file), url, payload (the QR\'s text), amount and to.', [
                ['name' => 'kind', 'label' => 'Pay to', 'type' => 'choice', 'required' => true, 'default' => 'person', 'options' => ['person' => 'A phone number, ID or e-wallet', 'biller' => 'A biller ID, with references']],
                ['name' => 'to', 'label' => 'PromptPay', 'type' => 'template', 'required' => true, 'placeholder' => '0812345678', 'help' => 'A phone number, a national or tax ID (13 digits), an e-wallet ID (15) -- or a biller ID (15).'],
                ['name' => 'ref1', 'label' => 'Reference 1', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.order }}', 'help' => 'Needed for a biller: letters A to Z and digits, at most 20.', 'when' => ['kind' => 'biller']],
                ['name' => 'ref2', 'label' => 'Reference 2', 'type' => 'template', 'required' => false, 'when' => ['kind' => 'biller']],
                [...$amount, 'required' => false, 'help' => 'In baht. Left empty, the payer types it -- and the QR can be printed and paid by again.'],
                ['name' => 'name', 'label' => 'File name', 'type' => 'template', 'required' => false, 'placeholder' => 'promptpay-{{ trigger.order }}.png'],
                $folder,
            ]),
            Kind::of('promptpay.read_slip', Steps\PromptPayStep::class, 'Read a slip', 'scan-search', 'Reads the small QR code on a Thai bank\'s transfer slip -- from its picture -- for what a bank looks the transfer up by. Checks nothing with anyone: a slip check does that. Gives out kind (bank or truemoney), sending_bank (its three-digit code), sending_bank_name, reference and payload: the QR\'s text, what every slip check can be given.', [
                $slip,
            ]),
            Kind::of('payments.check', Steps\PaymentCheck::class, 'Check a payment', 'badge-check', 'Whether a slip a slip check looked up pays what was asked: found by its bank, for the amount, into the shop\'s own account or PromptPay, not too long ago -- and never taken before by this account or project, whichever workflow or service saw it first. Gives out ok (yes or no), reasons and reason (why not, in words to tell the customer), and found, amount_ok, to_ok, fresh and new: each part on its own, empty where the step was not asked to look. A test run takes no slip, so trying a draft uses none up.', [
                ['name' => 'slip', 'label' => 'Checked slip', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("check") }}', 'help' => 'What a slip check gave out -- any of them -- whole.'],
                [...$amount, 'label' => 'For', 'required' => false, 'help' => 'In baht, to the satang. Left empty, any amount.'],
                ['name' => 'to', 'label' => 'Paid to', 'type' => 'template', 'required' => false, 'placeholder' => '123-4-56789-0, 0812345678', 'help' => 'The shop\'s own account numbers and PromptPay, split by commas. A slip hides most digits; those it shows must match. Left empty, anyone.'],
                ['name' => 'to_name', 'label' => 'Or paid to the name', 'type' => 'template', 'required' => false, 'placeholder' => 'ร้านข้าวมันไก่', 'help' => 'Part of the account\'s name, when the slip shows no number to go by.'],
                ['name' => 'within', 'label' => 'Paid within, in minutes', 'type' => 'number', 'required' => false, 'default' => 1440, 'help' => 'How long ago it may have been paid. 0 for any time.'],
                ['name' => 'once', 'label' => 'Take each slip once', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Yes: the same slip again is not ok', 'no' => 'No']],
            ]),
            Kind::of('payments.slip_signs', Steps\SlipSigns::class, 'Look for signs of a fake slip', 'scan-search', 'Looks at a slip\'s picture for what does not fit: its QR code naming another transfer than the one the bank found, or none to read; an editing app\'s mark in the file; a picture far smaller than a bank\'s app saves; the amount written on it not the bank\'s (read when this machine has the text reader). And what is only odd: paid between midnight and five, by someone paying for the first time. It decides nothing. Gives out level (none, low, medium or high), signs, odd, count, reference and amounts_written.', [
                [...$slip, 'help' => 'The slip\'s picture: a Drive file, or the picture a chat message brought.'],
                ['name' => 'checked', 'label' => 'What the bank found', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("check") }}', 'help' => 'What a slip check gave out, whole: the picture is held up against it.'],
                ['name' => 'first_time', 'label' => 'Paying for the first time', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("customer").new }}', 'help' => 'Yes when the payer is new.'],
                ['name' => 'read_text', 'label' => 'Read what is written on it', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Yes, when this machine can', 'no' => 'No']],
            ]),
            Kind::of('payments.reconcile', Steps\PaymentRecords::class, 'Match a statement to orders', 'list-checks', 'Sets a bank statement beside orders, line by line: each order matched to a line of money in of the same amount, within days of it -- the line whose words name the order first. The statement is a CSV or Excel file from the bank, or rows a step gave out; its columns are known by what Thai banks call them. Gives out matched (each order with its line, and by: reference or amount), orders_only (not paid yet, as far as the statement shows), statement_only (money that came in for no order), counts and columns.', [
                ['name' => 'statement', 'label' => 'Statement', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.file }}', 'drive' => 'any', 'help' => 'A CSV or Excel file from the bank, or rows a step gave out.'],
                ['name' => 'orders', 'label' => 'Orders', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("orders").rows }}', 'help' => 'Rows -- from a table, say -- or a CSV or Excel file.'],
                ['name' => 'order_amount', 'label' => 'Orders\' amount', 'type' => 'text', 'required' => false, 'placeholder' => 'amount'],
                ['name' => 'order_ref', 'label' => 'Orders\' reference', 'type' => 'text', 'required' => false, 'placeholder' => 'id', 'help' => 'What the statement\'s words may name the order by.'],
                ['name' => 'order_date', 'label' => 'Orders\' date', 'type' => 'text', 'required' => false, 'placeholder' => 'ordered_at'],
                ['name' => 'days', 'label' => 'Within days', 'type' => 'number', 'required' => false, 'default' => 3],
                ['name' => 'statement_amount', 'label' => 'Statement\'s money in', 'type' => 'text', 'required' => false, 'help' => 'Its column, when it is not one a bank usually names: ฝาก, Deposit, Credit.'],
                ['name' => 'statement_date', 'label' => 'Statement\'s date', 'type' => 'text', 'required' => false],
                ['name' => 'statement_detail', 'label' => 'Statement\'s words', 'type' => 'text', 'required' => false],
            ]),
            Kind::of('payments.cod_report', Steps\PaymentRecords::class, 'Read a COD report', 'package', 'Reads a courier\'s cash-on-delivery payout -- Flash, Kerry, J&T, Thailand Post or any other, as CSV or Excel -- into the same names whichever courier: parcels, each with tracking, order, amount, fee, net and paid_on; and count, total, fees and net for them all. Its columns are known by what couriers call them; any other is named in the step.', [
                ['name' => 'report', 'label' => 'Report', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.file }}', 'drive' => 'any', 'help' => 'The courier\'s payout file, CSV or Excel, or rows a step gave out.'],
                ['name' => 'tracking', 'label' => 'Its tracking column', 'type' => 'text', 'required' => false, 'help' => 'When it is not one couriers usually name: Tracking No, เลขพัสดุ.'],
                ['name' => 'amount', 'label' => 'Its COD column', 'type' => 'text', 'required' => false],
                ['name' => 'order', 'label' => 'Its order column', 'type' => 'text', 'required' => false],
                ['name' => 'fee', 'label' => 'Its fee column', 'type' => 'text', 'required' => false],
            ]),
            Kind::of('promptpay.read_qr', Steps\PromptPayStep::class, 'Read a PromptPay QR', 'qr-code', 'Reads a PromptPay QR code -- its text, or a picture of it -- for whom it pays and how much. Gives out to, kind (phone, id, ewallet or biller), amount (when it has one), ref1, ref2 and valid: whether its check digits add up.', [
                ['name' => 'qr', 'label' => 'QR', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.file }}', 'drive' => 'image', 'help' => 'Its picture -- a Drive file, or one a chat message brought -- or its text.'],
            ]),

            // --- Slip checks, for any bank ---
            Kind::of('easyslip.verify', Steps\SlipCheck::class, 'EasySlip: check a slip', 'receipt', 'Checks a Thai bank transfer slip with EasySlip, from any bank.'.$checked, [$on('easyslip', 'EasySlip'), $slip]),
            Kind::of('easyslip.truemoney', Steps\SlipCheck::class, 'EasySlip: check a TrueMoney slip', 'wallet', 'Checks a TrueMoney Wallet transfer slip with EasySlip, from its picture.'.$checked.$unseen, [$on('easyslip', 'EasySlip'), [...$slip, 'help' => 'The slip\'s picture: a Drive file, or the picture a chat message brought.']]),
            Kind::of('easyslip.allowance', Steps\SlipCheck::class, 'EasySlip: allowance', 'gauge', 'How many checks the EasySlip plan has left this month. Gives out used, left, limit and expires_at.'.$unseen, [$on('easyslip', 'EasySlip')]),
            Kind::of('slipok.verify', Steps\SlipCheck::class, 'SlipOK: check a slip', 'receipt', 'Checks a Thai bank transfer slip with SlipOK, from any bank -- and, given an amount, that it was for that much.'.$checked, [
                $on('slipok', 'SlipOK'),
                $slip,
                [...$amount, 'label' => 'For', 'required' => false, 'help' => 'In baht: SlipOK says it is not valid when the slip is for another amount. Left empty, any.'],
                ['name' => 'log', 'label' => 'Remember it', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Yes: the same slip again is said to be a duplicate', 'no' => 'No']],
            ]),
            Kind::of('slipok.allowance', Steps\SlipCheck::class, 'SlipOK: allowance', 'gauge', 'How many checks the SlipOK plan has left. Gives out left and what SlipOK said.'.$unseen, [$on('slipok', 'SlipOK')]),
            Kind::of('rdcw.verify', Steps\SlipCheck::class, 'RDCW: check a slip', 'receipt', 'Checks a Thai bank transfer slip with RDCW Slip Verify, from any bank.'.$checked, [$on('rdcw', 'RDCW'), $slip]),
            Kind::of('thunder.verify', Steps\SlipCheck::class, 'Thunder: check a slip', 'receipt', 'Checks a Thai bank transfer slip with Thunder, from any bank.'.$checked, [$on('thunder', 'Thunder'), $slip]),
            Kind::of('truemoney.verify', Steps\SlipCheck::class, 'TrueMoney: check a slip', 'wallet', 'Looks a TrueMoney Wallet transfer up by the QR code on its slip, with TrueMoney itself.'.$checked, [$on('truemoney', 'TrueMoney'), $slip]),

            // --- KBank ---
            Kind::of('kbank.verify_slip', Steps\KbankCall::class, 'KBank: check a slip', 'receipt', 'Checks a transfer slip with Kasikornbank\'s Slip Verification API: one paid into the shop\'s KBank account, from any bank\'s app.'.$checked, [$kbank, $slip]),
            Kind::of('kbank.qr_create', Steps\KbankCall::class, 'KBank: make a QR payment', 'qr-code', 'Makes a Thai QR code for one payment, of an amount, into the shop\'s KBank account -- what any bank\'s app pays by -- and keeps it in the Drive as a picture to send. KBank says when it is paid ("A KBank QR payment is paid"). Gives out txn (the payment\'s own ID, for checking or cancelling it), file, url, payload and amount.'.$unseen, [
                $kbank,
                $amount,
                ['name' => 'ref1', 'label' => 'Reference 1', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.order }}'],
                ['name' => 'ref2', 'label' => 'Reference 2', 'type' => 'template', 'required' => false],
                ['name' => 'ref3', 'label' => 'Reference 3', 'type' => 'template', 'required' => false],
                ['name' => 'ref4', 'label' => 'Reference 4', 'type' => 'template', 'required' => false],
                ['name' => 'metadata', 'label' => 'Note', 'type' => 'template', 'required' => false, 'help' => 'Kept with the payment, and given back when it is paid.'],
                ['name' => 'name', 'label' => 'File name', 'type' => 'template', 'required' => false, 'placeholder' => 'kbank-{{ trigger.order }}.png'],
                $folder,
            ], sends: true),
            Kind::of('kbank.qr_check', Steps\KbankCall::class, 'KBank: check a QR payment', 'search', 'Asks KBank how a QR payment made by "KBank: make a QR payment" stands. Gives out status (as KBank names it: PAID, REQUESTED, CANCELLED, EXPIRED…), paid (yes or no), amount, paid_at and raw.'.$unseen, [$kbank, $txn]),
            Kind::of('kbank.qr_cancel', Steps\KbankCall::class, 'KBank: cancel a QR payment', 'circle-x', 'Cancels a QR payment not yet paid, so its QR pays nothing. Gives out status and raw.'.$unseen, [$kbank, $txn], sends: true),
            Kind::of('kbank.qr_void', Steps\KbankCall::class, 'KBank: void a QR payment', 'undo-2', 'Voids a QR payment paid today, giving the money back. Gives out status and raw.'.$unseen, [$kbank, $txn], sends: true),

            // --- The Bank of Thailand ---
            Kind::of('bot.exchange_rate', Steps\BotCall::class, 'Bank of Thailand: exchange rate', 'arrow-right-left', 'The baht\'s daily average exchange rate for a currency, as the Bank of Thailand publishes it -- a working day after. Gives out latest (date, currency, buying_sight, buying_transfer, selling and mid, in baht to the unit), rates (each day asked), count and updated.', [
                $on('bot', 'Bank of Thailand'),
                ['name' => 'currency', 'label' => 'Currency', 'type' => 'template', 'required' => false, 'placeholder' => 'USD', 'help' => 'Three letters. Empty, USD.'],
                ['name' => 'from', 'label' => 'From', 'type' => 'template', 'required' => false, 'placeholder' => '2026-10-01', 'help' => 'Empty, a week back.'],
                ['name' => 'to', 'label' => 'To', 'type' => 'template', 'required' => false, 'help' => 'Empty, today.'],
            ]),
            Kind::of('bot.holidays', Steps\BotCall::class, 'Bank of Thailand: bank holidays', 'calendar-clock', 'The days Thai banks are shut in a year, as the Bank of Thailand sets them out. Gives out holidays (each with date, name, name_th and weekday), count, next (the next one from today) and year.', [
                $on('bot', 'Bank of Thailand'),
                ['name' => 'year', 'label' => 'Year', 'type' => 'template', 'required' => false, 'placeholder' => '2026', 'help' => 'Empty, this year. A Buddhist year (2569) is read as such.'],
            ]),
            Kind::of('bot.banking_day', Steps\BotCall::class, 'Is it a banking day?', 'calendar-clock', 'Whether Thai banks are open on a day -- not a weekend or a bank holiday -- and the next day they are: when a transfer made that day arrives. Gives out date, open (yes or no), weekend, holiday (its name, when it is one) and next_open.', [
                $on('bot', 'Bank of Thailand'),
                ['name' => 'date', 'label' => 'Day', 'type' => 'template', 'required' => false, 'help' => 'Empty, today.'],
            ]),

            // --- Krungsri ---
            Kind::of('krungsri.request', Steps\KrungsriCall::class, 'Krungsri: any call', 'landmark', 'Makes any other call of Krungsri\'s APIs, as its portal (developers.krungsri.com) writes it -- account information, direct debit, deposit account checks and the rest -- signed in as the connection. Gives out status and body: what Krungsri answered.'.$unseen, [
                $krungsri,
                ['name' => 'method', 'label' => 'Method', 'type' => 'choice', 'required' => true, 'default' => 'POST', 'options' => ['GET' => 'GET', 'POST' => 'POST', 'PUT' => 'PUT', 'DELETE' => 'DELETE']],
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => '/rest/api/v1/…', 'help' => 'After the connection\'s API address.'],
                ['name' => 'body', 'label' => 'Body', 'type' => 'json', 'required' => false, 'help' => 'A JSON object, sent as it is.'],
            ], sends: true),
            Kind::of('krungsri.transfer', Steps\KrungsriCall::class, 'Krungsri: start a transfer', 'arrow-right-left', 'Starts a transfer from the business\'s Krungsri account: to an account at any Thai bank, or to PromptPay. It is not made until "Krungsri: confirm a transfer". Gives out id (what the confirmation and status go by), fee, receiver (the name the bank has for them) and raw.'.$unseen, [
                $krungsri,
                ['name' => 'from', 'label' => 'From account', 'type' => 'template', 'required' => false, 'help' => 'Left empty, the connection\'s.'],
                ['name' => 'to_kind', 'label' => 'To', 'type' => 'choice', 'required' => true, 'default' => 'account', 'options' => ['account' => 'An account', 'promptpay' => 'PromptPay']],
                ['name' => 'to_bank', 'label' => 'Their bank', 'type' => 'template', 'required' => false, 'placeholder' => '014 or SCB', 'help' => 'Its three-digit code or short name.', 'when' => ['to_kind' => 'account']],
                ['name' => 'to', 'label' => 'Their account or PromptPay', 'type' => 'template', 'required' => true],
                $amount,
                ['name' => 'note', 'label' => 'Note', 'type' => 'template', 'required' => false],
            ], sends: true),
            Kind::of('krungsri.transfer_confirm', Steps\KrungsriCall::class, 'Krungsri: confirm a transfer', 'badge-check', 'Makes a transfer "Krungsri: start a transfer" started: the money goes. Gives out status, id and raw.'.$unseen, [
                $krungsri,
                ['name' => 'id', 'label' => 'The transfer', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("transfer").id }}'],
            ], sends: true),
            Kind::of('krungsri.transfer_status', Steps\KrungsriCall::class, 'Krungsri: a transfer\'s status', 'search', 'How a transfer stands. Gives out status and raw.'.$unseen, [
                $krungsri,
                ['name' => 'id', 'label' => 'The transfer', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("transfer").id }}'],
            ]),
            Kind::of('krungsri.transfer_advice', Steps\KrungsriCall::class, 'Krungsri: a transfer\'s advice', 'file-text', 'Has Krungsri make the payment advice of a transfer made, to send the one paid. Gives out what Krungsri gives, as raw, with url when it gives one.'.$unseen, [
                $krungsri,
                ['name' => 'id', 'label' => 'The transfer', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("transfer").id }}'],
            ]),
        ];
    }
}
