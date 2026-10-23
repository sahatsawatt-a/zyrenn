<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\OpnCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Opn Payments' API (formerly Omise), one call to a step: charges, sources,
 * refunds, links, customers, schedules, events, the account -- signed in as
 * OpnCall signs in, with the secret key. Amounts are as Opn takes them: in
 * satang (15000 is 150 baht).
 */
final class Opn extends Plain
{
    private const DOCS = 'https://docs.omise.co/en';

    public function name(): string
    {
        return 'opn';
    }

    public function label(): string
    {
        return 'Opn';
    }

    public function base(Connection $connection): string
    {
        return OpnCall::API;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return OpnCall::http($connection);
    }

    public function endpoints(): array
    {
        $id = fn (string $name, string $label, string $prefix) => ['name' => $name, 'label' => $label, 'in' => 'path', 'required' => true, 'placeholder' => "{$prefix}_…"];
        $charge = $id('charge_id', 'Charge', 'chrg');
        $customer = $id('customer_id', 'Customer', 'cust');
        $schedule = $id('schedule_id', 'Schedule', 'schd');
        $amount = ['name' => 'amount', 'label' => 'Amount, in satang', 'in' => 'body', 'required' => true, 'cast' => 'number', 'placeholder' => '15000', 'help' => '15000 is 150 baht.'];
        $currency = ['name' => 'currency', 'label' => 'Currency', 'in' => 'body', 'required' => true, 'default' => 'thb', 'placeholder' => 'thb'];
        $metadata = ['name' => 'metadata', 'label' => 'Metadata', 'in' => 'body', 'cast' => 'json', 'placeholder' => '{"order": "1234"}'];
        $description = ['name' => 'description', 'label' => 'Description', 'in' => 'body'];
        $list = [
            ['name' => 'limit', 'label' => 'At most', 'in' => 'query', 'cast' => 'number', 'placeholder' => '20', 'help' => 'Up to 100.'],
            ['name' => 'offset', 'label' => 'Skip', 'in' => 'query', 'cast' => 'number'],
            ['name' => 'from', 'label' => 'From', 'in' => 'query', 'placeholder' => '2026-10-01T00:00:00Z'],
            ['name' => 'to', 'label' => 'To', 'in' => 'query'],
            ['name' => 'order', 'label' => 'Order', 'in' => 'query', 'options' => ['chronological' => 'Oldest first', 'reverse_chronological' => 'Newest first']],
        ];
        $op = fn (string $op, string $label, string $method, string $path, string $docs, array $fields = [], ?string $description = null) => Fields::endpoint($op, "Opn API: {$label}", $method, $path, self::DOCS.$docs, $fields, $description, in_array($method, ['POST', 'PATCH'], true));

        return [
            // Charges
            $op('charge_create', 'create a charge', 'POST', '/charges', '/charges-api', [
                $amount, $currency,
                ['name' => 'source', 'label' => 'Source', 'in' => 'body', 'placeholder' => 'src_… ', 'help' => 'A source\'s id, or "Opn API: create a source" first.'],
                ['name' => 'source.type', 'label' => 'Or a new source of type', 'in' => 'body', 'placeholder' => 'promptpay', 'help' => 'promptpay, truemoney_jumpapp, rabbit_linepay, shopeepay_jumpapp, mobile_banking_kbank…'],
                ['name' => 'card', 'label' => 'Card token', 'in' => 'body', 'placeholder' => 'tokn_…'],
                ['name' => 'customer', 'label' => 'Customer', 'in' => 'body', 'placeholder' => 'cust_…'],
                ['name' => 'return_uri', 'label' => 'Return URI', 'in' => 'body'],
                ['name' => 'expires_at', 'label' => 'Expires at', 'in' => 'body', 'placeholder' => '2026-10-22T00:00:00Z'],
                ['name' => 'capture', 'label' => 'Capture now', 'in' => 'body', 'cast' => 'bool'],
                $description, $metadata,
            ], 'A charge: by a source, a card token, or a customer\'s saved card.'),
            $op('charge_get', 'get a charge', 'GET', '/charges/{charge_id}', '/charges-api', [$charge]),
            $op('charges_list', 'list charges', 'GET', '/charges', '/charges-api', $list),
            $op('charge_update', 'update a charge', 'PATCH', '/charges/{charge_id}', '/charges-api', [$charge, $description, $metadata]),
            $op('charge_capture', 'capture a charge', 'POST', '/charges/{charge_id}/capture', '/charges-api', [$charge]),
            $op('charge_reverse', 'reverse a charge', 'POST', '/charges/{charge_id}/reverse', '/charges-api', [$charge]),
            $op('charge_expire', 'expire a charge', 'POST', '/charges/{charge_id}/expire', '/charges-api', [$charge]),
            $op('charge_mark_paid', 'mark a test charge paid', 'POST', '/charges/{charge_id}/mark_as_paid', '/charges-api', [$charge], 'Test keys only.'),
            $op('charge_mark_failed', 'mark a test charge failed', 'POST', '/charges/{charge_id}/mark_as_failed', '/charges-api', [$charge], 'Test keys only.'),
            $op('charge_events', 'list a charge\'s events', 'GET', '/charges/{charge_id}/events', '/events-api', [$charge, ...$list]),
            // Sources
            $op('source_create', 'create a source', 'POST', '/sources', '/sources-api', [
                ['name' => 'type', 'label' => 'Type', 'in' => 'body', 'required' => true, 'placeholder' => 'promptpay'],
                $amount, $currency,
                ['name' => 'phone_number', 'label' => 'Phone number', 'in' => 'body', 'help' => 'For truemoney.'],
                ['name' => 'platform_type', 'label' => 'Platform', 'in' => 'body', 'options' => ['IOS' => 'iOS', 'ANDROID' => 'Android', 'WEB' => 'Web']],
                ['name' => 'installment_term', 'label' => 'Instalment months', 'in' => 'body', 'cast' => 'number'],
                ['name' => 'qr_settings.image_type', 'label' => 'QR picture as', 'in' => 'body', 'options' => ['png' => 'PNG', 'svg' => 'SVG', 'jpeg' => 'JPEG']],
            ]),
            $op('source_get', 'get a source', 'GET', '/sources/{source_id}', '/sources-api', [$id('source_id', 'Source', 'src')]),
            // Refunds
            $op('refund_create', 'create a refund', 'POST', '/charges/{charge_id}/refunds', '/refunds-api', [
                $charge, $amount,
                ['name' => 'reason', 'label' => 'Reason', 'in' => 'body'],
                ['name' => 'void', 'label' => 'Void', 'in' => 'body', 'cast' => 'bool'],
                $metadata,
            ]),
            $op('refunds_list', 'list a charge\'s refunds', 'GET', '/charges/{charge_id}/refunds', '/refunds-api', [$charge, ...$list]),
            $op('refunds_all', 'list all refunds', 'GET', '/refunds', '/refunds-api', $list),
            // Links
            $op('link_create', 'create a link', 'POST', '/links', '/links-api', [
                $amount, $currency,
                ['name' => 'title', 'label' => 'Title', 'in' => 'body', 'required' => true],
                [...$description, 'required' => true],
                ['name' => 'multiple', 'label' => 'Paid many times', 'in' => 'body', 'cast' => 'bool'],
            ]),
            $op('link_get', 'get a link', 'GET', '/links/{link_id}', '/links-api', [$id('link_id', 'Link', 'link')]),
            $op('links_list', 'list links', 'GET', '/links', '/links-api', $list),
            $op('link_delete', 'delete a link', 'DELETE', '/links/{link_id}', '/links-api', [$id('link_id', 'Link', 'link')]),
            // Customers
            $op('customer_create', 'create a customer', 'POST', '/customers', '/customers-api', [
                ['name' => 'email', 'label' => 'Email', 'in' => 'body'],
                $description,
                ['name' => 'card', 'label' => 'Card token', 'in' => 'body', 'placeholder' => 'tokn_…'],
                $metadata,
            ]),
            $op('customer_get', 'get a customer', 'GET', '/customers/{customer_id}', '/customers-api', [$customer]),
            $op('customers_list', 'list customers', 'GET', '/customers', '/customers-api', $list),
            $op('customer_update', 'update a customer', 'PATCH', '/customers/{customer_id}', '/customers-api', [
                $customer,
                ['name' => 'email', 'label' => 'Email', 'in' => 'body'],
                $description,
                ['name' => 'card', 'label' => 'Add a card (token)', 'in' => 'body'],
                ['name' => 'default_card', 'label' => 'Default card', 'in' => 'body', 'placeholder' => 'card_…'],
                $metadata,
            ]),
            $op('customer_delete', 'delete a customer', 'DELETE', '/customers/{customer_id}', '/customers-api', [$customer]),
            $op('customer_cards', 'list a customer\'s cards', 'GET', '/customers/{customer_id}/cards', '/cards-api', [$customer]),
            $op('customer_card_delete', 'delete a customer\'s card', 'DELETE', '/customers/{customer_id}/cards/{card_id}', '/cards-api', [$customer, $id('card_id', 'Card', 'card')]),
            // Schedules
            $op('schedule_create', 'create a schedule', 'POST', '/schedules', '/schedules-api', [
                ['name' => 'every', 'label' => 'Every', 'in' => 'body', 'required' => true, 'cast' => 'number'],
                ['name' => 'period', 'label' => 'Period', 'in' => 'body', 'required' => true, 'options' => ['day' => 'Day', 'week' => 'Week', 'month' => 'Month']],
                ['name' => 'on.weekdays', 'label' => 'On weekdays', 'in' => 'body', 'cast' => 'list', 'placeholder' => 'monday, friday'],
                ['name' => 'on.days_of_month', 'label' => 'On days of the month', 'in' => 'body', 'cast' => 'list', 'placeholder' => '1, 15'],
                ['name' => 'on.weekday_of_month', 'label' => 'On a weekday of the month', 'in' => 'body', 'placeholder' => 'last_friday'],
                ['name' => 'start_date', 'label' => 'Start date', 'in' => 'body', 'required' => true, 'auto' => 'today'],
                ['name' => 'end_date', 'label' => 'End date', 'in' => 'body', 'required' => true, 'placeholder' => '2027-12-31'],
                ['name' => 'charge.customer', 'label' => 'Customer', 'in' => 'body', 'required' => true, 'placeholder' => 'cust_…'],
                ['name' => 'charge.amount', 'label' => 'Amount, in satang', 'in' => 'body', 'required' => true, 'cast' => 'number'],
                ['name' => 'charge.currency', 'label' => 'Currency', 'in' => 'body', 'default' => 'thb'],
                ['name' => 'charge.card', 'label' => 'Card', 'in' => 'body', 'placeholder' => 'card_…'],
                ['name' => 'charge.description', 'label' => 'Description', 'in' => 'body'],
            ]),
            $op('schedule_get', 'get a schedule', 'GET', '/schedules/{schedule_id}', '/schedules-api', [$schedule]),
            $op('schedules_list', 'list schedules', 'GET', '/schedules', '/schedules-api', $list),
            $op('schedule_delete', 'delete a schedule', 'DELETE', '/schedules/{schedule_id}', '/schedules-api', [$schedule]),
            $op('schedule_occurrences', 'list a schedule\'s occurrences', 'GET', '/schedules/{schedule_id}/occurrences', '/occurrences-api', [$schedule, ...$list]),
            $op('customer_schedules', 'list a customer\'s schedules', 'GET', '/customers/{customer_id}/schedules', '/schedules-api', [$customer, ...$list]),
            // Events and the account
            $op('event_get', 'get an event', 'GET', '/events/{event_id}', '/events-api', [$id('event_id', 'Event', 'evnt')]),
            $op('events_list', 'list events', 'GET', '/events', '/events-api', $list),
            $op('account', 'get the account', 'GET', '/account', '/account-api'),
            $op('balance', 'get the balance', 'GET', '/balance', '/balance-api'),
            $op('transfers_list', 'list transfers', 'GET', '/transfers', '/transfers-api', $list),
        ];
    }

    /**
     * What Opn says went wrong in a 200: nothing -- a declined charge is a
     * charge, failed, and given out as it is.
     */
    public function refusal(array $body): ?string
    {
        return ($body['object'] ?? null) === 'error' ? trim(($body['code'] ?? '').': '.($body['message'] ?? '')) : null;
    }
}
