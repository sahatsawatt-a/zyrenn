<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\Template;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * Opn Payments' calls (formerly Omise; docs.omise.co), each a kind of step
 * of its own (ServiceKinds names them; this runs them): a payment taken --
 * a PromptPay QR, TrueMoney, Rabbit LINE Pay, ShopeePay, a bank's app, a
 * saved card -- read, listed and refunded; a payment link; customers and
 * the charges made to them on a schedule; and any other call, written out.
 *
 * Amounts are written in baht and sent in satang. The secret key is the
 * whole of it, and says itself whether it is a test key (skey_test_…):
 * every step says so in its "test".
 */
final class OpnCall implements Step
{
    public const API = 'https://api.omise.co';

    public const VERSION = '2019-05-29';

    /** How a payment can be made, as Opn names each source -- and whether the payer is sent somewhere to pay. */
    public const METHODS = [
        'promptpay' => 'PromptPay QR',
        'truemoney_jumpapp' => 'TrueMoney (the app)',
        'truemoney' => 'TrueMoney (by phone number)',
        'rabbit_linepay' => 'Rabbit LINE Pay',
        'shopeepay_jumpapp' => 'ShopeePay',
        'mobile_banking_kbank' => 'K PLUS',
        'mobile_banking_scb' => 'SCB EASY',
        'mobile_banking_bay' => 'KMA (Krungsri)',
        'mobile_banking_bbl' => 'Bualuang mBanking',
        'mobile_banking_ktb' => 'Krungthai NEXT',
        'customer' => 'A saved card (a customer\'s)',
    ];

    public function run(StepContext $step): StepResult
    {
        $opn = self::connection($step);

        return new StepResult(match ($step->node['type']) {
            'opn.charge_create' => self::chargeCreate($step, $opn),
            'opn.link_create' => self::linkCreate($step, $opn),
            'opn.charge' => self::charge(self::ask($opn, 'GET', '/charges/'.self::id($step, 'charge', 'chrg_'))),
            'opn.charges' => self::charges($step, $opn),
            'opn.refund_create' => self::refund($step, $opn),
            'opn.mark' => self::mark($step, $opn),
            'opn.customer_create' => self::customerCreate($step, $opn),
            'opn.customer' => self::customer(self::ask($opn, 'GET', '/customers/'.self::id($step, 'customer', 'cust_'))),
            'opn.schedule_create' => self::scheduleCreate($step, $opn),
            'opn.schedules' => self::schedules($step, $opn),
            'opn.schedule_cancel' => self::schedule(self::send($step, $opn, 'DELETE', '/schedules/'.self::id($step, 'schedule', 'schd_'), [])),
            'opn.request' => self::request($step, $opn),

            default => throw new StepFailed("This app doesn't know the Opn step \"{$step->node['type']}\"."),
        });
    }

    // --- Payments ---

    /**
     * A payment asked for: a source of the kind chosen made into a charge
     * at once. A PromptPay QR is kept in the Drive as a picture to send;
     * the other ways give the address the payer goes to, to pay.
     *
     * @return array<string, mixed>
     */
    private static function chargeCreate(StepContext $step, Connection $opn): array
    {
        $method = (string) ($step->setting('method') ?: 'promptpay');

        if (! isset(self::METHODS[$method])) {
            throw new StepFailed("Opn has no way to pay called \"{$method}\".");
        }

        $amount = self::satang($step);
        $back = trim($step->text('back'));
        $data = [
            'amount' => $amount,
            'currency' => 'thb',
            'description' => trim($step->text('description')) ?: null,
            'metadata' => self::metadata($step),
            'return_uri' => $back ?: null,
        ];

        if ($method === 'customer') {
            $data['customer'] = self::id($step, 'customer', 'cust_');
        } else {
            $source = ['type' => $method, 'amount' => $amount, 'currency' => 'thb'];

            if ($method === 'truemoney') {
                $source['phone_number'] = self::phone($step);
            }

            if ($method === 'promptpay') {
                $source['qr_settings'] = ['image_type' => 'png'];
                $minutes = (int) ($step->setting('minutes') ?: 0);
                $data['expires_at'] = $minutes > 0 ? now()->addMinutes(min($minutes, 24 * 60))->toIso8601ZuluString() : null;
            } elseif ($back === '') {
                throw new StepFailed('Give it a page to come back to after paying: the payer is sent away to pay, and back there.');
            }

            $data['source'] = $source;
        }

        $charge = self::charge(self::send($step, $opn, 'POST', '/charges', array_filter($data, fn ($value) => $value !== null && $value !== [])));

        if ($method === 'promptpay' && is_string($charge['qr_url'])) {
            $charge['file'] = self::keepQr($step, $opn, $charge['qr_url'], 'QR '.($charge['reference'] ?? $charge['id']).'.png');
        }

        return $charge;
    }

    /**
     * A payment link anyone can pay by, on Opn's own page: by card, and
     * whatever else the account takes.
     *
     * @return array<string, mixed>
     */
    private static function linkCreate(StepContext $step, Connection $opn): array
    {
        $link = self::send($step, $opn, 'POST', '/links', [
            'amount' => self::satang($step),
            'currency' => 'thb',
            'title' => SearchSteps::needs($step, 'title', 'no title for what is paid for'),
            'description' => trim($step->text('description')) ?: SearchSteps::needs($step, 'title', 'no title'),
            'multiple' => $step->setting('multiple') === 'yes',
        ]);

        return ['url' => $link['payment_uri'] ?? null, 'id' => $link['id'] ?? null, 'amount' => self::baht($link['amount'] ?? null), 'multiple' => (bool) ($link['multiple'] ?? false), 'test' => ! ($link['livemode'] ?? false)];
    }

    /**
     * @return array<string, mixed>
     */
    private static function charges(StepContext $step, Connection $opn): array
    {
        $since = trim($step->text('since'));
        $only = (string) ($step->setting('status') ?: 'any');
        $found = self::ask($opn, 'GET', '/charges', array_filter([
            'from' => $since === '' ? null : self::when($since),
            'limit' => SearchSteps::count($step, 'count', 20, 100),
            'order' => 'reverse_chronological',
        ]));
        $charges = array_values(array_filter(
            array_map(self::charge(...), array_values(array_filter((array) ($found['data'] ?? []), is_array(...)))),
            fn (array $one) => $only === 'any' || $one['status'] === $only,
        ));

        return ['payments' => $charges, 'count' => count($charges), 'total' => $found['total'] ?? null];
    }

    /**
     * Money given back: all of what is left of a payment, or the amount
     * said. Not every way of paying can be: a PromptPay or bank app payment
     * is given back by the shop itself.
     *
     * @return array<string, mixed>
     */
    private static function refund(StepContext $step, Connection $opn): array
    {
        $id = self::id($step, 'charge', 'chrg_');
        $written = trim($step->text('amount'));

        if ($written === '') {
            $charge = self::ask($opn, 'GET', "/charges/{$id}");
            $amount = (int) ($charge['amount'] ?? 0) - (int) ($charge['refunded_amount'] ?? 0);

            if ($amount <= 0) {
                throw new StepFailed('Nothing of this payment is left to give back.');
            }
        } else {
            $amount = self::satang($step);
        }

        $refund = self::send($step, $opn, 'POST', "/charges/{$id}/refunds", array_filter([
            'amount' => $amount,
            'reason' => mb_substr(trim($step->text('reason')), 0, 255) ?: null,
            'metadata' => self::metadata($step),
        ], fn ($value) => $value !== null && $value !== []));

        return ['id' => $refund['id'] ?? null, 'payment' => $refund['charge'] ?? $id, 'amount' => self::baht($refund['amount'] ?? null), 'voided' => (bool) ($refund['voided'] ?? false), 'status' => $refund['status'] ?? null, 'test' => ! ($refund['livemode'] ?? false)];
    }

    /**
     * A test payment marked paid or failed, as a payer would have: to try a
     * workflow through without paying. Only with a test key.
     *
     * @return array<string, mixed>
     */
    private static function mark(StepContext $step, Connection $opn): array
    {
        if (! self::testing($opn)) {
            throw new StepFailed('Only a test payment can be marked: this connection\'s key is a live one.');
        }

        $how = $step->setting('as') === 'failed' ? 'mark_as_failed' : 'mark_as_paid';

        return self::charge(self::send($step, $opn, 'POST', '/charges/'.self::id($step, 'charge', 'chrg_')."/{$how}", []));
    }

    // --- Customers and schedules ---

    /**
     * @return array<string, mixed>
     */
    private static function customerCreate(StepContext $step, Connection $opn): array
    {
        return self::customer(self::send($step, $opn, 'POST', '/customers', array_filter([
            'email' => trim($step->text('email')) ?: null,
            'description' => trim($step->text('description')) ?: null,
            'card' => trim($step->text('card')) ?: null,
            'metadata' => self::metadata($step),
        ], fn ($value) => $value !== null && $value !== [])));
    }

    /**
     * A customer charged on a schedule, from their saved card: every so
     * many days, weeks or months, from a day until a day.
     *
     * @return array<string, mixed>
     */
    private static function scheduleCreate(StepContext $step, Connection $opn): array
    {
        $period = (string) ($step->setting('period') ?: 'month');
        $on = trim($step->text('on'));
        $start = self::day(trim($step->text('start')) ?: 'today');

        return self::schedule(self::send($step, $opn, 'POST', '/schedules', [
            'every' => max(1, (int) ($step->setting('every') ?: 1)),
            'period' => $period,
            ...match ($period) {
                'week' => ['on' => ['weekdays' => self::weekdays($on ?: strtolower(now()->parse($start)->englishDayOfWeek))]],
                'month' => ['on' => preg_match('/^\d/', $on ?: '1') === 1
                    ? ['days_of_month' => array_map('intval', preg_split('/[\s,]+/', $on ?: (string) now()->parse($start)->day) ?: [])]
                    : ['weekday_of_month' => strtolower(str_replace(' ', '_', $on))]],
                default => [],
            },
            'start_date' => $start,
            'end_date' => self::day(SearchSteps::needs($step, 'end', 'no day for the charges to end on')),
            'charge' => array_filter([
                'customer' => self::id($step, 'customer', 'cust_'),
                'amount' => self::satang($step),
                'currency' => 'thb',
                'description' => trim($step->text('description')) ?: null,
            ]),
        ]));
    }

    /**
     * @return array<string, mixed>
     */
    private static function schedules(StepContext $step, Connection $opn): array
    {
        $customer = trim($step->text('customer'));
        $found = self::ask($opn, 'GET', $customer === '' ? '/schedules' : '/customers/'.self::id($step, 'customer', 'cust_').'/schedules', [
            'limit' => SearchSteps::count($step, 'count', 20, 100),
            'order' => 'reverse_chronological',
        ]);
        $schedules = array_map(self::schedule(...), array_values(array_filter((array) ($found['data'] ?? []), is_array(...))));

        return ['schedules' => $schedules, 'count' => count($schedules)];
    }

    /**
     * Any call of Opn's API, as its docs write it, with the connection's key.
     *
     * @return array<string, mixed>
     */
    private static function request(StepContext $step, Connection $opn): array
    {
        $method = strtoupper((string) ($step->setting('method') ?: 'GET'));
        $path = '/'.ltrim(SearchSteps::needs($step, 'path', 'no path to call'), '/');
        $params = array_map(fn ($value) => Template::text($value), $step->fields('params'));
        $answer = $method === 'GET' ? self::ask($opn, 'GET', $path, $params) : self::send($step, $opn, $method, $path, $params);

        return ['answer' => $answer, 'test' => self::testing($opn)];
    }

    // --- What Opn gives back ---

    /**
     * A charge as a step gives it out.
     *
     * @param  array<mixed>  $one
     * @return array<string, mixed>
     */
    public static function charge(array $one): array
    {
        $source = is_array($one['source'] ?? null) ? $one['source'] : [];
        $metadata = is_array($one['metadata'] ?? null) ? $one['metadata'] : [];

        return [
            'id' => $one['id'] ?? null,
            'status' => $one['status'] ?? null,
            'paid' => (bool) ($one['paid'] ?? false),
            'amount' => self::baht($one['amount'] ?? null),
            'refunded' => self::baht($one['refunded_amount'] ?? 0),
            'method' => $source['type'] ?? (is_array($one['card'] ?? null) || is_string($one['customer'] ?? null) ? 'card' : null),
            'url' => $one['authorize_uri'] ?? null,
            'qr_url' => $source['scannable_code']['image']['download_uri'] ?? null,
            'reference' => is_scalar($metadata['reference'] ?? null) ? (string) $metadata['reference'] : null,
            'description' => $one['description'] ?? null,
            'customer' => is_string($one['customer'] ?? null) ? $one['customer'] : ($one['customer']['id'] ?? null),
            'schedule' => is_string($one['schedule'] ?? null) ? $one['schedule'] : ($one['schedule']['id'] ?? null),
            'failure' => $one['failure_message'] ?? null,
            'failure_code' => $one['failure_code'] ?? null,
            'paid_at' => $one['paid_at'] ?? null,
            'expires_at' => $one['expires_at'] ?? null,
            'created_at' => $one['created_at'] ?? null,
            'metadata' => (object) $metadata,
            'test' => ! ($one['livemode'] ?? false),
        ];
    }

    /**
     * @param  array<mixed>  $one
     * @return array<string, mixed>
     */
    private static function customer(array $one): array
    {
        $cards = array_map(fn (array $card) => [
            'id' => $card['id'] ?? null,
            'brand' => $card['brand'] ?? null,
            'last_digits' => $card['last_digits'] ?? null,
            'expires' => isset($card['expiration_month'], $card['expiration_year']) ? sprintf('%02d/%d', $card['expiration_month'], $card['expiration_year']) : null,
        ], array_values(array_filter((array) ($one['cards']['data'] ?? []), is_array(...))));

        return [
            'id' => $one['id'] ?? null,
            'email' => $one['email'] ?? null,
            'description' => $one['description'] ?? null,
            'cards' => $cards,
            'has_card' => $cards !== [],
            'metadata' => (object) (is_array($one['metadata'] ?? null) ? $one['metadata'] : []),
            'test' => ! ($one['livemode'] ?? false),
        ];
    }

    /**
     * @param  array<mixed>  $one
     * @return array<string, mixed>
     */
    private static function schedule(array $one): array
    {
        $charge = is_array($one['charge'] ?? null) ? $one['charge'] : [];

        return [
            'id' => $one['id'] ?? null,
            'status' => $one['status'] ?? null,
            'active' => (bool) ($one['active'] ?? false),
            'ended' => (bool) ($one['deleted'] ?? false) || in_array($one['status'] ?? null, ['expired', 'deleted', 'suspended'], true),
            'in_words' => $one['in_words'] ?? null,
            'amount' => self::baht($charge['amount'] ?? null),
            'customer' => $charge['customer'] ?? null,
            'next' => array_slice((array) ($one['next_occurrences_on'] ?? []), 0, 5),
            'starts' => $one['start_on'] ?? null,
            'ends' => $one['end_on'] ?? null,
            'test' => ! ($one['livemode'] ?? false),
        ];
    }

    // --- Settings ---

    /** An amount in baht, as Opn takes it: satang. */
    private static function satang(StepContext $step): int
    {
        $baht = (float) ThaiPayCalls::baht($step);

        return $baht >= 20 ? (int) round($baht * 100) : throw new StepFailed('Opn takes payments of 20 baht or more.');
    }

    public static function baht(mixed $satang): ?float
    {
        return is_numeric($satang) ? round((int) $satang / 100, 2) : null;
    }

    /**
     * The step's reference and metadata, kept with the payment and given
     * back with it -- and in what its trigger gives out.
     *
     * @return array<string, mixed>
     */
    private static function metadata(StepContext $step): array
    {
        $reference = trim($step->text('reference'));

        return array_filter([
            ...array_map(fn ($value) => Template::text($value), $step->fields('metadata')),
            'reference' => $reference === '' ? null : mb_substr($reference, 0, 255),
        ], fn ($value) => $value !== null && $value !== '');
    }

    private static function id(StepContext $step, string $setting, string $prefix): string
    {
        $id = trim($step->text($setting));

        return preg_match('/^'.$prefix.'(test_)?[a-z0-9]+$/', $id) === 1 ? $id : throw new StepFailed($id === '' ? "There is no {$setting} to work on: its id begins {$prefix}." : "\"{$id}\" is not an Opn {$setting}: its id begins {$prefix}.");
    }

    private static function phone(StepContext $step): string
    {
        $phone = preg_replace('/\D/', '', $step->text('phone')) ?? '';
        $phone = str_starts_with($phone, '66') ? '0'.substr($phone, 2) : $phone;

        return preg_match('/^0\d{9}$/', $phone) === 1 ? $phone : throw new StepFailed('TrueMoney by phone needs the payer\'s phone number: 10 digits, 0812345678.');
    }

    /**
     * @return list<string>
     */
    private static function weekdays(string $written): array
    {
        $days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
        $named = array_map(fn (string $one) => collect($days)->first(fn (string $day) => str_starts_with($day, strtolower(trim($one))) && strlen(trim($one)) >= 2), preg_split('/[\s,]+/', $written) ?: []);

        return array_values(array_unique(array_filter($named))) ?: throw new StepFailed("\"{$written}\" names no days of the week: monday, friday.");
    }

    private static function day(string $written): string
    {
        try {
            return now('Asia/Bangkok')->parse($written)->toDateString();
        } catch (\Throwable) {
            throw new StepFailed("\"{$written}\" is not a day: write it as 2026-10-21, or tomorrow.");
        }
    }

    private static function when(string $written): string
    {
        try {
            return now('Asia/Bangkok')->parse($written)->utc()->toIso8601ZuluString();
        } catch (\Throwable) {
            throw new StepFailed("\"{$written}\" is not a time: write it as 2026-10-01, or 7 days ago.");
        }
    }

    // --- Calling Opn ---

    private static function connection(StepContext $step): Connection
    {
        $opn = ThaiPayCalls::connection($step, Services::OPN, 'Opn');

        return filled($opn->secret('secret_key')) ? $opn : throw new StepFailed("\"{$opn->name}\" has no secret key: give it one on the connection.");
    }

    /** Whether the connection's key is a test key: nothing paid is real. */
    public static function testing(Connection $opn): bool
    {
        return str_contains((string) $opn->secret('secret_key'), '_test_');
    }

    public static function http(Connection $opn): PendingRequest
    {
        return Http::timeout(30)->acceptJson()->asForm()
            ->withBasicAuth((string) $opn->secret('secret_key'), '')
            ->withHeaders(['Omise-Version' => self::VERSION]);
    }

    /**
     * A call that only asks.
     *
     * @param  array<string, mixed>  $query
     * @return array<mixed>
     */
    public static function ask(Connection $opn, string $method, string $path, array $query = []): array
    {
        return ThaiPayCalls::answer('Opn', fn () => self::http($opn)->send($method, self::API.$path, ['query' => $query]));
    }

    /**
     * A call that makes or changes something, kept as a send of the step's own.
     *
     * @param  array<string, mixed>  $data
     * @return array<mixed>
     */
    private static function send(StepContext $step, Connection $opn, string $method, string $path, array $data): array
    {
        return $step->deliver(Services::OPN, "{$method} {$path}", $step->sendKey(), fn () => ThaiPayCalls::answer(
            'Opn',
            fn () => self::http($opn)->send($method, self::API.$path, $method === 'DELETE' ? [] : ['form_params' => self::form($data)]),
            sends: true,
        ));
    }

    /**
     * Yes and no as Opn reads them in a form.
     *
     * @param  array<mixed>  $data
     * @return array<mixed>
     */
    private static function form(array $data): array
    {
        return array_map(fn ($value) => match (true) {
            is_bool($value) => $value ? 'true' : 'false',
            is_array($value) => self::form($value),
            default => $value,
        }, $data);
    }

    /**
     * The PromptPay QR's picture fetched from Opn and kept in the Drive.
     *
     * @return array<string, mixed>|null
     */
    private static function keepQr(StepContext $step, Connection $opn, string $url, string $name): ?array
    {
        // Only Opn's own documents are fetched, with its key
        if (! str_starts_with($url, self::API.'/')) {
            return null;
        }

        try {
            $response = self::http($opn)->accept('image/*')->get($url);
        } catch (ConnectionException) {
            return null;
        }

        return $response->successful() ? QrPictures::keep($step, $response->body(), $name) : null;
    }
}
