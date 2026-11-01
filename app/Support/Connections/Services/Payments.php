<?php

namespace App\Support\Connections\Services;

use App\Support\Connections\Services;

/**
 * Banks and payment services: slip checks, Thai banks' own APIs and the
 * Bank of Thailand's, and payment gateways.
 *
 * @phpstan-import-type Service from Services
 */
final class Payments
{
    /**
     * @return array<string, Service>
     */
    public static function all(): array
    {
        $services = [];

        // --- Thai payments (zyrenn-7d): slip checks, KBank, Krungsri ---
        $env = ['name' => 'env', 'label' => 'Where', 'type' => 'choice', 'required' => true, 'default' => 'sandbox', 'options' => ['sandbox' => 'The bank\'s sandbox, to try it', 'production' => 'For real']];

        $services[Services::EASYSLIP] = [
            'label' => 'EasySlip',
            'group' => Services::PAYMENTS,
            'hint' => 'Checks Thai bank and TrueMoney transfer slips, from any bank, by the QR code on them or their picture -- no bank account or agreement needed. The token is on the EasySlip Developer Portal (developer.easyslip.com). Each check counts against the plan\'s month.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::SLIPOK] = [
            'label' => 'SlipOK',
            'group' => Services::PAYMENTS,
            'hint' => 'Checks Thai bank transfer slips by the QR code on them, and can check they were paid to your own account. The branch ID and API key are in SlipOK\'s dashboard (slipok.com). Each check counts against the plan.',
            'testable' => false,
            'settings' => [
                ['name' => 'branch_id', 'label' => 'Branch ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::RDCW] = [
            'label' => 'RDCW Slip Verify',
            'group' => Services::PAYMENTS,
            'hint' => 'Checks Thai bank transfer slips by the QR code on them. The client ID and secret are in RDCW\'s dashboard (slip.rdcw.co.th).',
            'testable' => false,
            'settings' => [
                ['name' => 'client_id', 'label' => 'Client ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'Client secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::THUNDER] = [
            'label' => 'Thunder',
            'group' => Services::PAYMENTS,
            'hint' => 'Checks Thai bank transfer slips by the QR code on them. The API key is in Thunder\'s dashboard (thunder.in.th).',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::TRUEMONEY] = [
            'label' => 'TrueMoney',
            'group' => Services::PAYMENTS,
            'hint' => 'Looks up a TrueMoney Wallet transfer by the QR code on its slip, with an access token from TrueMoney\'s business services (truemoneyservices.com).',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::KBANK] = [
            'label' => 'KBank (K API)',
            'group' => Services::PAYMENTS,
            'hint' => 'Kasikornbank\'s K API, for a shop with a KBank account: checking transfer slips, and Thai QR payments made and followed. Make an app on apiportal.kasikornbank.com with the APIs it needs; its consumer ID and secret are there. QR payments also need the merchant and partner IDs KBank gives. Going live, KBank asks for its client certificate too.',
            'testable' => false,
            'settings' => [
                $env,
                ['name' => 'merchant_id', 'label' => 'Merchant ID', 'type' => 'text', 'required' => false, 'help' => 'For QR payments.'],
                ['name' => 'partner_id', 'label' => 'Partner ID', 'type' => 'text', 'required' => false, 'help' => 'For QR payments.'],
                ['name' => 'terminal_id', 'label' => 'Terminal ID', 'type' => 'text', 'required' => false],
            ],
            'secrets' => [
                ['name' => 'consumer_id', 'label' => 'Consumer ID', 'type' => 'secret', 'required' => true],
                ['name' => 'consumer_secret', 'label' => 'Consumer secret', 'type' => 'secret', 'required' => true],
                ['name' => 'partner_secret', 'label' => 'Partner secret', 'type' => 'secret', 'required' => false, 'help' => 'For QR payments.'],
                ['name' => 'certificate', 'label' => 'Client certificate (PEM)', 'type' => 'secret', 'required' => false, 'help' => 'For production: the certificate KBank signed for the app, as PEM text.'],
                ['name' => 'certificate_key', 'label' => 'Its private key (PEM)', 'type' => 'secret', 'required' => false],
            ],
        ];

        $services[Services::KRUNGSRI] = [
            'label' => 'Krungsri',
            'group' => Services::PAYMENTS,
            'hint' => 'Bank of Ayudhya\'s APIs (developers.krungsri.com), for a business with a Krungsri agreement: account details and transfers to any Thai bank or PromptPay. Krungsri gives the API\'s address and keys with the app it approves; give them as it names them.',
            'testable' => false,
            'settings' => [
                ['name' => 'base_url', 'label' => 'API address', 'type' => 'url', 'required' => true, 'placeholder' => 'https://…krungsri.com', 'help' => 'Its sandbox\'s, to try it, or its own, for real: as Krungsri gives it.'],
                ['name' => 'account', 'label' => 'Account number', 'type' => 'text', 'required' => false, 'help' => 'The account transfers are made from, when a step names none.'],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true, 'help' => 'Sent as the x-api-key header.'],
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => false, 'help' => 'Sent as a bearer token, when Krungsri gives one.'],
            ],
        ];

        $services[Services::BOT] = [
            'label' => 'Bank of Thailand',
            'group' => Services::PAYMENTS,
            'hint' => 'The Bank of Thailand\'s public APIs: the baht\'s daily exchange rates, and the days banks are shut. Free: sign up on the BoT\'s API portal (portal.api.bot.or.th), subscribe to each API, and give each one\'s token here.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'rates_token', 'label' => 'Exchange rates token', 'type' => 'secret', 'required' => false, 'help' => 'Of "Daily Average Exchange Rate".'],
                ['name' => 'holidays_token', 'label' => 'Holidays token', 'type' => 'secret', 'required' => false, 'help' => 'Of "Financial Institutions\' Holidays".'],
            ],
        ];

        // --- SCB and Bangkok Bank: zyrenn-62's, here ---
        $services[Services::SCB] = [
            'label' => 'SCB',
            'group' => Services::PAYMENTS,
            'hint' => 'Siam Commercial Bank\'s partner API (developer.scb), for a shop with an SCB account: transfer slips checked, Thai QR codes made and the payments to them found, and payment links that open SCB EASY. Make an app on developer.scb; its API key and secret, biller ID and reference 3 prefix are on it. For a workflow to start on a payment, set the app\'s Payment Confirmation Endpoint to the address shown once this is saved.',
            'testable' => true,
            'settings' => [
                $env,
                ['name' => 'biller_id', 'label' => 'Biller ID', 'type' => 'text', 'required' => false, 'placeholder' => '15 digits', 'help' => 'On the app\'s merchant profile. QRs and payment links pay into it.'],
                ['name' => 'ref3_prefix', 'label' => 'Reference 3 prefix', 'type' => 'text', 'required' => false, 'help' => 'On the app\'s merchant profile: put before every third reference, so SCB knows where to send the confirmation.'],
                ['name' => 'merchant_id', 'label' => 'Merchant ID', 'type' => 'text', 'required' => false, 'help' => 'For card QRs (QR CS).'],
                ['name' => 'terminal_id', 'label' => 'Terminal ID', 'type' => 'text', 'required' => false, 'help' => 'For card QRs (QR CS).'],
            ],
            'secrets' => [
                ['name' => 'api_key', 'label' => 'API key', 'type' => 'secret', 'required' => true],
                ['name' => 'api_secret', 'label' => 'API secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::BBL] = [
            'label' => 'Bangkok Bank',
            'group' => Services::PAYMENTS,
            'hint' => 'Bangkok Bank\'s QR Payment API (apiportal.bangkokbank.com), for a company with a Bangkok Bank agreement: Thai QR codes made and whether they were paid, and slips checked. The consumer key and secret come with the app on the portal. Every request is signed: make a key pair, give the bank its public key, and paste the private key here. For a workflow to start on a payment, give the bank the address shown once this is saved, with the username and password set here.',
            'testable' => true,
            'settings' => [
                $env,
                ['name' => 'biller_id', 'label' => 'Biller ID', 'type' => 'text', 'required' => false, 'placeholder' => '15 digits', 'help' => 'The tax ID and its suffix the bank registered.'],
                ['name' => 'merchant_name', 'label' => 'Shop name', 'type' => 'text', 'required' => false, 'placeholder' => 'ABC SHOP', 'help' => 'In English, as QRs show it.'],
            ],
            'secrets' => [
                ['name' => 'consumer_key', 'label' => 'Consumer key', 'type' => 'secret', 'required' => true],
                ['name' => 'consumer_secret', 'label' => 'Consumer secret', 'type' => 'secret', 'required' => true],
                ['name' => 'private_key', 'label' => 'Private key (PEM)', 'type' => 'secret', 'required' => true, 'help' => 'The private half of the key pair whose public key the bank has, from -----BEGIN PRIVATE KEY----- to its END line.'],
                ['name' => 'notify_username', 'label' => 'Notification username', 'type' => 'secret', 'required' => false, 'help' => 'Any name, given to the bank too: it signs in with it to say a QR was paid.'],
                ['name' => 'notify_password', 'label' => 'Notification password', 'type' => 'secret', 'required' => false, 'help' => 'Any long, random string, given to the bank with the username.'],
            ],
        ];

        // --- Payment gateways: zyrenn-62's ---
        $tryOut = ['name' => 'env', 'label' => 'Where', 'type' => 'choice', 'required' => true, 'default' => 'sandbox', 'options' => ['sandbox' => 'Test: nothing is really paid', 'production' => 'Live: payments are real']];

        $services[Services::OPN] = [
            'label' => 'Opn Payments',
            'group' => Services::PAYMENTS,
            'hint' => 'Opn Payments (formerly Omise), for a shop to take PromptPay, cards, TrueMoney, Rabbit LINE Pay, ShopeePay and bank apps, and to charge saved cards on a schedule. Sign up at dashboard.omise.co: a test secret key (skey_test_…) comes at once, and nothing paid with it is real -- every step says "test" while it is one. For a workflow to start on a payment, add the address shown once this is saved under Webhooks in the dashboard, and give its webhook secret here.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'secret_key', 'label' => 'Secret key', 'type' => 'secret', 'required' => true, 'placeholder' => 'skey_test_…', 'help' => 'A test key (skey_test_…) to try it out; a live one (skey_…) once the account is approved.'],
                ['name' => 'webhook_secret', 'label' => 'Webhook secret', 'type' => 'secret', 'required' => false, 'help' => 'From the dashboard\'s Webhooks page. Without it, each event is fetched back from Opn before a workflow starts on it.'],
            ],
        ];

        $services[Services::TWOC2P] = [
            'label' => '2C2P',
            'group' => Services::PAYMENTS,
            'hint' => '2C2P\'s payment gateway, for a shop to take cards, PromptPay, TrueMoney, Rabbit LINE Pay, ShopeePay and bank apps, on a 2C2P page or straight away, and to charge cards on a schedule. The merchant ID and secret key are in 2C2P\'s merchant portal; its sandbox has its own. Refunds and stopping a schedule also need a key pair: upload the public key in the portal (Options → Merchant Public Keys), paste the private key here, with 2C2P\'s public key from the same page. For a workflow to start on a payment, nothing more is needed: each payment tells the address shown once this is saved.',
            'testable' => true,
            'settings' => [
                $tryOut,
                ['name' => 'merchant_id', 'label' => 'Merchant ID', 'type' => 'text', 'required' => true],
                ['name' => 'version', 'label' => 'API version', 'type' => 'text', 'required' => false, 'placeholder' => '4.3', 'help' => 'Empty, 4.3.'],
            ],
            'secrets' => [
                ['name' => 'secret_key', 'label' => 'Secret key', 'type' => 'secret', 'required' => true, 'help' => 'The SHA key, from the merchant portal.'],
                ['name' => 'private_key', 'label' => 'Merchant private key (PEM)', 'type' => 'secret', 'required' => false, 'help' => 'For refunds and stopping a schedule.'],
                ['name' => 'their_certificate', 'label' => '2C2P public key (PEM)', 'type' => 'secret', 'required' => false, 'help' => 'For refunds and stopping a schedule: 2C2P\'s certificate, from -----BEGIN CERTIFICATE-----.'],
            ],
        ];

        $services[Services::GBPRIMEPAY] = [
            'label' => 'GB Prime Pay',
            'group' => Services::PAYMENTS,
            'hint' => 'GB Prime Pay, for a shop to take PromptPay, Rabbit LINE Pay and ShopeePay, and to charge saved cards every month. Test keys come with an account on globalprimepay.com, live ones on gbprimepay.com: Profile → Show key. For a workflow to start on a payment, nothing more is needed: each payment tells the address shown once this is saved.',
            'testable' => true,
            'settings' => [
                [...$tryOut, 'options' => ['sandbox' => 'Test (globalprimepay.com): nothing is really paid', 'production' => 'Live (gbprimepay.com): payments are real']],
            ],
            'secrets' => [
                ['name' => 'public_key', 'label' => 'Public key', 'type' => 'secret', 'required' => true],
                ['name' => 'secret_key', 'label' => 'Secret key', 'type' => 'secret', 'required' => true],
                ['name' => 'token', 'label' => 'Token', 'type' => 'secret', 'required' => false, 'help' => 'The customer key, for PromptPay QRs: Profile → Generate token.'],
            ],
        ];

        return $services;
    }
}
