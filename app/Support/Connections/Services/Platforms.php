<?php

namespace App\Support\Connections\Services;

use App\Support\Connections\InstagramSignIn;
use App\Support\Connections\Services;

/**
 * Where chats and posts are: Telegram, LINE, LinkedIn, Facebook,
 * Instagram, Threads, WhatsApp, and a custom channel of any other.
 *
 * @phpstan-import-type Service from Services
 */
final class Platforms
{
    /**
     * @return array<string, Service>
     */
    public static function all(): array
    {
        $services = [];

        $services[Services::TELEGRAM] = [
            'label' => 'Telegram',
            'group' => Services::MESSAGING,
            'hint' => 'A Telegram bot. Make one with @BotFather and paste the token it gives you.',
            'testable' => true,
            'settings' => [
                [
                    'name' => 'receive',
                    'label' => 'Receive messages by',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'poll',
                    'options' => [
                        'poll' => 'Asking Telegram for them (works without a public address)',
                        'webhook' => 'Telegram sending them here (needs a public HTTPS address)',
                    ],
                ],
            ],
            'secrets' => [
                ['name' => 'bot_token', 'label' => 'Bot token', 'type' => 'secret', 'required' => true, 'placeholder' => '123456789:AA…'],
            ],
        ];

        $services[Services::LINE] = [
            'label' => 'LINE',
            'group' => Services::MESSAGING,
            'hint' => 'A LINE Messaging API channel. Both values are on the channel\'s page in the LINE Developers console.',
            'testable' => true,
            'settings' => [],
            'secrets' => [
                ['name' => 'channel_access_token', 'label' => 'Channel access token', 'type' => 'secret', 'required' => true],
                ['name' => 'channel_secret', 'label' => 'Channel secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::LINKEDIN] = [
            'label' => 'LinkedIn',
            'group' => Services::SOCIAL,
            'hint' => 'A LinkedIn member, for workflows to post as. Both values are on the Auth page of an app made at linkedin.com/developers, with the products "Share on LinkedIn" and "Sign In with LinkedIn using OpenID Connect" added. Save it, then sign in with LinkedIn.',
            'testable' => true,
            'settings' => [
                ['name' => 'client_id', 'label' => 'Client ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'Client secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['member', 'member_name', 'expires_at'], 'secrets' => ['access_token']],
            'signs_in' => 'Add it to the LinkedIn app\'s Auth page, under "Authorized redirect URLs", then sign in.',
        ];

        $services[Services::FACEBOOK] = [
            'label' => 'Facebook',
            'group' => Services::SOCIAL,
            'hint' => 'A Facebook Page, for workflows to post as: Facebook lets an app post as a Page, never as a person. Both values are under App settings → Basic of an app made at developers.facebook.com, with Facebook Login added. Save it, then sign in as someone who looks after the Page.',
            'testable' => true,
            'settings' => [
                ['name' => 'client_id', 'label' => 'App ID', 'type' => 'text', 'required' => true],
                ['name' => 'page', 'label' => 'Page', 'type' => 'text', 'required' => false, 'placeholder' => 'Its name: only when you look after several'],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'App secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['page_id', 'page_name', 'signer'], 'secrets' => ['page_token']],
            'signs_in' => 'Add it in the Meta app under Facebook Login → Settings → "Valid OAuth Redirect URIs", then sign in.',
        ];

        $services[Services::INSTAGRAM] = [
            'label' => 'Instagram',
            'group' => Services::SOCIAL,
            'hint' => 'An Instagram professional account (not a personal one), for workflows to post as. With Instagram, the ID and secret are the Instagram app\'s own, under Instagram → API setup with Instagram login. With Facebook, they are the Meta app\'s, under App settings → Basic, and the account has to be linked to a Facebook Page. Save it, then sign in.',
            'testable' => true,
            'settings' => [
                [
                    'name' => 'by',
                    'label' => 'Sign in with',
                    'type' => 'choice',
                    'required' => true,
                    'default' => 'instagram',
                    'options' => [
                        'instagram' => 'Instagram',
                        'facebook' => 'Facebook, as someone who looks after its Page (can delete posts)',
                    ],
                ],
                ['name' => 'client_id', 'label' => 'App ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'App secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['member', 'member_name', 'expires_at', 'via', 'scoped_id', 'signer'], 'secrets' => ['access_token']],
            'signs_in' => 'Add it in the Meta app under Instagram → API setup with Instagram login → Business login settings → "OAuth redirect URIs", then sign in.',
            // Set to sign in another way ("by"), it is told of somewhere else
            'signs_in_by' => [
                'facebook' => 'Add it in the Meta app under Facebook Login for Business → Settings → "Valid OAuth Redirect URIs", then sign in. The app needs these permissions: '.str_replace(',', ', ', InstagramSignIn::FACEBOOK_SCOPES).'.',
            ],
        ];

        $services[Services::THREADS] = [
            'label' => 'Threads',
            'group' => Services::SOCIAL,
            'hint' => 'A Threads profile, for workflows to post as. Both values are in a Meta app with the Threads use case, under Use cases → Access the Threads API → Settings: the Threads app\'s own ID and secret. Save it, then sign in with Threads.',
            'testable' => true,
            'settings' => [
                ['name' => 'client_id', 'label' => 'Threads app ID', 'type' => 'text', 'required' => true],
            ],
            'secrets' => [
                ['name' => 'client_secret', 'label' => 'Threads app secret', 'type' => 'secret', 'required' => true],
            ],
            'granted' => ['settings' => ['member', 'member_name', 'expires_at'], 'secrets' => ['access_token']],
            'signs_in' => 'Add it in the Meta app under the Threads use case → Settings → "Redirect Callback URLs", then sign in.',
        ];

        $services[Services::WHATSAPP] = [
            'label' => 'WhatsApp',
            'group' => Services::MESSAGING,
            'hint' => 'A WhatsApp Business number, by Meta\'s Cloud API. The number\'s ID and a token are in a Meta app under WhatsApp → API Setup (that token lasts a day; a system user\'s lasts). The app secret, under App settings → Basic, tells Meta\'s messages from anyone else\'s.',
            'testable' => true,
            'settings' => [
                ['name' => 'phone_number_id', 'label' => 'Phone number ID', 'type' => 'text', 'required' => true, 'placeholder' => '106540352242922'],
            ],
            'secrets' => [
                ['name' => 'access_token', 'label' => 'Access token', 'type' => 'secret', 'required' => true],
                ['name' => 'app_secret', 'label' => 'App secret', 'type' => 'secret', 'required' => true],
            ],
        ];

        $services[Services::CHANNEL] = [
            'label' => 'Custom channel',
            'group' => Services::MESSAGING,
            'hint' => 'Any messaging platform with an API of its own -- a shop\'s chat, a website\'s chat box, a service of your own. It sends each message to the hook address shown once this is saved; answers are posted to "Send to". Both ways are signed with the shared secret: an HMAC-SHA256 of the body, in hex, in the X-Zyrenn-Signature header as sha256=… -- give the same secret to the other side.',
            'testable' => false,
            'settings' => [
                ['name' => 'platform', 'label' => 'Platform', 'type' => 'text', 'required' => true, 'placeholder' => 'Shop chat', 'help' => 'What its chats are called: "Ada on Shop chat".'],
                ['name' => 'send_url', 'label' => 'Send to', 'type' => 'url', 'required' => false, 'placeholder' => 'https://api.example.com/zyrenn/messages', 'help' => 'Where answers are posted, as JSON: chat, text, file and place.'],
            ],
            'secrets' => [
                ['name' => 'secret', 'label' => 'Shared secret', 'type' => 'secret', 'required' => true, 'help' => 'Any long, random string, given to the other side too.'],
            ],
        ];

        return $services;
    }
}
