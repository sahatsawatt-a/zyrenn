<?php

namespace App\Support\Workflow\Steps;

use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Template;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * "Check a payment": whether a slip a service checked pays what was asked --
 * found by its bank, for the amount, into the shop's own account or
 * PromptPay, not too long ago, and never taken before by this owner,
 * whichever workflow or service saw it first. Gives a yes or no, and the
 * reasons for a no, in words a reply to the customer can use.
 */
final class PaymentCheck implements Step
{
    public function run(StepContext $step): StepResult
    {
        $slip = $step->template('slip');

        // A slip check that failed and carried on gives out only what went wrong
        if (is_array($slip) && ! array_key_exists('valid', $slip) && is_string($slip['error'] ?? null)) {
            $slip = ['valid' => false, 'error' => $slip['error']];
        }

        if (! is_array($slip) || ! array_key_exists('valid', $slip)) {
            throw new StepFailed('Give it what a slip check gave out: {{ node("check") }}, the whole of it.');
        }

        $reasons = [];
        $found = ($slip['valid'] ?? false) === true;

        if (! $found) {
            $reasons[] = isset($slip['error']) ? 'The slip could not be checked: '.$slip['error'] : 'The bank has no such transfer.';
        }

        $amount = is_numeric($slip['amount'] ?? null) ? round((float) $slip['amount'], 2) : null;
        $wanted = ThaiPayCalls::baht($step, required: false);
        $amountOk = $wanted === null ? null : ($amount !== null && abs($amount - $wanted) < 0.005);

        if ($amountOk === false) {
            $reasons[] = $amount === null
                ? 'The slip says no amount.'
                : sprintf('It is for %s baht, not %s.', self::baht($amount), self::baht($wanted));
        }

        $toOk = self::paidTo($step, (array) ($slip['receiver'] ?? []));

        if ($toOk === false) {
            $reasons[] = 'It was not paid to this shop\'s account.';
        }

        $fresh = self::fresh($step, $slip['paid_at'] ?? null);

        if ($fresh === false) {
            $reasons[] = 'It was paid too long ago.';
        }

        $new = null;

        if ($step->setting('once') !== 'no' && $found) {
            $new = self::taken($step, (array) $slip, $amount);

            if ($new === false) {
                $reasons[] = 'This slip has been used before.';
            }
        }

        // A slip the service itself says it saw before is used, whatever was kept here
        if (($slip['duplicate'] ?? null) === true && ! in_array('This slip has been used before.', $reasons, true)) {
            $new = false;
            $reasons[] = 'This slip has been used before.';
        }

        return new StepResult([
            'ok' => $reasons === [],
            'reasons' => $reasons,
            'reason' => $reasons[0] ?? null,
            'found' => $found,
            'amount_ok' => $amountOk,
            'to_ok' => $toOk,
            'fresh' => $fresh,
            'new' => $new,
            'amount' => $amount,
            'reference' => $slip['reference'] ?? null,
            'paid_at' => $slip['paid_at'] ?? null,
        ]);
    }

    /**
     * Whether it went to one of the shop's own -- an account or PromptPay,
     * as the slip shows it, often with all but a few digits hidden: each
     * digit the slip shows must be the shop's, where it shows it. Null when
     * the step names none to go by.
     *
     * @param  array<string, mixed>  $receiver
     */
    private static function paidTo(StepContext $step, array $receiver): ?bool
    {
        $ours = array_values(array_filter(array_map(
            fn (string $one) => preg_replace('/\D/', '', $one) ?? '',
            preg_split('/[\n,]+/', $step->text('to')) ?: [],
        )));
        $name = trim($step->text('to_name'));

        if ($ours === [] && $name === '') {
            return null;
        }

        $shown = array_filter([Template::text($receiver['account'] ?? null), Template::text($receiver['proxy'] ?? null)]);

        foreach ($shown as $one) {
            foreach ($ours as $mine) {
                if (self::fits(strtolower($one), $mine)) {
                    return true;
                }
            }
        }

        return $name !== '' && is_string($receiver['name'] ?? null) && mb_stripos($receiver['name'], $name) !== false;
    }

    /**
     * A shown number -- "xxx-x-x5678-x", "081-xxx-5678" -- against one of
     * ours: its digits and hidden places, right-aligned the way banks mask.
     */
    private static function fits(string $shown, string $mine): bool
    {
        $marks = preg_replace('/[^0-9x*]/', '', $shown) ?? '';

        if (preg_match('/\d/', $marks) !== 1 || strlen($marks) > strlen($mine) + 3) {
            return false;
        }

        // A phone shown as 66812345678 or 0812345678 is the same number
        $mine = strlen($marks) === strlen($mine) ? $mine : (strlen($marks) === strlen($mine) + 1 && str_starts_with($mine, '0') ? '6'.$mine : $mine);
        $from = strlen($mine) - strlen($marks);

        if ($from < 0) {
            return false;
        }

        foreach (str_split($marks) as $at => $mark) {
            if (ctype_digit($mark) && $mine[$from + $at] !== $mark) {
                return false;
            }
        }

        return true;
    }

    /** Whether it was paid within the step's minutes; null when it sets none, or the slip gives no time. */
    private static function fresh(StepContext $step, mixed $paidAt): ?bool
    {
        $minutes = (int) $step->setting('within');

        if ($minutes <= 0 || ! is_string($paidAt) || trim($paidAt) === '') {
            return null;
        }

        try {
            $when = Carbon::parse($paidAt, 'Asia/Bangkok');
        } catch (Throwable) {
            return null;
        }

        return $when->greaterThanOrEqualTo(now()->subMinutes($minutes)) && $when->lessThanOrEqualTo(now()->addMinutes(5));
    }

    /**
     * Take the slip as paid for this owner: true when it is new -- or was
     * taken by this same run -- false when taken before. A test run takes
     * nothing, so trying a draft never uses a slip up.
     *
     * @param  array<string, mixed>  $slip
     */
    private static function taken(StepContext $step, array $slip, ?float $amount): bool
    {
        $owner = $step->owner();
        $key = $owner->ownerColumn().':'.$owner->getKey();
        $bank = (string) ($slip['sender']['bank'] ?? '');
        $reference = trim((string) ($slip['reference'] ?? ''));

        if ($reference === '') {
            return true;
        }

        $hash = sha1($bank.'|'.$reference);
        $before = DB::table('payment_slips')->where('owner', $key)->where('hash', $hash)->first();

        if ($before !== null) {
            return $before->workflow_run_id === $step->run->id;
        }

        if ($step->run->version->kind !== WorkflowVersion::TEST) {
            $kept = DB::table('payment_slips')->insertOrIgnore([
                'owner' => $key,
                'hash' => $hash,
                'reference' => mb_substr($reference, 0, 64),
                'amount' => $amount,
                'workflow_run_id' => $step->run->id,
                'taken_at' => now()->format('Y-m-d H:i:s.v'),
            ]);

            // Taken at the same moment by another run
            return $kept === 1;
        }

        return true;
    }

    private static function baht(float $amount): string
    {
        return number_format($amount, fmod($amount, 1.0) == 0.0 ? 0 : 2);
    }
}
