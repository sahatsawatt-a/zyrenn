<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Connections\Line as Channel;
use App\Support\Workflow\Api\Plain;
use Illuminate\Http\Client\PendingRequest;

/**
 * LINE's Messaging API, one call to a step, as the channel the connection
 * holds. Messages are given as LINE writes them: a list of message objects.
 */
final class Line extends Plain
{
    private const DOCS = 'https://developers.line.biz/en/reference/messaging-api/';

    public function name(): string
    {
        return 'line';
    }

    public function label(): string
    {
        return 'LINE';
    }

    public function base(Connection $connection): string
    {
        return rtrim(Channel::api(''), '/');
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return Channel::http($connection, 30)->acceptJson()->asJson();
    }

    public function endpoints(): array
    {
        $messages = self::field('messages', 'Messages', 'body', true, ['cast' => 'json', 'help' => '[{"type": "text", "text": "Hello"}], up to five.']);
        $user = fn () => self::field('userId', 'User', 'path', true, ['placeholder' => '{{ trigger.sender.id }}']);
        $group = self::field('groupId', 'Group', 'path', true);
        $menu = self::field('richMenuId', 'Rich menu', 'path', true);
        $date = self::field('date', 'Day (yyyyMMdd)', 'query', true, ['placeholder' => '20261021']);
        $c = fn (string $op, string $label, string $method, string $path, array $fields = [], string $anchor = '') => self::call($op, "LINE API: {$label}", $method, $path, $fields, self::DOCS.$anchor);

        return [
            // Messages
            $c('reply', 'reply', 'POST', '/message/reply', [self::field('replyToken', 'Reply token', 'body', true, ['placeholder' => '{{ trigger.reply.token }}']), $messages, self::field('notificationDisabled', 'Silently', 'body', false, ['cast' => 'bool'])], '#send-reply-message'),
            $c('push', 'push a message', 'POST', '/message/push', [self::field('to', 'To', 'body', true, ['placeholder' => '{{ trigger.chat.id }}']), $messages, self::field('notificationDisabled', 'Silently', 'body', false, ['cast' => 'bool'])], '#send-push-message'),
            $c('multicast', 'send to several people', 'POST', '/message/multicast', [self::field('to', 'To', 'body', true, ['cast' => 'list', 'help' => 'User IDs, split by commas; at most 500.']), $messages], '#send-multicast-message'),
            $c('broadcast', 'send to every friend', 'POST', '/message/broadcast', [$messages], '#send-broadcast-message'),
            $c('narrowcast', 'send to an audience', 'POST', '/message/narrowcast', [$messages, self::field('recipient', 'Recipient', 'body', false, ['cast' => 'json']), self::field('filter', 'Filter', 'body', false, ['cast' => 'json'])], '#send-narrowcast-message'),
            $c('quota', 'the month\'s allowance', 'GET', '/message/quota', [], '#get-quota'),
            $c('quota_used', 'messages sent this month', 'GET', '/message/quota/consumption', [], '#get-consumption'),
            $c('loading', 'show it is typing', 'POST', '/chat/loading/start', [self::field('chatId', 'User', 'body', true), self::field('loadingSeconds', 'For seconds', 'body', false, ['cast' => 'number', 'placeholder' => '5'])], '#display-a-loading-indicator'),
            $c('mark_read', 'mark as read', 'POST', '/chat/markAsRead', [self::field('chat.userId', 'User', 'body', true)], '#mark-as-read'),
            // People and groups
            $c('profile', 'a profile', 'GET', '/profile/{userId}', [$user()], '#get-profile'),
            $c('followers', 'friends\' IDs', 'GET', '/followers/ids', [self::field('start', 'From', 'query'), self::field('limit', 'At most', 'query', false, ['cast' => 'number'])], '#get-follower-ids'),
            $c('group_summary', 'a group', 'GET', '/group/{groupId}/summary', [$group], '#get-group-summary'),
            $c('group_count', 'how many are in a group', 'GET', '/group/{groupId}/members/count', [$group], '#get-members-group-count'),
            $c('group_member', 'someone in a group', 'GET', '/group/{groupId}/member/{userId}', [$group, $user()], '#get-group-member-profile'),
            $c('group_leave', 'leave a group', 'POST', '/group/{groupId}/leave', [$group], '#leave-group'),
            $c('room_leave', 'leave a room', 'POST', '/room/{roomId}/leave', [self::field('roomId', 'Room', 'path', true)], '#leave-room'),
            // Rich menus
            $c('richmenu_create', 'make a rich menu', 'POST', '/richmenu', [self::field('size', 'Size', 'body', true, ['cast' => 'json', 'help' => '{"width": 2500, "height": 1686}']), self::field('selected', 'Shown open', 'body', false, ['cast' => 'bool']), self::field('name', 'Name', 'body', true), self::field('chatBarText', 'Bar text', 'body', true), self::field('areas', 'Areas', 'body', true, ['cast' => 'json'])], '#create-rich-menu'),
            $c('richmenu_list', 'the rich menus', 'GET', '/richmenu/list', [], '#get-rich-menu-list'),
            $c('richmenu', 'a rich menu', 'GET', '/richmenu/{richMenuId}', [$menu], '#get-rich-menu'),
            $c('richmenu_delete', 'delete a rich menu', 'DELETE', '/richmenu/{richMenuId}', [$menu], '#delete-rich-menu'),
            $c('richmenu_default', 'show a rich menu to everyone', 'POST', '/user/all/richmenu/{richMenuId}', [$menu], '#set-default-rich-menu'),
            $c('richmenu_default_get', 'the rich menu everyone sees', 'GET', '/user/all/richmenu', [], '#get-default-rich-menu-id'),
            $c('richmenu_default_clear', 'show no rich menu to everyone', 'DELETE', '/user/all/richmenu', [], '#clear-default-rich-menu'),
            $c('richmenu_link', 'show a rich menu to someone', 'POST', '/user/{userId}/richmenu/{richMenuId}', [$user(), $menu], '#link-rich-menu-to-user'),
            $c('richmenu_unlink', 'take someone\'s rich menu away', 'DELETE', '/user/{userId}/richmenu', [$user()], '#unlink-rich-menu-from-user'),
            $c('richmenu_of', 'someone\'s rich menu', 'GET', '/user/{userId}/richmenu', [$user()], '#get-rich-menu-id-of-user'),
            $c('alias_create', 'name a rich menu', 'POST', '/richmenu/alias', [self::field('richMenuAliasId', 'Name', 'body', true), self::field('richMenuId', 'Rich menu', 'body', true)], '#create-rich-menu-alias'),
            $c('alias_list', 'rich menus\' names', 'GET', '/richmenu/alias/list', [], '#get-rich-menu-alias-list'),
            $c('alias_delete', 'take a rich menu\'s name away', 'DELETE', '/richmenu/alias/{richMenuAliasId}', [self::field('richMenuAliasId', 'Name', 'path', true)], '#delete-rich-menu-alias'),
            // The channel
            $c('info', 'the bot', 'GET', '/info', [], '#get-bot-info'),
            $c('webhook', 'where events are sent', 'GET', '/channel/webhook/endpoint', [], '#get-webhook-endpoint-information'),
            $c('webhook_test', 'test the webhook', 'POST', '/channel/webhook/test', [self::field('endpoint', 'Address')], '#test-webhook-endpoint'),
            $c('insight_followers', 'friends on a day', 'GET', '/insight/followers', [$date], '#get-number-of-followers'),
            $c('insight_delivery', 'messages delivered on a day', 'GET', '/insight/message/delivery', [$date], '#get-number-of-delivery-messages'),
        ];
    }
}
