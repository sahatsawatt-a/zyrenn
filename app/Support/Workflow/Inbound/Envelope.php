<?php

namespace App\Support\Workflow\Inbound;

use App\Models\Chat\ChatMessage;
use App\Support\Workflow\Inbound\Envelope\ReadsGitHub;
use App\Support\Workflow\Inbound\Envelope\ReadsLine;
use App\Support\Workflow\Inbound\Envelope\ReadsMeta;
use App\Support\Workflow\Inbound\Envelope\ReadsPayments;
use App\Support\Workflow\Inbound\Envelope\ReadsTelegram;
use Illuminate\Http\Request;

/**
 * What came in, in one shape whichever service sent it, so a workflow reads
 * trigger.text and trigger.chat.id the same way from Telegram and from LINE:
 *
 *     { service, type, kind, id, chat: { id, kind, title }, sender: { id, name },
 *       text, display, files, reply: { token, to }, raw }
 *
 * "type" is what happened (a message, a button, someone joining); "kind"
 * is what a message was -- text, image, video, audio, file, sticker,
 * location, contact -- always there, so a Switch can go by it.
 *
 * and, only when it has them, the parts each service's own kinds of thing
 * bring: a button pressed, a place, a sticker, who joined.
 *
 * A file comes as its id only; a step fetches it ("Save to Drive"), never
 * the hook.
 *
 * Here are what each service may send and a Custom channel's message; each
 * service's own reading is in Envelope/: Telegram (ReadsTelegram), LINE
 * (ReadsLine), WhatsApp, Instagram and Threads (ReadsMeta), GitHub
 * (ReadsGitHub), and payments from Stripe, the banks and the gateways
 * (ReadsPayments).
 */
final class Envelope
{
    use ReadsGitHub;
    use ReadsLine;
    use ReadsMeta;
    use ReadsPayments;
    use ReadsTelegram;

    /** Where LINE keeps a sticker's picture: …{sticker}/android/sticker.png, or sticker_animation.png for one that moves */
    public const LINE_STICKER = 'https://stickershop.line-scdn.net/stickershop/v1/sticker/';

    /** Where LINE keeps the pictures of its own emoji: …{product}/android/{emoji}.png */
    public const LINE_EMOJI = 'https://stickershop.line-scdn.net/sticonshop/v1/sticon/';

    /** Everything a bot is told of; reactions have to be asked for by name. */
    public const TELEGRAM_UPDATES = ['message', 'edited_message', 'channel_post', 'callback_query', 'inline_query', 'poll_answer', 'my_chat_member', 'message_reaction', 'pre_checkout_query'];

    /** What a Stripe trigger may wait for, and the event types each is. */
    public const STRIPE_KINDS = [
        'checkout' => ['checkout.session.completed', 'checkout.session.async_payment_succeeded'],
        'payment' => ['payment_intent.succeeded'],
        'failed' => ['payment_intent.payment_failed', 'checkout.session.async_payment_failed', 'invoice.payment_failed'],
        'invoice' => ['invoice.paid'],
        'refund' => ['charge.refunded'],
        'subscription' => ['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'],
        'dispute' => ['charge.dispute.created'],
    ];

    /**
     * What a trigger's "When" takes, by the envelope's type: its choice => the types.
     *
     * @var array<string, array<string, list<string>>>
     */
    public const KINDS = [
        'telegram' => [
            'message' => ['message', 'edited', 'button'],
            'button' => ['button'],
            'channel' => ['channel_post'],
            'member' => ['joined', 'left'],
            'reaction' => ['reaction'],
            'poll' => ['poll_answer'],
            'inline' => ['inline_query'],
            'payment' => ['checkout', 'payment'],
        ],
        'line' => [
            'message' => ['message', 'postback'],
            // A rich menu turned to another is a tap too, but nothing anyone said
            'button' => ['postback', 'menu'],
            'follow' => ['follow'],
            'unfollow' => ['unfollow'],
            'join' => ['join'],
            'leave' => ['leave'],
            'member' => ['memberJoined', 'memberLeft'],
            'unsend' => ['unsend'],
        ],
        'whatsapp' => [
            'message' => ['message', 'button'],
            'button' => ['button'],
            'reaction' => ['reaction'],
        ],
        'instagram' => [
            'comment' => ['comment'],
            'mention' => ['mention'],
        ],
        'instagram_message' => [
            'message' => ['message', 'button'],
            'button' => ['button'],
            'reaction' => ['reaction'],
            'unsend' => ['unsend'],
        ],
        'threads' => [
            'reply' => ['reply'],
            'publish' => ['publish'],
            'delete' => ['delete'],
        ],
    ];

    /**
     * Whether a trigger set to start on $on takes an envelope of this type.
     * A trigger set up before it could choose starts on messages, as it did.
     */
    public static function wanted(string $service, ?string $on, string $type): bool
    {
        $on = $on ?: 'message';

        return $on === 'any' || in_array($type, self::KINDS[$service][$on] ?? [], true);
    }

    /**
     * One message from a platform of the user's own (a "Custom channel"),
     * in the app's own shape: id, chat { id, title } (or the chat's id
     * alone), sender { id, name, picture }, text, files (addresses, or
     * { url, name }), location { lat, lng, title, address }. Null for one
     * with no chat, or with nothing said. Beside the common shape: platform,
     * the name the connection gives it.
     *
     * @param  array<string, mixed>  $message
     * @return array<string, mixed>|null
     */
    public static function channel(array $message, string $platform): ?array
    {
        $chat = is_array($message['chat'] ?? null) ? $message['chat'] : ['id' => $message['chat'] ?? null];
        $chatId = is_scalar($chat['id'] ?? null) ? trim((string) $chat['id']) : '';
        $sender = is_array($message['sender'] ?? null) ? $message['sender'] : [];
        $text = is_scalar($message['text'] ?? null) ? (string) $message['text'] : '';
        $files = array_values(array_filter(array_map(
            fn ($file) => match (true) {
                is_string($file) => $file,
                is_array($file) && is_string($file['url'] ?? null) => $file['url'],
                default => null,
            },
            is_array($message['files'] ?? null) ? $message['files'] : [],
        ), fn (?string $url) => $url !== null && preg_match('#^https?://#i', $url) === 1));
        $location = ChatMessage::placeOf($message['location'] ?? null);

        if ($chatId === '' || ($text === '' && $files === [] && $location === null)) {
            return null;
        }

        $id = is_scalar($message['id'] ?? null) ? (string) $message['id'] : '';
        $word = fn (mixed $value) => is_scalar($value) && trim((string) $value) !== '' ? trim((string) $value) : null;

        return [
            'service' => 'channel',
            'platform' => $platform,
            'type' => 'message',
            'kind' => match (true) {
                $location !== null => 'location',
                $files !== [] => 'file',
                default => 'text',
            },
            'id' => $id,
            'at' => is_string($message['at'] ?? null) ? $message['at'] : now()->format('Y-m-d\TH:i:s.vP'),
            'chat' => ['id' => $chatId, 'kind' => 'private', 'title' => $word($chat['title'] ?? null)],
            'sender' => [
                'id' => $word($sender['id'] ?? null) ?? $chatId,
                'name' => $word($sender['name'] ?? null),
                'picture' => is_string($sender['picture'] ?? null) && str_starts_with($sender['picture'], 'https://') ? $sender['picture'] : null,
            ],
            'text' => $text,
            'display' => $text,
            'files' => $files,
            'location' => $location,
            'reply' => ['to' => $id !== '' ? $id : null, 'quote' => null],
            'raw' => $message,
        ];
    }

    /**
     * A request to a webhook: its body read as JSON or a form when it is
     * one, else as text; and its headers, but never cookies or credentials.
     *
     * @return array<string, mixed>
     */
    public static function webhook(Request $request): array
    {
        $raw = $request->getContent();
        $json = json_decode($raw, true);

        $headers = collect($request->headers->all())
            ->except(['cookie', 'authorization', 'proxy-authorization'])
            ->map(fn (array $values) => count($values) === 1 ? $values[0] : $values)
            ->all();

        return [
            'service' => 'webhook',
            'type' => 'request',
            'method' => $request->method(),
            'body' => is_array($json) ? $json : ($request->request->all() ?: $raw),
            'query' => $request->query->all(),
            'headers' => $headers,
        ];
    }
}
