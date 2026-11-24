<?php

namespace App\Support\Workflow\Inbound\Envelope;

/**
 * Envelope: what a Telegram update says -- a message, a button pressed,
 * someone joining or leaving, a reaction, a poll answered, a payment about
 * to be made -- in the common shape.
 */
trait ReadsTelegram
{
    /**
     * A Telegram update, or null for a kind no trigger takes.
     *
     * Beside the common shape: button { id, data } for a press; location
     * { lat, lng, title, address }; contact { name, phone }; sticker
     * { id, emoji, animated, picture }; member { id, name, bot } for who joined or left;
     * reaction { message, emoji }; poll { id, chosen }; inline { id };
     * checkout { id, currency, amount, payload } before a payment and
     * payment { currency, amount, payload, charge } after; topic, in a group
     * that has them.
     *
     * @param  array<string, mixed>  $update
     * @return array<string, mixed>|null
     */
    public static function telegram(array $update): ?array
    {
        $button = $update['callback_query'] ?? null;
        $message = $update['message'] ?? $update['edited_message'] ?? $update['channel_post'] ?? ($button['message'] ?? null);

        if (! is_array($message)) {
            return self::telegramOther($update);
        }

        $from = $button['from'] ?? $message['from'] ?? [];
        $chat = $message['chat'] ?? [];
        // A photo comes in several sizes, the largest last; an animation as a document too
        $files = array_values(array_unique(array_filter([
            ...array_map(fn (array $size) => $size['file_id'] ?? null, array_slice($message['photo'] ?? [], -1)),
            $message['document']['file_id'] ?? null,
            $message['voice']['file_id'] ?? null,
            $message['audio']['file_id'] ?? null,
            $message['video']['file_id'] ?? null,
            $message['video_note']['file_id'] ?? null,
        ])));
        $place = $message['venue']['location'] ?? $message['location'] ?? null;
        // Someone coming or going is told as a message with nothing said
        $came = $message['new_chat_members'][0] ?? null;
        $went = $message['left_chat_member'] ?? null;
        $paid = $message['successful_payment'] ?? null;

        return [
            'service' => 'telegram',
            'type' => match (true) {
                $button !== null => 'button',
                isset($update['edited_message']) => 'edited',
                isset($update['channel_post']) => 'channel_post',
                $came !== null => 'joined',
                $went !== null => 'left',
                $paid !== null => 'payment',
                default => 'message',
            },
            // What was sent, whatever the service calls it
            'kind' => match (true) {
                $button !== null => 'button',
                isset($message['photo']) => 'image',
                isset($message['video']) || isset($message['video_note']) => 'video',
                isset($message['voice']) || isset($message['audio']) => 'audio',
                isset($message['sticker']) => 'sticker',
                isset($message['document']) => 'file',
                is_array($place) => 'location',
                isset($message['contact']) => 'contact',
                isset($message['text']) => 'text',
                default => 'other',
            },
            'id' => (string) ($update['update_id'] ?? ''),
            'chat' => self::telegramChat($chat),
            'sender' => self::telegramPerson($from),
            'text' => (string) ($button['data'] ?? $message['text'] ?? $message['caption'] ?? ''),
            // As LINE's envelope has it, so a bridge is written the same for both
            'display' => (string) ($button['data'] ?? $message['text'] ?? $message['caption'] ?? ''),
            'files' => $button !== null ? [] : $files,
            'reply' => ['token' => null, 'to' => $message['message_id'] ?? null],
            ...array_filter([
                'topic' => $message['message_thread_id'] ?? null,
                'button' => $button === null ? null : ['id' => (string) ($button['id'] ?? ''), 'data' => (string) ($button['data'] ?? '')],
                'location' => ! is_array($place) ? null : [
                    'lat' => $place['latitude'] ?? null,
                    'lng' => $place['longitude'] ?? null,
                    'title' => $message['venue']['title'] ?? null,
                    'address' => $message['venue']['address'] ?? null,
                ],
                'contact' => ! isset($message['contact']) ? null : [
                    'name' => trim(($message['contact']['first_name'] ?? '').' '.($message['contact']['last_name'] ?? '')),
                    'phone' => $message['contact']['phone_number'] ?? null,
                ],
                'sticker' => ! isset($message['sticker']) ? null : [
                    'id' => $message['sticker']['file_id'] ?? null,
                    'emoji' => $message['sticker']['emoji'] ?? null,
                    'animated' => (bool) (($message['sticker']['is_animated'] ?? false) || ($message['sticker']['is_video'] ?? false)),
                    // The file to show it by: a moving one that is a video plays as it is; one drawn
                    // from instructions (.tgs) nothing here can play, so its still picture stands for it
                    'picture' => ($message['sticker']['is_animated'] ?? false)
                        ? ($message['sticker']['thumbnail']['file_id'] ?? $message['sticker']['file_id'] ?? null)
                        : ($message['sticker']['file_id'] ?? null),
                ],
                'member' => ($who = $came ?? $went) === null ? null : [...self::telegramPerson($who), 'bot' => (bool) ($who['is_bot'] ?? false)],
                'payment' => $paid === null ? null : [
                    'currency' => $paid['currency'] ?? null,
                    'amount' => $paid['total_amount'] ?? null,
                    'payload' => $paid['invoice_payload'] ?? null,
                    'charge' => $paid['telegram_payment_charge_id'] ?? null,
                ],
            ], fn ($part) => $part !== null),
            'raw' => $update,
        ];
    }

    /**
     * An update that is not a message: the bot added to or put out of a
     * chat, a reaction, a poll's answer, an inline question, a checkout.
     *
     * @param  array<string, mixed>  $update
     * @return array<string, mixed>|null
     */
    private static function telegramOther(array $update): ?array
    {
        [$type, $from, $chat, $text, $more] = match (true) {
            isset($update['my_chat_member']) => [
                in_array($update['my_chat_member']['new_chat_member']['status'] ?? '', ['left', 'kicked'], true) ? 'left' : 'joined',
                $update['my_chat_member']['from'] ?? [],
                $update['my_chat_member']['chat'] ?? [],
                '',
                ['member' => [...self::telegramPerson($update['my_chat_member']['new_chat_member']['user'] ?? []), 'bot' => true, 'self' => true]],
            ],
            isset($update['message_reaction']) => [
                'reaction',
                $update['message_reaction']['user'] ?? [],
                $update['message_reaction']['chat'] ?? [],
                implode('', array_column($update['message_reaction']['new_reaction'] ?? [], 'emoji')),
                ['reaction' => [
                    'message' => $update['message_reaction']['message_id'] ?? null,
                    'emoji' => array_column($update['message_reaction']['new_reaction'] ?? [], 'emoji'),
                ]],
            ],
            isset($update['poll_answer']) => [
                'poll_answer',
                $update['poll_answer']['user'] ?? [],
                [],
                '',
                ['poll' => ['id' => (string) ($update['poll_answer']['poll_id'] ?? ''), 'chosen' => array_values($update['poll_answer']['option_ids'] ?? [])]],
            ],
            isset($update['inline_query']) => [
                'inline_query',
                $update['inline_query']['from'] ?? [],
                [],
                (string) ($update['inline_query']['query'] ?? ''),
                ['inline' => ['id' => (string) ($update['inline_query']['id'] ?? '')]],
            ],
            isset($update['pre_checkout_query']) => [
                'checkout',
                $update['pre_checkout_query']['from'] ?? [],
                [],
                (string) ($update['pre_checkout_query']['invoice_payload'] ?? ''),
                ['checkout' => [
                    'id' => (string) ($update['pre_checkout_query']['id'] ?? ''),
                    'currency' => $update['pre_checkout_query']['currency'] ?? null,
                    'amount' => $update['pre_checkout_query']['total_amount'] ?? null,
                    'payload' => $update['pre_checkout_query']['invoice_payload'] ?? null,
                ]],
            ],
            default => [null, [], [], '', []],
        };

        if ($type === null) {
            return null;
        }

        $sender = self::telegramPerson($from);

        return [
            'service' => 'telegram',
            'type' => $type,
            'kind' => 'other',
            'id' => (string) ($update['update_id'] ?? ''),
            // Outside any chat, it is between the bot and whoever did it
            'chat' => $chat !== [] ? self::telegramChat($chat) : ['id' => $sender['id'], 'kind' => 'private', 'title' => null],
            'sender' => $sender,
            'text' => $text,
            'display' => $text,
            'files' => [],
            'reply' => ['token' => null, 'to' => null],
            ...$more,
            'raw' => $update,
        ];
    }

    /**
     * @param  array<string, mixed>  $chat
     * @return array{id: string, kind: string, title: string|null}
     */
    private static function telegramChat(array $chat): array
    {
        return [
            'id' => (string) ($chat['id'] ?? ''),
            'kind' => ($chat['type'] ?? 'private') === 'private' ? 'private' : 'group',
            'title' => $chat['title'] ?? null,
        ];
    }

    /**
     * @param  array<string, mixed>  $from
     * @return array{id: string, name: string|null, username: string|null}
     */
    private static function telegramPerson(array $from): array
    {
        return [
            'id' => (string) ($from['id'] ?? ''),
            'name' => trim(($from['first_name'] ?? '').' '.($from['last_name'] ?? '')) ?: ($from['username'] ?? null),
            'username' => $from['username'] ?? null,
        ];
    }
}
