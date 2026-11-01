<?php

namespace App\Support\Connections\Services;

use App\Support\Connections\Services;

/**
 * Where a step's message goes: a Slack or Discord channel's webhook, a
 * Discord bot, a mail server; and a mailbox an email is read from.
 *
 * @phpstan-import-type Service from Services
 */
final class Messages
{
    /**
     * @return array<string, Service>
     */
    public static function all(): array
    {
        $services = [];

        $services[Services::SLACK] = [
            'label' => 'Slack',
            'group' => Services::MESSAGING,
            'hint' => 'Posts to one Slack channel, by an incoming webhook: in Slack, make an app, turn on Incoming Webhooks, add one to the channel and copy its address. Anyone with the address can post there, so it is kept secret.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'url', 'label' => 'Webhook address', 'type' => 'secret', 'required' => true, 'placeholder' => 'https://hooks.slack.com/services/…'],
            ],
        ];

        $services[Services::DISCORD] = [
            'label' => 'Discord',
            'group' => Services::MESSAGING,
            'hint' => 'Posts to one Discord channel, by its webhook: in the channel\'s settings, Integrations, Webhooks, New Webhook, Copy Webhook URL. Anyone with the address can post there, so it is kept secret.',
            'testable' => false,
            'settings' => [],
            'secrets' => [
                ['name' => 'url', 'label' => 'Webhook address', 'type' => 'secret', 'required' => true, 'placeholder' => 'https://discord.com/api/webhooks/…'],
            ],
        ];

        $services[Services::DISCORD_BOT] = [
            'label' => 'Discord bot',
            'group' => Services::MESSAGING,
            'hint' => 'A bot of your own on Discord: it reads and sends messages, reacts, writes to people and gives roles, in the servers it is invited to. On the developer portal (discord.com/developers/applications) make an application, and on its Bot page reset and copy the token, and turn on Message Content Intent to read what people write. Invite it from OAuth2, URL Generator: scope bot, with the permissions it needs.',
            'testable' => true,
            'settings' => [
                ['name' => 'guild', 'label' => 'Usual server', 'type' => 'text', 'required' => false, 'placeholder' => '1234567890123456789', 'help' => 'Its id: with Developer Mode on, right-click the server, Copy Server ID.'],
                ['name' => 'channel', 'label' => 'Usual channel', 'type' => 'text', 'required' => false, 'placeholder' => '1234567890123456789', 'help' => 'Its id, for steps that name none.'],
            ],
            'secrets' => [
                ['name' => 'token', 'label' => 'Bot token', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::SMTP] = [
            'label' => 'Email (SMTP)',
            'group' => Services::MESSAGING,
            'hint' => 'Sends email through a mail server of your own: your provider\'s SMTP server, or a sending service\'s (Gmail: smtp.gmail.com with an app password; Mailgun, SendGrid, Amazon SES). It must be on the public internet.',
            'testable' => true,
            'settings' => [
                ['name' => 'host', 'label' => 'Server', 'type' => 'text', 'required' => true, 'placeholder' => 'smtp.gmail.com'],
                ['name' => 'port', 'label' => 'Port', 'type' => 'text', 'required' => false, 'default' => '587', 'placeholder' => '587', 'help' => '587, 465, 25 or 2525.'],
                ['name' => 'security', 'label' => 'Security', 'type' => 'choice', 'required' => true, 'default' => 'tls', 'options' => ['tls' => 'STARTTLS (port 587)', 'ssl' => 'TLS from the start (port 465)', 'none' => 'None']],
                ['name' => 'username', 'label' => 'User name', 'type' => 'text', 'required' => false, 'placeholder' => 'you@example.com'],
                ['name' => 'from', 'label' => 'Sent from', 'type' => 'text', 'required' => true, 'placeholder' => 'you@example.com'],
                ['name' => 'from_name', 'label' => 'Name it is sent as', 'type' => 'text', 'required' => false, 'placeholder' => 'Your shop'],
            ],
            'secrets' => [
                ['name' => 'password', 'label' => 'Password', 'type' => 'secret', 'required' => false, 'help' => 'For Gmail, an app password.'],
            ],
        ];

        $services[Services::IMAP] = [
            'label' => 'Email (IMAP)',
            'group' => Services::MESSAGING,
            'hint' => 'Reads a mailbox of your own, for workflows that start when an email comes in: Gmail (imap.gmail.com, with an app password), Outlook (outlook.office365.com), or your provider\'s IMAP server. It is looked at once a minute. It must be on the public internet.',
            'testable' => true,
            'settings' => [
                ['name' => 'host', 'label' => 'Server', 'type' => 'text', 'required' => true, 'placeholder' => 'imap.gmail.com'],
                ['name' => 'port', 'label' => 'Port', 'type' => 'text', 'required' => false, 'default' => '993', 'placeholder' => '993', 'help' => '993 (TLS from the start), or 143 (raised to TLS).'],
                ['name' => 'username', 'label' => 'User name', 'type' => 'text', 'required' => true, 'placeholder' => 'you@gmail.com', 'help' => 'Usually the whole address.'],
            ],
            'secrets' => [
                ['name' => 'password', 'label' => 'Password', 'type' => 'secret', 'required' => true, 'help' => 'For Gmail and Outlook, an app password, not the one you sign in with.'],
            ],
        ];

        return $services;
    }
}
