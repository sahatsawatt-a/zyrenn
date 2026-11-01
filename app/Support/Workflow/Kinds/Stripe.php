<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Stripe's steps: payments, customers, invoices, products and
 * subscriptions, and the account. Run by Steps\StripeCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Stripe
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'Stripe', 'type' => 'connection', 'required' => true, 'services' => ['stripe']];
        $amount = ['name' => 'amount', 'label' => 'Amount', 'type' => 'template', 'required' => true, 'placeholder' => '12.50', 'help' => 'As people write it: 12.50, or 1200 for yen.'];
        $currency = ['name' => 'currency', 'label' => 'Currency', 'type' => 'template', 'required' => false, 'placeholder' => 'thb', 'help' => 'Three letters: thb, usd, jpy. Empty, thb.'];
        $name = ['name' => 'name', 'label' => 'What it is for', 'type' => 'template', 'required' => true, 'placeholder' => 'Khao soi for two'];
        $price = ['name' => 'price', 'label' => 'Or a price in Stripe', 'type' => 'template', 'required' => false, 'placeholder' => 'price_…', 'help' => 'Its id; given, the amount, currency and name are not needed.'];
        $quantity = ['name' => 'quantity', 'label' => 'How many', 'type' => 'number', 'required' => false, 'default' => 1];
        $metadata = ['name' => 'metadata', 'label' => 'Metadata', 'type' => 'fields', 'required' => false, 'default' => [], 'help' => 'Your own values kept with it, like order 1234; they come back with what Stripe sends.'];
        $customer = ['name' => 'customer', 'label' => 'Customer', 'type' => 'template', 'required' => true, 'placeholder' => 'cus_…'];
        $count = ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 20, 'help' => 'At most 100.'];
        $person = [
            ['name' => 'email', 'label' => 'Email', 'type' => 'template', 'required' => false],
            ['name' => 'name', 'label' => 'Name', 'type' => 'template', 'required' => false],
            ['name' => 'phone', 'label' => 'Phone', 'type' => 'template', 'required' => false],
            ['name' => 'description', 'label' => 'Note', 'type' => 'template', 'required' => false],
            $metadata,
        ];
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings) => Kind::of($type, Steps\StripeCall::class, $label, $icon, $description, [$as, ...array_values($settings)]);
        $once = ' Made once, however often the step is tried.';

        return [
            // Payments
            $kind('stripe.payment_link_create', 'Stripe: make a payment link', 'link', 'Makes a link anyone can pay by -- to send in a chat or an email. Gives out url, and its id.'.$once, [$amount, $currency, $name, $price, $quantity, ['name' => 'after', 'label' => 'Then go to', 'type' => 'template', 'required' => false, 'placeholder' => 'https://example.com/thanks', 'help' => 'A page the payer is sent to once paid. Empty, Stripe\'s own.'], $metadata]),
            $kind('stripe.checkout_create', 'Stripe: make a checkout page', 'credit-card', 'Makes a checkout page for one payment, or a subscription at a price that recurs, for one payer. Gives out url, id and expires_at.'.$once, [
                ['name' => 'mode', 'label' => 'For', 'type' => 'choice', 'required' => true, 'default' => 'payment', 'options' => ['payment' => 'One payment', 'subscription' => 'A subscription (a price that recurs)']],
                [...$amount, 'required' => false, 'help' => 'For one payment: as people write it, 12.50.', 'when' => ['mode' => 'payment']],
                [...$currency, 'when' => ['mode' => 'payment']],
                [...$name, 'required' => false, 'when' => ['mode' => 'payment']],
                $price,
                $quantity,
                ['name' => 'success_url', 'label' => 'Once paid, go to', 'type' => 'template', 'required' => true, 'placeholder' => 'https://example.com/thanks'],
                ['name' => 'cancel_url', 'label' => 'If they go back, go to', 'type' => 'template', 'required' => false],
                [...$customer, 'required' => false, 'help' => 'One already in Stripe; or their email below.'],
                ['name' => 'email', 'label' => 'Their email', 'type' => 'template', 'required' => false],
                ['name' => 'reference', 'label' => 'Your reference', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.chat.id }}', 'help' => 'Comes back as trigger.reference when it is paid.'],
                $metadata,
            ]),
            $kind('stripe.checkout', 'Stripe: read a checkout', 'file-text', 'Reads a checkout page: status, paid, amount, who paid and their email, the payment.', [['name' => 'session', 'label' => 'Checkout', 'type' => 'template', 'required' => true, 'placeholder' => 'cs_…']]),
            $kind('stripe.payment', 'Stripe: read a payment', 'file-text', 'Reads a payment: status, paid, amount, received, customer, metadata.', [['name' => 'payment', 'label' => 'Payment', 'type' => 'template', 'required' => true, 'placeholder' => 'pi_…']]),
            $kind('stripe.payments', 'Stripe: list payments', 'list', 'Lists payments, the newest first. Gives out payments and count.', [[...$customer, 'required' => false], ['name' => 'since', 'label' => 'Since', 'type' => 'template', 'required' => false, 'placeholder' => '7 days ago'], $count]),
            $kind('stripe.refund_create', 'Stripe: refund a payment', 'undo-2', 'Gives money back: all of a payment, or the amount said. Gives out the refund\'s id, status and amount.'.$once, [
                ['name' => 'payment', 'label' => 'Payment', 'type' => 'template', 'required' => true, 'placeholder' => 'pi_… or ch_…'],
                [...$amount, 'required' => false, 'help' => 'Empty, all of it.'],
                ['name' => 'reason', 'label' => 'Why', 'type' => 'choice', 'required' => true, 'default' => 'requested_by_customer', 'options' => ['requested_by_customer' => 'They asked', 'duplicate' => 'Paid twice', 'fraudulent' => 'Fraud', 'none' => 'Not said']],
                $metadata,
            ]),

            // Customers
            $kind('stripe.customer_create', 'Stripe: add a customer', 'user-plus', 'Adds a customer. Gives out its id, to bill or check out.'.$once, $person),
            $kind('stripe.customer_find', 'Stripe: find a customer', 'user-search', 'Finds customers by email. Gives out found, customer (the first) and customers.', [[...$person[0], 'required' => true], [...$count, 'default' => 10]]),
            $kind('stripe.customer', 'Stripe: read a customer', 'user', 'Reads a customer: email, name, phone, metadata.', [$customer]),
            $kind('stripe.customer_update', 'Stripe: change a customer', 'pencil', 'Changes a customer: only what is given changes.', [$customer, ...$person]),

            // Invoices
            $kind('stripe.invoice_create', 'Stripe: send an invoice', 'receipt', 'Makes an invoice for a customer, a line for each thing and its amount, due in the days said -- emailed by Stripe at once, or kept a draft. Gives out its number, status, amount and url, its page to pay on.'.$once, [
                $customer,
                ['name' => 'items', 'label' => 'Lines', 'type' => 'fields', 'required' => true, 'default' => [], 'labels' => true, 'help' => 'Each named for what it is, its value the amount: Design work 4500.'],
                $currency,
                ['name' => 'days', 'label' => 'Due in, days', 'type' => 'number', 'required' => false, 'default' => 30],
                ['name' => 'memo', 'label' => 'Note on it', 'type' => 'template', 'required' => false],
                ['name' => 'send', 'label' => 'Email it now', 'type' => 'choice', 'required' => true, 'default' => 'yes', 'options' => ['yes' => 'Yes', 'no' => 'No, keep it a draft']],
                $metadata,
            ]),
            $kind('stripe.invoices', 'Stripe: list invoices', 'list', 'Lists invoices, the newest first: each with its number, status, amount and url.', [
                [...$customer, 'required' => false],
                ['name' => 'status', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'Any', 'open' => 'Not paid yet', 'paid' => 'Paid', 'draft' => 'Drafts', 'void' => 'Voided', 'uncollectible' => 'Given up on']],
                $count,
            ]),

            // Products and subscriptions
            $kind('stripe.product_create', 'Stripe: add a product', 'package', 'Adds a product with its price: once, or every day, week, month or year. Gives out the product\'s id and its price\'s.'.$once, [
                [...$name, 'label' => 'Name'],
                ['name' => 'description', 'label' => 'Description', 'type' => 'template', 'required' => false],
                $amount,
                $currency,
                ['name' => 'every', 'label' => 'Paid', 'type' => 'choice', 'required' => true, 'default' => 'once', 'options' => ['once' => 'Once', 'day' => 'Every day', 'week' => 'Every week', 'month' => 'Every month', 'year' => 'Every year']],
                $metadata,
            ]),
            $kind('stripe.prices', 'Stripe: list prices', 'tag', 'Lists the prices on sale: each with its id, product, name, amount, and how often it recurs.', [['name' => 'product', 'label' => 'Of the product', 'type' => 'template', 'required' => false, 'placeholder' => 'prod_…'], $count]),
            $kind('stripe.subscriptions', 'Stripe: list subscriptions', 'repeat', 'Lists subscriptions: each with its status, customer, price and when its period ends.', [
                [...$customer, 'required' => false],
                ['name' => 'status', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'active', 'options' => ['active' => 'Active', 'trialing' => 'On a trial', 'past_due' => 'Behind on paying', 'unpaid' => 'Unpaid', 'canceled' => 'Ended', 'all' => 'All']],
                $count,
            ]),
            $kind('stripe.subscription_cancel', 'Stripe: end a subscription', 'circle-x', 'Ends a subscription: at the end of what is paid for, or now.', [
                ['name' => 'subscription', 'label' => 'Subscription', 'type' => 'template', 'required' => true, 'placeholder' => 'sub_…'],
                ['name' => 'when', 'label' => 'When', 'type' => 'choice', 'required' => true, 'default' => 'period_end', 'options' => ['period_end' => 'When what is paid for ends', 'now' => 'Now']],
            ]),

            // The account
            $kind('stripe.balance', 'Stripe: the balance', 'gauge', 'What the account holds: available, and pending, by currency; live, false for a test key.', []),
            $kind('stripe.request', 'Stripe: any call', 'globe', 'Any call of Stripe\'s API, as docs.stripe.com writes it, with the connection\'s key. Gives out answer: what Stripe answered. What it makes is made once.', [
                ['name' => 'method', 'label' => 'Method', 'type' => 'choice', 'required' => true, 'default' => 'GET', 'options' => ['GET' => 'GET', 'POST' => 'POST', 'DELETE' => 'DELETE']],
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => '/coupons'],
                ['name' => 'params', 'label' => 'Parameters', 'type' => 'fields', 'required' => false, 'default' => [], 'labels' => true, 'help' => 'Named as the docs name them; brackets for what is inside: metadata[order] 1234.'],
            ]),
        ];
    }
}
