<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Connections\Meta;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\MetaApi;
use Illuminate\Http\Client\PendingRequest;

/**
 * WhatsApp's Cloud API, one call to a step, from the business number the
 * connection holds: {phone} is its phone number ID; a message carries
 * messaging_product itself.
 */
final class WhatsApp extends Plain
{
    private const DOCS = 'https://developers.facebook.com/docs/whatsapp/cloud-api/reference/';

    public function name(): string
    {
        return 'whatsapp';
    }

    public function label(): string
    {
        return 'WhatsApp';
    }

    public function base(Connection $connection): string
    {
        return Meta::FACEBOOK;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return MetaApi::as($connection->secret('access_token'), 30)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return [
            'path' => ['phone' => (string) $connection->setting('phone_number_id')],
            'body' => $endpoint['path'] === '/{phone}/messages' ? ['messaging_product' => 'whatsapp'] : [],
        ];
    }

    public function endpoints(): array
    {
        $media = self::field('media_id', 'Media', 'path', true);
        $c = fn (string $op, string $label, string $method, string $path, array $more = [], string $doc = 'messages') => self::call($op, "WhatsApp API: {$label}", $method, $path, $more, self::DOCS.$doc);

        return [
            $c('send', 'send a message', 'POST', '/{phone}/messages', [
                self::field('to', 'To', 'body', true, ['placeholder' => '66812345678']),
                self::field('type', 'Kind', 'body', true, ['options' => ['text' => 'Words', 'image' => 'A picture', 'document' => 'A file', 'video' => 'A video', 'audio' => 'A sound', 'location' => 'A place', 'template' => 'A template', 'interactive' => 'Buttons or a list', 'reaction' => 'A reaction', 'sticker' => 'A sticker'], 'default' => 'text']),
                self::field('text', 'Words', 'body', false, ['cast' => 'json', 'help' => '{"body": "Hello"}']),
                self::field('image', 'Picture', 'body', false, ['cast' => 'json', 'help' => '{"link": "https://…"} or {"id": "…"}']),
                self::field('document', 'File', 'body', false, ['cast' => 'json']),
                self::field('template', 'Template', 'body', false, ['cast' => 'json', 'help' => '{"name": "…", "language": {"code": "th"}}']),
                self::field('interactive', 'Buttons or a list', 'body', false, ['cast' => 'json']),
                self::field('context', 'In reply to', 'body', false, ['cast' => 'json', 'help' => '{"message_id": "wamid…"}']),
            ]),
            $c('read', 'mark a message read', 'POST', '/{phone}/messages', [self::field('status', 'Status', 'body', true, ['default' => 'read', 'options' => ['read' => 'Read']]), self::field('message_id', 'Message', 'body', true, ['placeholder' => '{{ trigger.message.id }}'])]),
            $c('number', 'the business number', 'GET', '/{phone}', [self::field('fields', 'Fields', 'query', false, ['placeholder' => 'display_phone_number,verified_name,quality_rating'])], 'phone-numbers'),
            $c('profile', 'the business profile', 'GET', '/{phone}/whatsapp_business_profile', [self::field('fields', 'Fields', 'query', false, ['placeholder' => 'about,address,description,email,websites'])], 'business-profiles'),
            $c('profile_update', 'change the business profile', 'POST', '/{phone}/whatsapp_business_profile', [self::field('messaging_product', 'Product', 'body', true, ['default' => 'whatsapp', 'options' => ['whatsapp' => 'WhatsApp']]), self::field('about', 'About'), self::field('description', 'Description'), self::field('email', 'Email'), self::field('websites', 'Websites', 'body', false, ['cast' => 'list'])], 'business-profiles'),
            $c('media', 'where a media file is', 'GET', '/{media_id}', [$media], 'media'),
            $c('media_delete', 'delete a media file', 'DELETE', '/{media_id}', [$media], 'media'),
            $c('templates', 'message templates', 'GET', '/{waba_id}/message_templates', [self::field('waba_id', 'Business account ID', 'path', true), self::field('fields', 'Fields', 'query', false, ['placeholder' => 'name,status,language,category'])], 'whatsapp-business-account'),
        ];
    }
}
