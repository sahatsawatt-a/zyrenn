<?php

namespace App\Support\Workflow\Inbound\Envelope;

use Illuminate\Support\Carbon;

/**
 * Envelope: what a LINE event says, in the common shape -- its stickers and
 * LINE emoji shown as the pictures they are.
 */
trait ReadsLine
{
    /**
     * One LINE webhook event.
     *
     * Beside the common shape: at, when LINE says it happened -- which is
     * not when it came, for what LINE sends again; reply.quote and
     * reply.read, the tokens to quote the message or mark it read by;
     * button { data } for a postback;
     * menu { alias, turned } for a rich menu turned to another -- of type
     * "menu", which a trigger set to messages does not take;
     * location { lat, lng, title, address }; sticker { id, package,
     * animated, url };
     * members, the ids of who joined or left a group; unsent, the id of a
     * message taken back.
     *
     * @param  array<string, mixed>  $event
     * @return array<string, mixed>
     */
    public static function line(array $event): array
    {
        $source = $event['source'] ?? [];
        $message = $event['message'] ?? [];
        $kind = $message['type'] ?? 'text';
        $members = $event['joined']['members'] ?? $event['left']['members'] ?? null;
        // A rich menu turned to another, as a tab does: LINE says how it went
        $turned = is_array($event['postback']['params'] ?? null) && isset($event['postback']['params']['status']) ? $event['postback']['params'] : null;

        return [
            'service' => 'line',
            'type' => $turned !== null ? 'menu' : (string) ($event['type'] ?? 'message'),
            // What was sent: text, image, video, audio, file, sticker or location; a tap is a button
            'kind' => match (true) {
                isset($event['postback']) => 'button',
                isset($event['message']) => (string) $kind,
                default => 'other',
            },
            'id' => (string) ($event['webhookEventId'] ?? ''),
            'at' => is_numeric($event['timestamp'] ?? null) ? Carbon::createFromTimestampMs($event['timestamp'])->format('Y-m-d\TH:i:s.vP') : null,
            'chat' => [
                'id' => (string) ($source['groupId'] ?? $source['roomId'] ?? $source['userId'] ?? ''),
                'kind' => ($source['type'] ?? 'user') === 'user' ? 'private' : 'group',
                'title' => null,
            ],
            'sender' => ['id' => (string) ($source['userId'] ?? ''), 'name' => null],
            'text' => (string) ($message['text'] ?? $event['postback']['data'] ?? ''),
            // The same words for showing: LINE's own emoji as their pictures, where text has only their names
            'display' => self::lineShown((string) ($message['text'] ?? $event['postback']['data'] ?? ''), (array) ($message['emojis'] ?? [])),
            // What LINE holds to be fetched: a picture, a video, a recording, a file
            'files' => in_array($kind, ['image', 'video', 'audio', 'file'], true) && isset($message['id']) ? [(string) $message['id']] : [],
            'reply' => [
                'token' => $event['replyToken'] ?? null,
                'to' => $message['id'] ?? null,
                'quote' => $message['quoteToken'] ?? null,
                'read' => $message['markAsReadToken'] ?? null,
            ],
            ...array_filter([
                'button' => ! isset($event['postback']) ? null : ['data' => (string) ($event['postback']['data'] ?? ''), 'params' => $event['postback']['params'] ?? null],
                'menu' => $turned === null ? null : ['alias' => $turned['newRichMenuAliasId'] ?? null, 'turned' => $turned['status'] === 'SUCCESS'],
                'location' => $kind !== 'location' ? null : [
                    'lat' => $message['latitude'] ?? null,
                    'lng' => $message['longitude'] ?? null,
                    'title' => $message['title'] ?? null,
                    'address' => $message['address'] ?? null,
                ],
                'sticker' => $kind !== 'sticker' ? null : self::lineSticker($message),
                'members' => ! is_array($members) ? null : array_values(array_filter(array_column($members, 'userId'))),
                'unsent' => $event['unsend']['messageId'] ?? null,
            ], fn ($part) => $part !== null),
            'raw' => $event,
        ];
    }

    /**
     * A LINE sticker: which it is, whether it moves, and the address of its
     * picture -- for one that moves, the moving picture (an animated PNG,
     * which a browser plays as it is).
     *
     * @param  array<string, mixed>  $message
     * @return array{id: string, package: string, animated: bool, url: string}
     */
    private static function lineSticker(array $message): array
    {
        $id = preg_replace('/\\D/', '', (string) ($message['stickerId'] ?? '')) ?? '';
        $animated = in_array($message['stickerResourceType'] ?? 'STATIC', ['ANIMATION', 'ANIMATION_SOUND'], true);

        return [
            'id' => $id,
            'package' => (string) ($message['packageId'] ?? ''),
            'animated' => $animated,
            'url' => self::LINE_STICKER."{$id}/android/".($animated ? 'sticker_animation.png' : 'sticker.png'),
        ];
    }

    /**
     * A LINE message's words with each of LINE's own emoji written as a
     * picture -- ![(its name)](its address) -- for a chat here to draw. LINE
     * says where each is by counting as JavaScript does, in UTF-16 units.
     *
     * @param  array<int, mixed>  $emojis
     */
    private static function lineShown(string $text, array $emojis): string
    {
        $emojis = array_values(array_filter($emojis, fn ($emoji) => is_array($emoji)
            && preg_match('/^[A-Za-z0-9]+$/', (string) ($emoji['productId'] ?? '')) === 1
            && preg_match('/^[A-Za-z0-9]+$/', (string) ($emoji['emojiId'] ?? '')) === 1));

        if ($emojis === []) {
            return $text;
        }

        usort($emojis, fn (array $a, array $b) => ($a['index'] ?? 0) <=> ($b['index'] ?? 0));
        $units = mb_convert_encoding($text, 'UTF-16LE', 'UTF-8');
        $part = fn (int $from, ?int $length = null) => mb_convert_encoding(substr($units, $from * 2, $length === null ? null : $length * 2), 'UTF-8', 'UTF-16LE');
        $shown = '';
        $at = 0;

        foreach ($emojis as $emoji) {
            $index = (int) ($emoji['index'] ?? -1);
            $length = (int) ($emoji['length'] ?? 0);

            if ($index < $at || $length < 1) {
                continue;
            }

            $shown .= $part($at, $index - $at)
                .'!['.str_replace(['[', ']'], '', $part($index, $length)).']('.self::LINE_EMOJI."{$emoji['productId']}/android/{$emoji['emojiId']}.png)";
            $at = $index + $length;
        }

        return $shown.$part($at);
    }
}
