<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * A Discord bot's steps: messages read and sent, reactions, roles. Run
 * by Steps\DiscordCall.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Discord
{
    /**
     * Beside "Send to Discord" (Common), which posts by a webhook.
     *
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $bot = ['name' => 'connection', 'label' => 'Bot', 'type' => 'connection', 'required' => true, 'services' => ['discord_bot']];
        $channel = ['name' => 'channel', 'label' => 'Channel', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.channel_id }}', 'help' => 'Its id. Empty, the connection\'s usual one.'];
        $guild = ['name' => 'guild', 'label' => 'Server', 'type' => 'template', 'required' => false, 'help' => 'Its id. Empty, the connection\'s usual one.'];
        $message = ['name' => 'message', 'label' => 'Message', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("send").id }}', 'help' => 'Its id.'];
        $user = ['name' => 'user', 'label' => 'Person', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("messages").messages, 1).author.id }}', 'help' => 'Their user id.'];
        $text = ['name' => 'text', 'label' => 'Text', 'type' => 'template', 'required' => false, 'placeholder' => '{{ node("ask").text }}', 'help' => 'Markdown, as Discord writes it; at most 2000 characters.'];
        $embeds = ['name' => 'embeds', 'label' => 'Embeds', 'type' => 'template', 'required' => false, 'placeholder' => '{"title": "Paid", "description": "฿350", "color": 5763719}', 'help' => 'Rich cards, as Discord\'s docs write them: one, or a list.'];
        $gives = ' Gives out id, channel_id, text, author, at, reply_to and files.';
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings, bool $sends = false) => Kind::of($type, Steps\DiscordCall::class, $label, $icon, $description, [$bot, ...array_values($settings)], $sends);

        return [
            $kind('discord.bot_send', 'Discord: send as the bot', 'send', 'Sends a message to a channel as the bot -- a reply to one, too. A mention of everyone or a role pings nobody unless allowed.'.$gives, [
                $channel,
                $text,
                $embeds,
                ['name' => 'reply_to', 'label' => 'In reply to', 'type' => 'template', 'required' => false, 'help' => 'A message\'s id in that channel.'],
                ['name' => 'mentions', 'label' => 'Mentions of everyone and roles', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'Ping nobody', 'yes' => 'Ping them']],
            ], sends: true),
            $kind('discord.messages', 'Discord: read a channel', 'messages-square', 'Reads a channel\'s latest messages, oldest first -- or only those after one, to read what is new each time. Needs Message Content Intent on the bot to see what people wrote. Gives out messages -- each with its id, text, author (id, name, username, bot), at, reply_to and files -- count, and last: the newest one\'s id.', [
                $channel,
                ['name' => 'after', 'label' => 'After', 'type' => 'template', 'required' => false, 'help' => 'A message\'s id: only those after it.'],
                ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 20, 'help' => 'Up to 100.'],
                ['name' => 'bots', 'label' => 'Bots\' messages', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'Left out', 'yes' => 'Kept']],
            ]),
            $kind('discord.dm', 'Discord: write to a person', 'message-circle', 'Sends a person a message of their own, as the bot. They have to share a server with it.'.$gives, [$user, $text, $embeds], sends: true),
            $kind('discord.message_edit', 'Discord: edit a message', 'pencil', 'Changes what one of the bot\'s own messages says.'.$gives, [$channel, $message, [...$text, 'required' => true]]),
            $kind('discord.message_delete', 'Discord: delete a message', 'trash-2', 'Takes a message away: the bot\'s own, or anyone\'s with Manage Messages. Gives out id, channel_id and deleted.', [$channel, $message], sends: true),
            $kind('discord.react', 'Discord: react', 'smile-plus', 'Reacts to a message with an emoji, as the bot. Gives out id, channel_id and emoji.', [
                $channel,
                $message,
                ['name' => 'emoji', 'label' => 'Emoji', 'type' => 'template', 'required' => false, 'default' => '👍', 'help' => 'An emoji, or a server\'s own as name:id.'],
            ]),
            $kind('discord.channels', 'Discord: a server\'s channels', 'list', 'Lists a server\'s channels. Gives out channels -- each with its id, name, kind, topic and parent_id -- and count.', [
                $guild,
                ['name' => 'only', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'text', 'options' => ['text' => 'Those to write in', 'all' => 'All of them']],
            ]),
            $kind('discord.role', 'Discord: give or take a role', 'badge-check', 'Gives a member a role, or takes it -- after they pay, say. The bot\'s own role has to be above it. Gives out user_id, role_id and given.', [
                $guild,
                $user,
                ['name' => 'role', 'label' => 'Role', 'type' => 'template', 'required' => true, 'help' => 'Its id: right-click the role, Copy Role ID.'],
                ['name' => 'do', 'label' => 'Do', 'type' => 'choice', 'required' => true, 'default' => 'give', 'options' => ['give' => 'Give it', 'take' => 'Take it']],
            ], sends: true),
        ];
    }
}
