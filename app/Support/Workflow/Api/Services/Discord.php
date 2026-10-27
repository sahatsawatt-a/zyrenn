<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\DiscordCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * Discord's API, one call to a step, as a bot: channels and their messages,
 * reactions, pins and threads, servers, their channels, members and roles,
 * a person written to -- signed in as DiscordCall signs in.
 */
final class Discord extends Plain
{
    private const DOCS = 'https://discord.com/developers/docs/resources';

    public function name(): string
    {
        return 'discord';
    }

    public function label(): string
    {
        return 'Discord';
    }

    public function services(): array
    {
        return [Services::DISCORD_BOT];
    }

    public function base(Connection $connection): string
    {
        return DiscordCall::API;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return DiscordCall::http($connection)->asJson();
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return ['path' => array_filter([
            'guild_id' => (string) ($connection->settings['guild'] ?? ''),
            'channel_id' => (string) ($connection->settings['channel'] ?? ''),
        ])];
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "Discord API: {$label}", $method, $at, self::DOCS.$docs, $fields);
        // Filled from the connection's usual ones when left empty
        $channel = $path('channel_id', 'Channel ID', ['required' => false]);
        $guild = $path('guild_id', 'Server ID', ['required' => false]);
        $message = $path('message_id', 'Message ID');
        $user = $path('user_id', 'User ID');

        return [
            // Channels and messages
            $op('channel_get', 'get a channel', 'GET', '/channels/{channel_id}', '/channel#get-channel', [$channel]),
            $op('messages_list', 'list messages', 'GET', '/channels/{channel_id}/messages', '/message#get-channel-messages', [$channel, $query('limit', 'At most', ['cast' => 'number', 'help' => 'Up to 100.']), $query('before', 'Before message'), $query('after', 'After message'), $query('around', 'Around message')]),
            $op('message_get', 'get a message', 'GET', '/channels/{channel_id}/messages/{message_id}', '/message#get-channel-message', [$channel, $message]),
            $op('message_create', 'send a message', 'POST', '/channels/{channel_id}/messages', '/message#create-message', [$channel, $body('content', 'Text'), $body('embeds', 'Embeds', ['cast' => 'json']), $body('components', 'Components', ['cast' => 'json']), $body('message_reference', 'Reply to', ['cast' => 'json', 'help' => '{"message_id":"…"}']), $body('allowed_mentions', 'Mentions', ['cast' => 'json']), $body('tts', 'Spoken', ['cast' => 'bool'])]),
            $op('message_edit', 'edit a message', 'PATCH', '/channels/{channel_id}/messages/{message_id}', '/message#edit-message', [$channel, $message, $body('content', 'Text'), $body('embeds', 'Embeds', ['cast' => 'json']), $body('components', 'Components', ['cast' => 'json'])]),
            $op('message_delete', 'delete a message', 'DELETE', '/channels/{channel_id}/messages/{message_id}', '/message#delete-message', [$channel, $message]),
            $op('reaction_add', 'react to a message', 'PUT', '/channels/{channel_id}/messages/{message_id}/reactions/{emoji}/@me', '/message#create-reaction', [$channel, $message, $path('emoji', 'Emoji', ['placeholder' => '👍 or name:id'])]),
            $op('reactions_list', 'list who reacted', 'GET', '/channels/{channel_id}/messages/{message_id}/reactions/{emoji}', '/message#get-reactions', [$channel, $message, $path('emoji', 'Emoji')]),
            $op('pins_list', 'list pinned messages', 'GET', '/channels/{channel_id}/pins', '/message#get-pinned-messages', [$channel]),
            $op('pin_add', 'pin a message', 'PUT', '/channels/{channel_id}/pins/{message_id}', '/message#pin-message', [$channel, $message]),
            $op('thread_from_message', 'start a thread from a message', 'POST', '/channels/{channel_id}/messages/{message_id}/threads', '/channel#start-thread-from-message', [$channel, $message, $body('name', 'Name', ['required' => true]), $body('auto_archive_duration', 'Archive after, minutes', ['cast' => 'number'])]),
            $op('typing', 'show typing', 'POST', '/channels/{channel_id}/typing', '/channel#trigger-typing-indicator', [$channel]),
            // Servers
            $op('guild_get', 'get a server', 'GET', '/guilds/{guild_id}', '/guild#get-guild', [$guild, $query('with_counts', 'With counts', ['cast' => 'bool'])]),
            $op('guild_channels_list', 'list a server\'s channels', 'GET', '/guilds/{guild_id}/channels', '/guild#get-guild-channels', [$guild]),
            $op('guild_channel_create', 'create a channel', 'POST', '/guilds/{guild_id}/channels', '/guild#create-guild-channel', [$guild, $body('name', 'Name', ['required' => true]), $body('type', 'Kind', ['cast' => 'number', 'help' => '0 text, 2 voice, 4 category, 15 forum.']), $body('topic', 'Topic'), $body('parent_id', 'In category')]),
            $op('members_list', 'list members', 'GET', '/guilds/{guild_id}/members', '/guild#list-guild-members', [$guild, $query('limit', 'At most', ['cast' => 'number', 'help' => 'Up to 1000; needs the Server Members intent.']), $query('after', 'After user')]),
            $op('members_search', 'find members', 'GET', '/guilds/{guild_id}/members/search', '/guild#search-guild-members', [$guild, $query('query', 'Name starts with', ['required' => true]), $query('limit', 'At most', ['cast' => 'number'])]),
            $op('member_get', 'get a member', 'GET', '/guilds/{guild_id}/members/{user_id}', '/guild#get-guild-member', [$guild, $user]),
            $op('member_role_add', 'give a role', 'PUT', '/guilds/{guild_id}/members/{user_id}/roles/{role_id}', '/guild#add-guild-member-role', [$guild, $user, $path('role_id', 'Role ID')]),
            $op('member_role_remove', 'take a role', 'DELETE', '/guilds/{guild_id}/members/{user_id}/roles/{role_id}', '/guild#remove-guild-member-role', [$guild, $user, $path('role_id', 'Role ID')]),
            $op('roles_list', 'list roles', 'GET', '/guilds/{guild_id}/roles', '/guild#get-guild-roles', [$guild]),
            // People
            $op('me', 'get the bot', 'GET', '/users/@me', '/user#get-current-user'),
            $op('my_guilds', 'list the bot\'s servers', 'GET', '/users/@me/guilds', '/user#get-current-user-guilds'),
            $op('user_get', 'get a user', 'GET', '/users/{user_id}', '/user#get-user', [$user]),
            $op('dm_open', 'open a DM', 'POST', '/users/@me/channels', '/user#create-dm', [$body('recipient_id', 'User ID', ['required' => true])]),
        ];
    }
}
