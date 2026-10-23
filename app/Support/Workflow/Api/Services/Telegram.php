<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Connections\Telegram as Bot;
use App\Support\Workflow\Api\Plain;
use Illuminate\Http\Client\PendingRequest;

/**
 * Telegram's Bot API, one method to a step, as the bot the connection holds.
 * Each method is a POST of JSON to its name; Telegram answers {ok, result},
 * and {ok: false, description} when it would not.
 */
final class Telegram extends Plain
{
    private const DOCS = 'https://core.telegram.org/bots/api#';

    public function name(): string
    {
        return 'telegram';
    }

    public function label(): string
    {
        return 'Telegram';
    }

    public function base(Connection $connection): string
    {
        return rtrim(Bot::method($connection, ''), '/');
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Bot::http(30)->acceptJson()->asJson();
    }

    public function refusal(array $body): ?string
    {
        return ($body['ok'] ?? true) === false ? (string) ($body['description'] ?? 'it would not') : null;
    }

    public function endpoints(): array
    {
        $chat = self::field('chat_id', 'Chat', 'body', true, ['placeholder' => '{{ trigger.chat.id }}']);
        $message = self::field('message_id', 'Message', 'body', true, ['cast' => 'number']);
        $user = self::field('user_id', 'User', 'body', true, ['cast' => 'number']);
        $text = self::field('text', 'Text', 'body', true);
        $parse = self::field('parse_mode', 'Formatted as', 'body', false, ['options' => ['' => 'Plain', 'HTML' => 'HTML', 'MarkdownV2' => 'MarkdownV2']]);
        $markup = self::field('reply_markup', 'Buttons', 'body', false, ['cast' => 'json', 'help' => 'An inline_keyboard or keyboard object.']);
        $caption = self::field('caption', 'Caption');
        $thread = self::field('message_thread_id', 'Topic', 'body', false, ['cast' => 'number']);
        $m = fn (string $method, string $label, array $fields, string $description = '') => self::call($method, "Telegram API: {$method}", 'POST', "/{$method}", $fields, self::DOCS.strtolower($method), trim($label.'. '.$description, '. ').'.');

        return [
            // The bot
            $m('getMe', 'Who the bot is', []),
            $m('getWebhookInfo', 'Where updates are sent', []),
            $m('setMyCommands', 'Set the bot\'s commands', [self::field('commands', 'Commands', 'body', true, ['cast' => 'json', 'help' => '[{"command": "start", "description": "Start"}]']), self::field('scope', 'For', 'body', false, ['cast' => 'json']), self::field('language_code', 'Language')]),
            $m('getMyCommands', 'The bot\'s commands', [self::field('scope', 'For', 'body', false, ['cast' => 'json']), self::field('language_code', 'Language')]),
            $m('deleteMyCommands', 'Take the bot\'s commands away', [self::field('scope', 'For', 'body', false, ['cast' => 'json']), self::field('language_code', 'Language')]),
            $m('setMyDescription', 'Set what the bot says it is', [self::field('description', 'Description'), self::field('language_code', 'Language')]),
            // Sending
            $m('sendMessage', 'Send words', [$chat, $text, $parse, $thread, $markup, self::field('reply_parameters', 'In reply to', 'body', false, ['cast' => 'json']), self::field('disable_notification', 'Silently', 'body', false, ['cast' => 'bool'])]),
            $m('forwardMessage', 'Forward a message', [$chat, self::field('from_chat_id', 'From chat', 'body', true), $message, $thread]),
            $m('copyMessage', 'Copy a message', [$chat, self::field('from_chat_id', 'From chat', 'body', true), $message, $caption, $parse, $markup]),
            $m('sendPhoto', 'Send a picture', [$chat, self::field('photo', 'Picture', 'body', true, ['help' => 'A file_id, or an https address.']), $caption, $parse, $markup]),
            $m('sendDocument', 'Send a file', [$chat, self::field('document', 'File', 'body', true, ['help' => 'A file_id, or an https address.']), $caption, $parse, $markup]),
            $m('sendVideo', 'Send a video', [$chat, self::field('video', 'Video', 'body', true, ['help' => 'A file_id, or an https address.']), $caption, $parse, $markup]),
            $m('sendAudio', 'Send a sound file', [$chat, self::field('audio', 'Audio', 'body', true), $caption, $markup]),
            $m('sendVoice', 'Send a voice message', [$chat, self::field('voice', 'Voice', 'body', true), $caption]),
            $m('sendAnimation', 'Send a GIF', [$chat, self::field('animation', 'Animation', 'body', true), $caption]),
            $m('sendSticker', 'Send a sticker', [$chat, self::field('sticker', 'Sticker', 'body', true)]),
            $m('sendMediaGroup', 'Send an album', [$chat, self::field('media', 'Media', 'body', true, ['cast' => 'json', 'help' => '[{"type": "photo", "media": "…"}]'])]),
            $m('sendLocation', 'Send a place on a map', [$chat, self::field('latitude', 'Latitude', 'body', true, ['cast' => 'number']), self::field('longitude', 'Longitude', 'body', true, ['cast' => 'number'])]),
            $m('sendVenue', 'Send a named place', [$chat, self::field('latitude', 'Latitude', 'body', true, ['cast' => 'number']), self::field('longitude', 'Longitude', 'body', true, ['cast' => 'number']), self::field('title', 'Name', 'body', true), self::field('address', 'Address', 'body', true)]),
            $m('sendContact', 'Send a contact', [$chat, self::field('phone_number', 'Phone', 'body', true), self::field('first_name', 'First name', 'body', true), self::field('last_name', 'Last name')]),
            $m('sendPoll', 'Send a poll', [$chat, self::field('question', 'Question', 'body', true), self::field('options', 'Choices', 'body', true, ['cast' => 'json', 'help' => '[{"text": "Yes"}, {"text": "No"}]']), self::field('is_anonymous', 'Anonymous', 'body', false, ['cast' => 'bool']), self::field('type', 'Kind', 'body', false, ['options' => ['' => 'A poll', 'regular' => 'Regular', 'quiz' => 'Quiz']])]),
            $m('sendDice', 'Send a dice', [$chat, self::field('emoji', 'Which', 'body', false, ['placeholder' => '🎲'])]),
            $m('sendChatAction', 'Show the bot typing', [$chat, self::field('action', 'Doing', 'body', true, ['placeholder' => 'typing'])]),
            $m('sendInvoice', 'Send an invoice', [$chat, self::field('title', 'Title', 'body', true), self::field('description', 'Description', 'body', true), self::field('payload', 'Payload', 'body', true), self::field('currency', 'Currency', 'body', true, ['placeholder' => 'THB']), self::field('prices', 'Prices', 'body', true, ['cast' => 'json', 'help' => '[{"label": "Khao soi", "amount": 8000}] in the smallest unit.']), self::field('provider_token', 'Provider token')]),
            // Messages sent
            $m('editMessageText', 'Change a message\'s words', [$chat, $message, $text, $parse, $markup]),
            $m('editMessageCaption', 'Change a caption', [$chat, $message, $caption, $parse, $markup]),
            $m('editMessageReplyMarkup', 'Change a message\'s buttons', [$chat, $message, $markup]),
            $m('deleteMessage', 'Delete a message', [$chat, $message]),
            $m('setMessageReaction', 'React to a message', [$chat, $message, self::field('reaction', 'Reaction', 'body', false, ['cast' => 'json', 'help' => '[{"type": "emoji", "emoji": "👍"}]'])]),
            $m('pinChatMessage', 'Pin a message', [$chat, $message]),
            $m('unpinChatMessage', 'Unpin a message', [$chat, self::field('message_id', 'Message', 'body', false, ['cast' => 'number'])]),
            $m('unpinAllChatMessages', 'Unpin every message', [$chat]),
            // Answers
            $m('answerCallbackQuery', 'Answer a button pressed', [self::field('callback_query_id', 'Button press', 'body', true, ['placeholder' => '{{ trigger.callback.id }}']), self::field('text', 'Note'), self::field('show_alert', 'As a pop-up', 'body', false, ['cast' => 'bool'])]),
            $m('answerInlineQuery', 'Answer an inline query', [self::field('inline_query_id', 'Query', 'body', true), self::field('results', 'Results', 'body', true, ['cast' => 'json'])]),
            $m('answerPreCheckoutQuery', 'Answer a checkout', [self::field('pre_checkout_query_id', 'Checkout', 'body', true), self::field('ok', 'Take it', 'body', true, ['cast' => 'bool']), self::field('error_message', 'Why not')]),
            // Chats and people
            $m('getChat', 'About a chat', [$chat]),
            $m('getChatAdministrators', 'A chat\'s admins', [$chat]),
            $m('getChatMemberCount', 'How many are in a chat', [$chat]),
            $m('getChatMember', 'About someone in a chat', [$chat, $user]),
            $m('getUserProfilePhotos', 'Someone\'s profile photos', [$user, self::field('limit', 'At most', 'body', false, ['cast' => 'number'])]),
            $m('getFile', 'Where a file is', [self::field('file_id', 'File', 'body', true)]),
            $m('setChatTitle', 'Rename a chat', [$chat, self::field('title', 'Name', 'body', true)]),
            $m('setChatDescription', 'Change a chat\'s description', [$chat, self::field('description', 'Description')]),
            $m('banChatMember', 'Remove someone from a chat', [$chat, $user, self::field('until_date', 'Until (unix time)', 'body', false, ['cast' => 'number'])]),
            $m('unbanChatMember', 'Let someone back into a chat', [$chat, $user, self::field('only_if_banned', 'Only if removed', 'body', false, ['cast' => 'bool'])]),
            $m('restrictChatMember', 'Limit what someone may do', [$chat, $user, self::field('permissions', 'Permissions', 'body', true, ['cast' => 'json']), self::field('until_date', 'Until (unix time)', 'body', false, ['cast' => 'number'])]),
            $m('promoteChatMember', 'Make someone an admin', [$chat, $user, self::field('can_manage_chat', 'Manage the chat', 'body', false, ['cast' => 'bool']), self::field('can_delete_messages', 'Delete messages', 'body', false, ['cast' => 'bool'])]),
            $m('createChatInviteLink', 'Make an invite link', [$chat, self::field('name', 'Name'), self::field('expire_date', 'Until (unix time)', 'body', false, ['cast' => 'number']), self::field('member_limit', 'At most people', 'body', false, ['cast' => 'number'])]),
            $m('createForumTopic', 'Start a topic', [$chat, self::field('name', 'Name', 'body', true)]),
            $m('leaveChat', 'Leave a chat', [$chat]),
        ];
    }
}
