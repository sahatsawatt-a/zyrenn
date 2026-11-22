<?php

namespace App\Support\Workflow\Inbound;

use Illuminate\Support\Carbon;
use ZBateson\MailMimeParser\Header\AddressHeader;
use ZBateson\MailMimeParser\Header\IdHeader;
use ZBateson\MailMimeParser\IMessage;
use ZBateson\MailMimeParser\Message;
use ZBateson\MailMimeParser\Message\IMessagePart;

/**
 * An email as a workflow's trigger gives it out, read from what the mail
 * server sent: who it is from and to, its subject, its words as plain text
 * and as HTML, the ids a reply threads by, and what is attached -- named,
 * not carried: "Email: get the attachments" fetches them into the Drive.
 */
final class MailMessage
{
    /** As much of its words as a run carries: the rest is cut, and said to be. */
    public const MOST_TEXT = 100_000;

    public const MOST_HTML = 200_000;

    /**
     * @return array<string, mixed>
     */
    public static function envelope(string $raw, bool $whole, string $folder, int $validity, int $uid, int $size): array
    {
        $message = Message::from($raw, false);
        // Lines end as they do everywhere else here, and nothing round it
        $text = $whole ? trim(str_replace("\r\n", "\n", (string) $message->getTextContent())) : '';
        $html = $whole ? (string) $message->getHtmlContent() : '';

        // A message with HTML alone has its words read from it
        if (trim($text) === '' && $html !== '') {
            $text = trim(html_entity_decode(strip_tags((string) preg_replace(['/<(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/i', '/<(style|script)\b.*?<\/\1>/is'], ["\n", ''], $html)), ENT_QUOTES | ENT_HTML5));
        }

        $attachments = $whole ? array_map(
            fn (IMessagePart $part, int $index) => [
                'index' => $index,
                'name' => self::nameOf($part, $index),
                'type' => strtolower((string) $part->getContentType('application/octet-stream')),
                'size' => strlen((string) $part->getBinaryContentStream()?->getContents()),
                'inline' => strtolower((string) $part->getContentDisposition()) === 'inline',
            ],
            self::attached($message),
            array_keys(self::attached($message)),
        ) : [];

        $from = self::addresses($message, 'from')[0] ?? ['email' => '', 'name' => ''];
        $date = $message->getHeader('date');

        return [
            'id' => "{$folder}:{$validity}:{$uid}",
            'uid' => $uid,
            'folder' => $folder,
            'message_id' => self::id($message, 'message-id'),
            'in_reply_to' => self::id($message, 'in-reply-to'),
            'references' => self::ids($message, 'references'),
            'from' => $from,
            'to' => self::addresses($message, 'to'),
            'cc' => self::addresses($message, 'cc'),
            'reply_to' => self::addresses($message, 'reply-to')[0] ?? null,
            'subject' => trim((string) $message->getSubject()),
            'text' => mb_strcut($text, 0, self::MOST_TEXT),
            'html' => mb_strcut($html, 0, self::MOST_HTML),
            'cut' => strlen($text) > self::MOST_TEXT || strlen($html) > self::MOST_HTML,
            'date' => self::date($date?->getRawValue()),
            'size' => $size,
            // Larger than is read: only its head came, so its words and attachments are not here
            'too_big' => ! $whole,
            'attachments' => $attachments,
            // Files sent with it, not pictures shown in its words: what "Those attached" keeps
            'attached' => count(array_filter($attachments, fn (array $each) => ! $each['inline'])),
        ];
    }

    /**
     * What is attached to a message, in order: what "index" counts.
     *
     * @return list<IMessagePart>
     */
    public static function attached(IMessage|string $message): array
    {
        $message = is_string($message) ? Message::from($message, false) : $message;

        return array_values($message->getAllAttachmentParts());
    }

    /** An attachment's name, or one made for it when it came with none. */
    public static function nameOf(IMessagePart $part, int $index): string
    {
        $name = trim((string) $part->getFilename());

        if ($name !== '') {
            return $name;
        }

        $type = strtolower((string) $part->getContentType('application/octet-stream'));
        $ext = [
            'image/png' => 'png', 'image/jpeg' => 'jpg', 'image/gif' => 'gif', 'image/webp' => 'webp',
            'application/pdf' => 'pdf', 'text/plain' => 'txt', 'text/calendar' => 'ics', 'message/rfc822' => 'eml',
        ][$type] ?? 'bin';

        return 'attachment-'.($index + 1).".{$ext}";
    }

    /**
     * When it was sent, as its Date header says -- read past a weekday that
     * doesn't agree with the date, as mail programs do -- else now.
     */
    private static function date(?string $header): string
    {
        $written = trim((string) preg_replace(['/^[A-Za-z]{3},\s*/', '/\s*\([^)]*\)\s*$/'], '', (string) $header));

        try {
            return $written !== '' ? Carbon::parse($written)->toIso8601String() : now()->toIso8601String();
        } catch (\Throwable) {
            return now()->toIso8601String();
        }
    }

    /**
     * @return list<array{email: string, name: string}>
     */
    private static function addresses(IMessage $message, string $header): array
    {
        $found = $message->getHeader($header);

        if (! $found instanceof AddressHeader) {
            return [];
        }

        return array_values(array_map(
            fn ($address) => ['email' => strtolower((string) $address->getEmail()), 'name' => trim((string) $address->getName())],
            $found->getAddresses(),
        ));
    }

    /** An id as a reply gives it back: in its angle brackets. */
    private static function id(IMessage $message, string $header): ?string
    {
        return self::ids($message, $header)[0] ?? null;
    }

    /**
     * @return list<string>
     */
    private static function ids(IMessage $message, string $header): array
    {
        $found = $message->getHeader($header);

        if (! $found instanceof IdHeader) {
            return [];
        }

        return array_values(array_map(fn (string $id) => "<{$id}>", array_filter($found->getIds())));
    }
}
