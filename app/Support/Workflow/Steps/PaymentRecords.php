<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;
use App\Support\ThaiPay\Sheet;
use App\Support\Workflow\Template;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/**
 * Money already moved, set beside what it was for: a bank statement matched
 * to orders, line by line, and a courier's cash-on-delivery payout read into
 * rows. Both take a spreadsheet (CSV or Excel, from the Drive) or rows a
 * step before gave, and know their columns by what Thai banks and couriers
 * call them.
 */
final class PaymentRecords implements Step
{
    /** What banks call a statement's columns. */
    private const AMOUNT_IN = ['deposit', 'credit', 'amount', 'money in', 'ฝาก', 'เงินเข้า', 'ยอดเงินเข้า', 'จำนวนเงินฝาก', 'จำนวนเงิน'];

    private const AMOUNT_OUT = ['withdrawal', 'debit', 'ถอน', 'เงินออก', 'จำนวนเงินถอน'];

    private const DATE = ['date', 'transaction date', 'value date', 'วันที่', 'วันที่ทำรายการ', 'วันที่และเวลา', 'date time'];

    private const DETAIL = ['description', 'details', 'remark', 'note', 'รายละเอียด', 'รายการ', 'หมายเหตุ', 'ช่องทาง'];

    /** What couriers call their COD payouts' columns: Flash, Kerry, J&T, Thailand Post and the rest. */
    private const TRACKING = ['tracking', 'tracking no', 'tracking number', 'awb', 'pno', 'consignment no', 'เลขพัสดุ', 'หมายเลขพัสดุ', 'เลขที่พัสดุ', 'เลขติดตามพัสดุ'];

    private const ORDER = ['order', 'order no', 'order id', 'reference', 'ref', 'customer ref', 'เลขที่คำสั่งซื้อ', 'เลขออเดอร์', 'อ้างอิง'];

    private const COD = ['cod', 'cod amount', 'cod value', 'ยอด cod', 'ยอดเก็บเงินปลายทาง', 'เก็บเงินปลายทาง', 'ยอดเงิน cod'];

    private const FEE = ['fee', 'cod fee', 'service fee', 'ค่าธรรมเนียม', 'ค่าบริการ cod', 'ค่าบริการ'];

    private const PAID = ['transfer date', 'paid date', 'payout date', 'settlement date', 'วันที่โอน', 'วันที่โอนเงิน', 'วันที่ชำระ'];

    public function run(StepContext $step): StepResult
    {
        return new StepResult(match ($step->node['type']) {
            'payments.reconcile' => self::reconcile($step),
            'payments.cod_report' => self::cod($step),
            default => throw new StepFailed("This app doesn't know the step \"{$step->node['type']}\"."),
        });
    }

    /**
     * Each order matched to a line of money in of the same amount, within
     * days of it -- the line whose words name the order first.
     *
     * @return array<string, mixed>
     */
    private static function reconcile(StepContext $step): array
    {
        $lines = self::rowsOf($step, 'statement');
        $orders = self::rowsOf($step, 'orders');

        if ($lines === []) {
            throw new StepFailed('The statement has no lines to match.');
        }

        $first = $lines[0];
        $in = Sheet::column($first, self::AMOUNT_IN, trim($step->text('statement_amount')));
        $out = Sheet::column($first, self::AMOUNT_OUT);
        $date = Sheet::column($first, self::DATE, trim($step->text('statement_date')));
        $detail = Sheet::column($first, self::DETAIL, trim($step->text('statement_detail')));

        if ($in === null) {
            throw new StepFailed('Which of the statement\'s columns is money in? Its columns: '.implode(', ', array_keys($first)).'.');
        }

        // Money in alone: a line with money out and none in is not a payment
        $money = [];

        foreach ($lines as $index => $line) {
            $amount = NumberStep::read((string) ($line[$in] ?? ''));
            $spent = $out === null ? null : NumberStep::read((string) ($line[$out] ?? ''));

            if ($amount !== null && $amount > 0 && ($spent === null || $spent == 0 || $in !== $out)) {
                $money[$index] = ['amount' => round((float) $amount, 2), 'on' => self::day($line[$date] ?? null), 'words' => mb_strtolower((string) ($line[$detail] ?? '')), 'line' => $line];
            }
        }

        $orderAmount = trim($step->text('order_amount')) ?: 'amount';
        $orderRef = trim($step->text('order_ref')) ?: 'id';
        $orderDate = trim($step->text('order_date'));
        $days = max(0, (int) ($step->setting('days') ?? 3));

        // Each order as it is matched: its amount, reference and day
        $wanted = array_map(function (array $order) use ($orderAmount, $orderRef, $orderDate) {
            $key = Sheet::column($order, ['amount', 'total', 'ยอด', 'ยอดรวม'], $orderAmount);
            $refKey = Sheet::column($order, ['id', 'order', 'reference', 'ref'], $orderRef);

            return [
                'order' => $order,
                'amount' => $key === null ? null : NumberStep::read((string) ($order[$key] ?? '')),
                'ref' => $refKey === null ? '' : mb_strtolower(trim((string) ($order[$refKey] ?? ''))),
                'on' => $orderDate === '' ? null : self::day($order[$orderDate] ?? null),
            ];
        }, $orders);
        $refs = array_values(array_filter(array_column($wanted, 'ref')));
        $fits = fn (array $want, array $line) => $want['amount'] !== null && abs($line['amount'] - (float) $want['amount']) < 0.005
            && ($want['on'] === null || $line['on'] === null || abs($want['on']->diffInDays($line['on'], false)) <= $days);
        $names = fn (array $line, string $ref) => $ref !== '' && str_contains($line['words'], $ref);
        $matched = [];
        $taken = [];
        $done = [];

        // First the lines that name their order; then by amount alone, a line naming another order last
        foreach ([true, false] as $byName) {
            foreach ($wanted as $at => $want) {
                if (isset($done[$at])) {
                    continue;
                }

                $best = null;

                foreach ($money as $index => $line) {
                    if (isset($taken[$index]) || ! $fits($want, $line) || ($byName && ! $names($line, $want['ref']))) {
                        continue;
                    }

                    $other = collect($refs)->contains(fn (string $ref) => $ref !== $want['ref'] && $names($line, $ref));

                    if ($best === null || ($best['other'] && ! $other)) {
                        $best = ['index' => $index, 'other' => $other];
                    }
                }

                if ($best !== null) {
                    $taken[$best['index']] = true;
                    $done[$at] = true;
                    $matched[$at] = ['order' => $want['order'], 'line' => $money[$best['index']]['line'], 'by' => $byName ? 'reference' : 'amount'];
                }
            }
        }

        ksort($matched);
        $matched = array_values($matched);
        $unmatched = array_values(array_map(fn (array $want) => $want['order'], array_diff_key($wanted, $done)));
        $left = array_values(array_map(fn (array $line) => $line['line'], array_diff_key($money, $taken)));

        return [
            'matched' => $matched,
            'orders_only' => $unmatched,
            'statement_only' => $left,
            'counts' => ['matched' => count($matched), 'orders_only' => count($unmatched), 'statement_only' => count($left)],
            'columns' => ['amount' => $in, 'date' => $date, 'detail' => $detail],
        ];
    }

    /**
     * A courier's COD payout, each parcel a row in the same names whichever
     * courier: tracking, order, amount, fee, net and paid_on.
     *
     * @return array<string, mixed>
     */
    private static function cod(StepContext $step): array
    {
        $rows = self::rowsOf($step, 'report');

        if ($rows === []) {
            throw new StepFailed('The report has no rows.');
        }

        $first = $rows[0];
        $tracking = Sheet::column($first, self::TRACKING, trim($step->text('tracking')));
        $amount = Sheet::column($first, self::COD, trim($step->text('amount')));
        $order = Sheet::column($first, self::ORDER, trim($step->text('order')));
        $fee = Sheet::column($first, self::FEE, trim($step->text('fee')));
        $paid = Sheet::column($first, self::PAID);

        if ($tracking === null || $amount === null) {
            throw new StepFailed('Which columns are the tracking number and the COD amount? Its columns: '.implode(', ', array_keys($first)).'. Name them in the step.');
        }

        $parcels = [];

        foreach ($rows as $row) {
            $cod = NumberStep::read((string) ($row[$amount] ?? ''));

            if (trim((string) ($row[$tracking] ?? '')) === '' || $cod === null) {
                continue;
            }

            $charged = $fee === null ? 0.0 : (float) (NumberStep::read((string) ($row[$fee] ?? '')) ?? 0);
            $parcels[] = [
                'tracking' => trim((string) $row[$tracking]),
                'order' => $order === null ? null : (trim((string) ($row[$order] ?? '')) ?: null),
                'amount' => round((float) $cod, 2),
                'fee' => round($charged, 2),
                'net' => round((float) $cod - $charged, 2),
                'paid_on' => $paid === null ? null : self::day($row[$paid] ?? null)?->toDateString(),
            ];
        }

        return [
            'parcels' => $parcels,
            'count' => count($parcels),
            'total' => round(array_sum(array_column($parcels, 'amount')), 2),
            'fees' => round(array_sum(array_column($parcels, 'fee')), 2),
            'net' => round(array_sum(array_column($parcels, 'net')), 2),
            'columns' => ['tracking' => $tracking, 'amount' => $amount, 'order' => $order, 'fee' => $fee, 'paid_on' => $paid],
        ];
    }

    /**
     * Rows a setting gives: a list a step before gave out, or a CSV or
     * Excel file in the Drive.
     *
     * @return list<array<string, mixed>>
     */
    private static function rowsOf(StepContext $step, string $setting): array
    {
        $given = $step->template($setting);

        if (is_array($given) && array_is_list($given)) {
            return array_values(array_filter($given, 'is_array'));
        }

        if (is_array($given) && is_array($given['rows'] ?? null)) {
            return array_values(array_filter($given['rows'], 'is_array'));
        }

        $file = DriveSteps::fileIfAny($step, $setting)
            ?? throw new StepFailed('Give it rows a step gave out, or a CSV or Excel file in the Drive.');

        try {
            return Sheet::rows(Storage::disk(DriveFile::DISK)->path($file->path), $file->name);
        } catch (RuntimeException $e) {
            throw new StepFailed("\"{$file->name}\": {$e->getMessage()}");
        }
    }

    /** A day as banks and couriers write it -- 21/10/2569, 2026-10-21, 21-10-26 -- or null. */
    private static function day(mixed $written): ?Carbon
    {
        $text = trim(Template::text($written));

        if ($text === '') {
            return null;
        }

        if (preg_match('#^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2,4})#', $text, $d) === 1) {
            $year = (int) $d[3];
            $year = $year < 100 ? ($year > 50 ? 2500 + $year : 2000 + $year) : $year;
            // The Buddhist year Thai banks print: 2569 is 2026
            $year = $year > 2400 ? $year - 543 : $year;

            return checkdate((int) $d[2], (int) $d[1], $year) ? Carbon::create($year, (int) $d[2], (int) $d[1], 0, 0, 0, 'Asia/Bangkok') : null;
        }

        try {
            return Carbon::parse($text, 'Asia/Bangkok')->startOfDay();
        } catch (Throwable) {
            return null;
        }
    }
}
