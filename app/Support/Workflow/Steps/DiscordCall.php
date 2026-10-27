<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Workflow\References;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

/**
 * A Discord bot's calls, each a kind of step of its own (ServiceKinds names
 * them; this runs them), beside "Send to Discord", which posts by a
 * channel's webhook: a message sent, as a reply too, read back, changed,
 * taken away or reacted to; one sent to a person; a server's channels; a
 * role given or taken.
 *
 * Signed in by the bot's token. Discord says when to slow down, in its
 * answer: the step is tried again then.
 */
final class DiscordCall implements Step
{
    public const API = 'https://discord.com/api/v10';

    /** The most one message may say. */
    private const MOST_CHARACTERS = 2000;

    public function run(StepContext $step): StepResult
    {
        $bot = References::connection($step->owner(), (string) $step->setting('connection'), [Services::DISCORD_BOT])
            ?? throw new StepFailed('Its connection is gone, or is not this workflow\'s.');

        return new StepResult(match ($step->node['type']) {
            'discord.bot_send' => self::send($step, $bot, self::channel($step, $bot)),
            'discord.dm' => self::send($step, $bot, self::dmChannel($bot, self::id($step, 'user', 'person'))),
            'discord.messages' => self::messages($step, $bot),
            'discord.message_edit' => self::edit($step, $bot),
            'discord.message_delete' => self::delete($step, $bot),
            'discord.react' => self::react($step, $bot),
            'discord.channels' => self::channels($step, $bot),
            'discord.role' => self::role($step, $bot),

            default => throw new StepFailed("This app doesn't know the Discord step \"{$step->node['type']}\"."),
        });
    }

    /** A call signed in as the bot. */
    public static function http(Connection $bot): PendingRequest
    {
        $token = trim((string) $bot->secret('token'));

        if ($token === '') {
            throw new StepFailed("\"{$bot->name}\" has no bot token: on the Discord developer portal, the app's Bot page, Reset Token.");
        }

        return Http::timeout(30)->acceptJson()
            ->withHeaders(['Authorization' => "Bot {$token}"])
            // Discord asks a bot to say what it is
            ->withUserAgent('DiscordBot (https://zyrenn.app, 1.0)');
    }

    /**
     * @return array<string, mixed>
     */
    private static function send(StepContext $step, Connection $bot, string $channel): array
    {
        $text = $step->text('text');
        $embeds = trim($step->text('embeds'));
        $reply = trim($step->text('reply_to'));

        if (trim($text) === '' && $embeds === '') {
            throw new StepFailed('There is nothing to send: words, or an embed.');
        }

        $made = $step->deliver('discord', $channel, $step->sendKey(), fn () => self::ask($bot, 'POST', "/channels/{$channel}/messages", [
            'content' => mb_substr($text, 0, self::MOST_CHARACTERS),
            ...$embeds === '' ? [] : ['embeds' => self::embeds($embeds)],
            ...$reply === '' ? [] : ['message_reference' => ['message_id' => $reply, 'fail_if_not_exists' => false]],
            // A mention of everyone or a role sends nobody a ping unless asked
            'allowed_mentions' => ['parse' => $step->setting('mentions') === 'yes' ? ['users', 'roles', 'everyone'] : ['users']],
        ], sends: true));

        return self::message($made);
    }

    /**
     * @return array<string, mixed>
     */
    private static function messages(StepContext $step, Connection $bot): array
    {
        $channel = self::channel($step, $bot);
        $after = trim($step->text('after'));
        $found = self::ask($bot, 'GET', "/channels/{$channel}/messages", [
            'limit' => max(1, min(100, (int) ($step->setting('count') ?: 20))),
            ...$after === '' ? [] : ['after' => $after],
        ]);
        // Discord gives the newest first; read as a conversation, oldest first
        $messages = array_reverse(array_map(self::message(...), array_values(array_filter($found, is_array(...)))));

        if ($step->setting('bots') !== 'yes') {
            $messages = array_values(array_filter($messages, fn (array $one) => ! $one['author']['bot']));
        }

        return ['messages' => $messages, 'count' => count($messages), 'last' => $messages === [] ? null : end($messages)['id']];
    }

    /**
     * @return array<string, mixed>
     */
    private static function edit(StepContext $step, Connection $bot): array
    {
        $channel = self::channel($step, $bot);
        $id = self::id($step, 'message', 'message');

        return self::message(self::ask($bot, 'PATCH', "/channels/{$channel}/messages/{$id}", ['content' => mb_substr($step->text('text'), 0, self::MOST_CHARACTERS)], sends: true));
    }

    /**
     * @return array<string, mixed>
     */
    private static function delete(StepContext $step, Connection $bot): array
    {
        $channel = self::channel($step, $bot);
        $id = self::id($step, 'message', 'message');
        self::ask($bot, 'DELETE', "/channels/{$channel}/messages/{$id}");

        return ['id' => $id, 'channel_id' => $channel, 'deleted' => true];
    }

    /**
     * @return array<string, mixed>
     */
    private static function react(StepContext $step, Connection $bot): array
    {
        $channel = self::channel($step, $bot);
        $id = self::id($step, 'message', 'message');
        // An emoji as itself, or a server's own as name:id
        $emoji = trim($step->text('emoji')) ?: '👍';
        self::ask($bot, 'PUT', "/channels/{$channel}/messages/{$id}/reactions/".rawurlencode($emoji).'/@me');

        return ['id' => $id, 'channel_id' => $channel, 'emoji' => $emoji];
    }

    /**
     * @return array<string, mixed>
     */
    private static function channels(StepContext $step, Connection $bot): array
    {
        $guild = self::guild($step, $bot);
        $kinds = [0 => 'text', 2 => 'voice', 4 => 'category', 5 => 'announcement', 13 => 'stage', 15 => 'forum'];
        $channels = array_map(fn (array $one) => [
            'id' => $one['id'] ?? null,
            'name' => $one['name'] ?? null,
            'kind' => $kinds[$one['type'] ?? -1] ?? 'other',
            'topic' => $one['topic'] ?? null,
            'parent_id' => $one['parent_id'] ?? null,
        ], array_values(array_filter(self::ask($bot, 'GET', "/guilds/{$guild}/channels"), is_array(...))));

        if ($step->setting('only') === 'text') {
            $channels = array_values(array_filter($channels, fn (array $one) => in_array($one['kind'], ['text', 'announcement', 'forum'], true)));
        }

        return ['channels' => $channels, 'count' => count($channels)];
    }

    /**
     * @return array<string, mixed>
     */
    private static function role(StepContext $step, Connection $bot): array
    {
        $guild = self::guild($step, $bot);
        $user = self::id($step, 'user', 'person');
        $role = self::id($step, 'role', 'role');
        $give = $step->setting('do') !== 'take';
        self::ask($bot, $give ? 'PUT' : 'DELETE', "/guilds/{$guild}/members/{$user}/roles/{$role}", [], sends: true);

        return ['user_id' => $user, 'role_id' => $role, 'given' => $give];
    }

    /**
     * A message as a step gives it out.
     *
     * @param  array<mixed>  $one
     * @return array<string, mixed>
     */
    private static function message(array $one): array
    {
        return [
            'id' => $one['id'] ?? null,
            'channel_id' => $one['channel_id'] ?? null,
            'text' => $one['content'] ?? '',
            'author' => [
                'id' => $one['author']['id'] ?? null,
                'name' => $one['author']['global_name'] ?? $one['author']['username'] ?? null,
                'username' => $one['author']['username'] ?? null,
                'bot' => (bool) ($one['author']['bot'] ?? false),
            ],
            'at' => $one['timestamp'] ?? null,
            'edited_at' => $one['edited_timestamp'] ?? null,
            'reply_to' => $one['message_reference']['message_id'] ?? null,
            'files' => array_values(array_map(fn ($file) => is_array($file) ? ['name' => $file['filename'] ?? null, 'url' => $file['url'] ?? null, 'size' => $file['size'] ?? null, 'type' => $file['content_type'] ?? null] : [], (array) ($one['attachments'] ?? []))),
        ];
    }

    /** The channel a step names, else the connection's usual one. */
    private static function channel(StepContext $step, Connection $bot): string
    {
        $channel = trim($step->text('channel')) ?: trim((string) ($bot->settings['channel'] ?? ''));

        return ctype_digit($channel) ? $channel : throw new StepFailed('There is no channel: its id (turn on Developer Mode in Discord, then right-click the channel, Copy Channel ID).');
    }

    /** The server a step names, else the connection's usual one. */
    private static function guild(StepContext $step, Connection $bot): string
    {
        $guild = trim($step->text('guild')) ?: trim((string) ($bot->settings['guild'] ?? ''));

        return ctype_digit($guild) ? $guild : throw new StepFailed('There is no server: its id (right-click the server, Copy Server ID).');
    }

    private static function id(StepContext $step, string $setting, string $what): string
    {
        $id = trim($step->text($setting));

        return ctype_digit($id) ? $id : throw new StepFailed("There is no {$what}: its id, a long number.");
    }

    /** The channel a bot writes to a person in, opened when it isn't. */
    private static function dmChannel(Connection $bot, string $user): string
    {
        $channel = self::ask($bot, 'POST', '/users/@me/channels', ['recipient_id' => $user]);

        return is_string($channel['id'] ?? null) ? $channel['id'] : throw new StepFailed('Discord did not open a channel to that person: they may share no server with the bot.');
    }

    /**
     * Embeds written as JSON: one, or a list of them.
     *
     * @return list<mixed>
     */
    private static function embeds(string $written): array
    {
        $read = json_decode($written, true);

        if (! is_array($read)) {
            throw new StepFailed('The embeds are not JSON: {"title": "…", "description": "…"}, or a list of them.');
        }

        return array_is_list($read) ? $read : [$read];
    }

    /**
     * What Discord answers with, or why there is none worth having.
     *
     * @param  array<string, mixed>  $data  the query of a GET, else the body
     * @return array<mixed>
     *
     * @throws StepFailed
     */
    public static function ask(Connection $bot, string $method, string $path, array $data = [], bool $sends = false): array
    {
        $request = self::http($bot);

        try {
            $response = match ($method) {
                'GET' => $request->get(self::API.$path, $data),
                'DELETE' => $request->delete(self::API.$path),
                'PUT' => $data === [] ? $request->withBody('', 'application/json')->put(self::API.$path) : $request->put(self::API.$path, $data),
                default => $request->send($method, self::API.$path, ['json' => $data]),
            };
        } catch (ConnectionException $e) {
            throw preg_match('/cURL error (6|7|35)\b/', $e->getMessage()) === 1 || ! $sends
                ? new StepFailed('Could not reach Discord.', retryable: true)
                : new StepFailed('Discord did not answer in time. It is not asked again unasked, since it may have done it already.');
        }

        if ($response->successful()) {
            $body = $response->json();

            return is_array($body) ? $body : [];
        }

        $said = $response->json('message');
        $said = is_string($said) ? $said : "nothing it could be read by ({$response->status()}).";

        throw match (true) {
            $response->status() === 401 => new StepFailed('Discord refused the bot token.'),
            $response->status() === 403 => new StepFailed("Discord says the bot may not: {$said} It needs the permission in that channel or server, and a role above the one it gives."),
            $response->status() === 404 => new StepFailed("Discord has no such channel, message or person, or the bot can't see it: {$said}"),
            $response->status() === 429 => new StepFailed('Discord asked to slow down.', retryable: true, retryAfter: (int) ceil((float) ($response->json('retry_after') ?? $response->header('Retry-After') ?: 5))),
            default => new StepFailed("Discord said: {$said}", retryable: $response->serverError() && ! $sends),
        };
    }
}
