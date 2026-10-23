<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\StripeCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Stripe's API, one call to a step: payments, checkout, payment links,
 * customers, products and prices, invoices, subscriptions, refunds, the
 * balance and payouts, coupons, events -- signed in as StripeCall signs in.
 * Amounts are as Stripe takes them: in the currency's smallest unit (1250
 * is 12.50 baht). Yes and no are written true and false, as Stripe reads them.
 */
final class Stripe extends Plain
{
    private const DOCS = 'https://docs.stripe.com/api';

    public function name(): string
    {
        return 'stripe';
    }

    public function label(): string
    {
        return 'Stripe';
    }

    public function base(Connection $connection): string
    {
        return StripeCall::API;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return StripeCall::http($connection);
    }

    public function endpoints(): array
    {
        $id = fn (string $name, string $label, string $prefix) => ['name' => $name, 'label' => $label, 'in' => 'path', 'required' => true, 'placeholder' => "{$prefix}_…"];
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $yes = ['options' => ['true' => 'Yes', 'false' => 'No']];
        $amount = $body('amount', 'Amount', ['required' => true, 'cast' => 'number', 'help' => 'In the smallest unit: 1250 is 12.50 baht.']);
        $currency = $body('currency', 'Currency', ['required' => true, 'default' => 'thb']);
        $metadata = $body('metadata', 'Metadata', ['cast' => 'json', 'placeholder' => '{"order": "1234"}']);
        $description = $body('description', 'Description');
        $customer = $body('customer', 'Customer', ['placeholder' => 'cus_…']);
        $list = [$query('limit', 'At most', ['cast' => 'number', 'help' => 'Up to 100.']), $query('starting_after', 'After (an id)'), $query('ending_before', 'Before (an id)')];
        $search = [$query('query', 'Search', ['required' => true, 'placeholder' => 'email:"ada@example.com"']), $query('limit', 'At most', ['cast' => 'number'])];
        $items = $body('line_items', 'Line items', ['required' => true, 'cast' => 'json', 'placeholder' => '[{"price": "price_…", "quantity": 1}]']);
        $op = fn (string $op, string $label, string $method, string $path, string $docs, array $fields = []) => Fields::endpoint($op, "Stripe API: {$label}", $method, $path, self::DOCS.$docs, $fields, form: $method !== 'GET');
        $pi = $id('id', 'Payment intent', 'pi');
        $cs = $id('id', 'Checkout session', 'cs');
        $cus = $id('id', 'Customer', 'cus');
        $prod = $id('id', 'Product', 'prod');
        $price = $id('id', 'Price', 'price');
        $inv = $id('id', 'Invoice', 'in');
        $sub = $id('id', 'Subscription', 'sub');
        $link = $id('id', 'Payment link', 'plink');

        return [
            // Payment intents
            $op('payment_intent_create', 'create a payment intent', 'POST', '/payment_intents', '/payment_intents/create', [
                $amount, $currency, $customer, $description, $metadata,
                $body('payment_method_types', 'Payment methods', ['cast' => 'list', 'placeholder' => 'card, promptpay']),
                $body('automatic_payment_methods.enabled', 'Payment methods as set in the Dashboard', $yes),
                $body('payment_method', 'Payment method', ['placeholder' => 'pm_…']),
                $body('confirm', 'Confirm now', $yes),
                $body('receipt_email', 'Receipt to'),
                $body('return_url', 'Return URL'),
            ]),
            $op('payment_intent_get', 'get a payment intent', 'GET', '/payment_intents/{id}', '/payment_intents/retrieve', [$pi]),
            $op('payment_intents_list', 'list payment intents', 'GET', '/payment_intents', '/payment_intents/list', [$query('customer', 'Customer'), ...$list]),
            $op('payment_intent_update', 'update a payment intent', 'POST', '/payment_intents/{id}', '/payment_intents/update', [$pi, $body('amount', 'Amount', ['cast' => 'number']), $description, $metadata, $body('receipt_email', 'Receipt to')]),
            $op('payment_intent_confirm', 'confirm a payment intent', 'POST', '/payment_intents/{id}/confirm', '/payment_intents/confirm', [$pi, $body('payment_method', 'Payment method'), $body('return_url', 'Return URL')]),
            $op('payment_intent_capture', 'capture a payment intent', 'POST', '/payment_intents/{id}/capture', '/payment_intents/capture', [$pi, $body('amount_to_capture', 'Amount', ['cast' => 'number'])]),
            $op('payment_intent_cancel', 'cancel a payment intent', 'POST', '/payment_intents/{id}/cancel', '/payment_intents/cancel', [$pi, $body('cancellation_reason', 'Why', ['options' => ['requested_by_customer' => 'They asked', 'duplicate' => 'Duplicate', 'fraudulent' => 'Fraud', 'abandoned' => 'Abandoned']])]),
            $op('payment_intents_search', 'search payment intents', 'GET', '/payment_intents/search', '/payment_intents/search', $search),
            // Checkout
            $op('checkout_create', 'create a checkout session', 'POST', '/checkout/sessions', '/checkout/sessions/create', [
                $body('mode', 'Mode', ['required' => true, 'default' => 'payment', 'options' => ['payment' => 'Payment', 'subscription' => 'Subscription', 'setup' => 'Save a card']]),
                $items,
                $body('success_url', 'Success URL', ['required' => true]),
                $body('cancel_url', 'Cancel URL'),
                $customer, $body('customer_email', 'Customer email'), $body('client_reference_id', 'Your reference'),
                $body('payment_method_types', 'Payment methods', ['cast' => 'list']),
                $metadata,
            ]),
            $op('checkout_get', 'get a checkout session', 'GET', '/checkout/sessions/{id}', '/checkout/sessions/retrieve', [$cs]),
            $op('checkout_list', 'list checkout sessions', 'GET', '/checkout/sessions', '/checkout/sessions/list', [$query('customer', 'Customer'), $query('payment_intent', 'Payment intent'), ...$list]),
            $op('checkout_expire', 'expire a checkout session', 'POST', '/checkout/sessions/{id}/expire', '/checkout/sessions/expire', [$cs]),
            $op('checkout_line_items', 'list a checkout session\'s items', 'GET', '/checkout/sessions/{id}/line_items', '/checkout/sessions/line_items', [$cs, ...$list]),
            // Payment links
            $op('payment_link_create', 'create a payment link', 'POST', '/payment_links', '/payment_links/payment_links/create', [$items, $metadata, $body('after_completion', 'After paying', ['cast' => 'json', 'placeholder' => '{"type": "redirect", "redirect": {"url": "https://…"}}'])]),
            $op('payment_link_get', 'get a payment link', 'GET', '/payment_links/{id}', '/payment_links/payment_links/retrieve', [$link]),
            $op('payment_links_list', 'list payment links', 'GET', '/payment_links', '/payment_links/payment_links/list', [$query('active', 'Active', $yes), ...$list]),
            $op('payment_link_update', 'update a payment link', 'POST', '/payment_links/{id}', '/payment_links/payment_links/update', [$link, $body('active', 'Active', $yes), $metadata]),
            // Customers
            $op('customer_create', 'create a customer', 'POST', '/customers', '/customers/create', [$body('email', 'Email'), $body('name', 'Name'), $body('phone', 'Phone'), $description, $metadata]),
            $op('customer_get', 'get a customer', 'GET', '/customers/{id}', '/customers/retrieve', [$cus]),
            $op('customers_list', 'list customers', 'GET', '/customers', '/customers/list', [$query('email', 'Email'), ...$list]),
            $op('customer_update', 'update a customer', 'POST', '/customers/{id}', '/customers/update', [$cus, $body('email', 'Email'), $body('name', 'Name'), $body('phone', 'Phone'), $description, $metadata]),
            $op('customer_delete', 'delete a customer', 'DELETE', '/customers/{id}', '/customers/delete', [$cus]),
            $op('customers_search', 'search customers', 'GET', '/customers/search', '/customers/search', $search),
            // Products and prices
            $op('product_create', 'create a product', 'POST', '/products', '/products/create', [$body('name', 'Name', ['required' => true]), $description, $body('default_price_data', 'Its price', ['cast' => 'json', 'placeholder' => '{"currency": "thb", "unit_amount": 15000}']), $metadata]),
            $op('product_get', 'get a product', 'GET', '/products/{id}', '/products/retrieve', [$prod]),
            $op('products_list', 'list products', 'GET', '/products', '/products/list', [$query('active', 'Active', $yes), ...$list]),
            $op('product_update', 'update a product', 'POST', '/products/{id}', '/products/update', [$prod, $body('name', 'Name'), $description, $body('active', 'Active', $yes), $metadata]),
            $op('product_delete', 'delete a product', 'DELETE', '/products/{id}', '/products/delete', [$prod]),
            $op('price_create', 'create a price', 'POST', '/prices', '/prices/create', [
                $body('product', 'Product', ['required' => true]), $currency,
                $body('unit_amount', 'Amount', ['required' => true, 'cast' => 'number']),
                $body('recurring.interval', 'Recurs every', ['options' => ['day' => 'Day', 'week' => 'Week', 'month' => 'Month', 'year' => 'Year']]),
                $body('recurring.interval_count', 'Recurs every so many', ['cast' => 'number']),
                $body('nickname', 'Nickname'), $metadata,
            ]),
            $op('price_get', 'get a price', 'GET', '/prices/{id}', '/prices/retrieve', [$price]),
            $op('prices_list', 'list prices', 'GET', '/prices', '/prices/list', [$query('product', 'Product'), $query('active', 'Active', $yes), ...$list]),
            $op('price_update', 'update a price', 'POST', '/prices/{id}', '/prices/update', [$price, $body('active', 'Active', $yes), $body('nickname', 'Nickname'), $metadata]),
            // Invoices
            $op('invoice_create', 'create an invoice', 'POST', '/invoices', '/invoices/create', [
                [...$customer, 'required' => true],
                $body('collection_method', 'Collected by', ['options' => ['send_invoice' => 'Emailing it', 'charge_automatically' => 'Charging the saved card']]),
                $body('days_until_due', 'Due in, days', ['cast' => 'number']),
                $body('auto_advance', 'Finalize by itself', $yes), $description, $metadata,
            ]),
            $op('invoice_item_create', 'add an invoice line', 'POST', '/invoiceitems', '/invoiceitems/create', [
                [...$customer, 'required' => true], $body('invoice', 'Invoice', ['placeholder' => 'in_…']),
                $body('amount', 'Amount', ['cast' => 'number']), $body('currency', 'Currency', ['default' => 'thb']), $body('price', 'Or a price'), $description,
            ]),
            $op('invoice_get', 'get an invoice', 'GET', '/invoices/{id}', '/invoices/retrieve', [$inv]),
            $op('invoices_list', 'list invoices', 'GET', '/invoices', '/invoices/list', [$query('customer', 'Customer'), $query('status', 'Status', ['options' => ['draft' => 'Draft', 'open' => 'Open', 'paid' => 'Paid', 'uncollectible' => 'Uncollectible', 'void' => 'Void']]), ...$list]),
            $op('invoice_finalize', 'finalize an invoice', 'POST', '/invoices/{id}/finalize', '/invoices/finalize', [$inv]),
            $op('invoice_send', 'send an invoice', 'POST', '/invoices/{id}/send', '/invoices/send', [$inv]),
            $op('invoice_pay', 'pay an invoice', 'POST', '/invoices/{id}/pay', '/invoices/pay', [$inv]),
            $op('invoice_void', 'void an invoice', 'POST', '/invoices/{id}/void', '/invoices/void', [$inv]),
            $op('invoice_delete', 'delete a draft invoice', 'DELETE', '/invoices/{id}', '/invoices/delete', [$inv]),
            // Subscriptions
            $op('subscription_create', 'create a subscription', 'POST', '/subscriptions', '/subscriptions/create', [
                [...$customer, 'required' => true],
                $body('items', 'Items', ['required' => true, 'cast' => 'json', 'placeholder' => '[{"price": "price_…"}]']),
                $body('trial_period_days', 'Trial, days', ['cast' => 'number']),
                $body('collection_method', 'Collected by', ['options' => ['charge_automatically' => 'Charging the saved card', 'send_invoice' => 'Emailing an invoice']]),
                $body('days_until_due', 'Due in, days', ['cast' => 'number']), $metadata,
            ]),
            $op('subscription_get', 'get a subscription', 'GET', '/subscriptions/{id}', '/subscriptions/retrieve', [$sub]),
            $op('subscriptions_list', 'list subscriptions', 'GET', '/subscriptions', '/subscriptions/list', [$query('customer', 'Customer'), $query('price', 'Price'), $query('status', 'Status'), ...$list]),
            $op('subscription_update', 'update a subscription', 'POST', '/subscriptions/{id}', '/subscriptions/update', [$sub, $body('items', 'Items', ['cast' => 'json']), $body('cancel_at_period_end', 'End when paid up', $yes), $metadata]),
            $op('subscription_cancel', 'cancel a subscription', 'DELETE', '/subscriptions/{id}', '/subscriptions/cancel', [$sub]),
            // Refunds and charges
            $op('refund_create', 'create a refund', 'POST', '/refunds', '/refunds/create', [
                $body('payment_intent', 'Payment intent', ['placeholder' => 'pi_…']), $body('charge', 'Or a charge', ['placeholder' => 'ch_…']),
                $body('amount', 'Amount', ['cast' => 'number', 'help' => 'Empty, all of it.']),
                $body('reason', 'Why', ['options' => ['requested_by_customer' => 'They asked', 'duplicate' => 'Paid twice', 'fraudulent' => 'Fraud']]), $metadata,
            ]),
            $op('refund_get', 'get a refund', 'GET', '/refunds/{id}', '/refunds/retrieve', [$id('id', 'Refund', 're')]),
            $op('refunds_list', 'list refunds', 'GET', '/refunds', '/refunds/list', [$query('payment_intent', 'Payment intent'), $query('charge', 'Charge'), ...$list]),
            $op('charge_get', 'get a charge', 'GET', '/charges/{id}', '/charges/retrieve', [$id('id', 'Charge', 'ch')]),
            $op('charges_list', 'list charges', 'GET', '/charges', '/charges/list', [$query('customer', 'Customer'), $query('payment_intent', 'Payment intent'), ...$list]),
            // Money
            $op('balance', 'get the balance', 'GET', '/balance', '/balance/balance_retrieve'),
            $op('balance_transactions', 'list balance transactions', 'GET', '/balance_transactions', '/balance_transactions/list', [$query('type', 'Type'), $query('payout', 'Payout'), ...$list]),
            $op('payouts_list', 'list payouts', 'GET', '/payouts', '/payouts/list', [$query('status', 'Status'), ...$list]),
            $op('payout_create', 'create a payout', 'POST', '/payouts', '/payouts/create', [$amount, $currency, $description, $metadata]),
            // Coupons and promotion codes
            $op('coupon_create', 'create a coupon', 'POST', '/coupons', '/coupons/create', [
                $body('percent_off', 'Percent off', ['cast' => 'number']), $body('amount_off', 'Or amount off', ['cast' => 'number']), $body('currency', 'Currency'),
                $body('duration', 'For', ['options' => ['once' => 'Once', 'repeating' => 'Some months', 'forever' => 'Ever']]), $body('duration_in_months', 'Months', ['cast' => 'number']),
                $body('name', 'Name'), $body('max_redemptions', 'Most uses', ['cast' => 'number']),
            ]),
            $op('coupons_list', 'list coupons', 'GET', '/coupons', '/coupons/list', $list),
            $op('promotion_code_create', 'create a promotion code', 'POST', '/promotion_codes', '/promotion_codes/create', [$body('coupon', 'Coupon', ['required' => true]), $body('code', 'Code'), $body('max_redemptions', 'Most uses', ['cast' => 'number'])]),
            // Events
            $op('event_get', 'get an event', 'GET', '/events/{id}', '/events/retrieve', [$id('id', 'Event', 'evt')]),
            $op('events_list', 'list events', 'GET', '/events', '/events/list', [$query('type', 'Type', ['placeholder' => 'checkout.session.completed']), ...$list]),
        ];
    }
}
