<?php

namespace App\Support\Ai;

use App\Models\Agent\Agent;
use App\Models\Chat\ChatMessage;
use App\Models\Chat\ChatRoom;
use App\Models\Connection;
use App\Models\Knowledge\KnowledgeBase;
use App\Models\Owner;
use App\Models\Project;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\OwnerUrl;
use Illuminate\Support\Facades\Cache;

/**
 * A model a host stops offering -- as OpenRouter took a free model away
 * overnight -- told of before something fails on it. Every hour each AI
 * connection in use is asked what it offers, and whatever asks it for a
 * model it no longer has is told of: an agent, a knowledge base, a chat
 * room, an "Ask AI" step of a workflow that is on, or the connection's own
 * usual model. Each once, in a room of its maker's own, "AI model alerts",
 * naming the free ones the host has now where the one gone was free; told
 * again only if it comes back and goes again.
 *
 * What each connection offers is kept, so the pages that show those things
 * can say so too without asking the host while a page waits (gone()).
 *
 * @phpstan-type Use array{connection: int, model: string, what: string, says: string, fix: string, to: User|null}
 */
final class ModelWatch
{
    public const ROOM_KEY = 'alerts:models';

    public const ROOM = 'AI model alerts';

    /** What a connection offers is kept this long: past the next hourly look. */
    private const KEPT_HOURS = 3;

    /** Free ones named in an alert, at most. */
    private const SUGGESTED = 3;

    /**
     * Ask each connection in use what it offers, and tell of whatever asks
     * one for a model it no longer has.
     *
     * @return int how many were told of
     */
    public static function run(): int
    {
        $told = 0;

        foreach (collect(self::uses())->groupBy('connection') as $id => $uses) {
            $connection = Connection::find($id);

            if ($connection === null || ! $connection->isAi()) {
                continue;
            }

            $catalog = self::ask($connection);

            // A host that can't be asked, or lists nothing, says nothing of what is gone
            if ($catalog === null) {
                continue;
            }

            /** @var Use $use */
            foreach ($uses as $use) {
                $told += self::check($connection, $catalog, $use) ? 1 : 0;
            }
        }

        return $told;
    }

    /**
     * Whether the connection no longer offers the model, by what it said at
     * the last look; null when that is not known. Never asks the host.
     */
    public static function gone(?Connection $connection, ?string $model): ?bool
    {
        if ($connection === null || ! filled($model)) {
            return null;
        }

        /** @var array{models: list<string>, free: list<string>|null}|null $catalog */
        $catalog = Cache::get(self::key($connection));

        return $catalog === null ? null : ! in_array($model, $catalog['models'], true);
    }

    /**
     * What the connection offers now, kept for gone(); null when it can't be
     * asked or lists nothing.
     *
     * @return array{models: list<string>, free: list<string>|null}|null
     */
    private static function ask(Connection $connection): ?array
    {
        try {
            $catalog = app(AiClient::class)->catalog($connection);
        } catch (AiFailed) {
            return null;
        }

        if ($catalog['models'] === []) {
            return null;
        }

        Cache::put(self::key($connection), $catalog, now()->addHours(self::KEPT_HOURS));

        return $catalog;
    }

    /**
     * One use: told of when its model is gone and that is news; forgotten
     * when it is offered again, so going again is news again.
     *
     * @param  array{models: list<string>, free: list<string>|null}  $catalog
     * @param  Use  $use
     */
    private static function check(Connection $connection, array $catalog, array $use): bool
    {
        $told = "ai:model-gone:{$use['what']}:{$connection->id}:".md5($use['model']);

        if (in_array($use['model'], $catalog['models'], true)) {
            Cache::forget($told);

            return false;
        }

        if ($use['to'] === null || ! Cache::add($told, true, now()->addDays(90))) {
            return false;
        }

        $text = "{$use['says']} asks “{$connection->name}” for {$use['model']}, which it no longer offers, so it fails until another is chosen: {$use['fix']}";
        $instead = self::instead($use['model'], $catalog);

        if ($instead !== []) {
            $text .= ' Free ones it has now: '.implode(', ', $instead).'.';
        }

        ChatRoom::personal($use['to'], self::ROOM_KEY, self::ROOM)->messages()->create([
            'role' => ChatMessage::WORKFLOW,
            'content' => $text,
            'meta' => ['name' => self::ROOM, 'alert' => 'model_gone', 'model' => $use['model'], 'connection' => $connection->ref_id],
        ]);

        return true;
    }

    /**
     * Free ones to take its place, where the one gone was free: those of the
     * same maker first.
     *
     * @param  array{models: list<string>, free: list<string>|null}  $catalog
     * @return list<string>
     */
    private static function instead(string $model, array $catalog): array
    {
        if (! str_ends_with($model, ':free') || $catalog['free'] === null) {
            return [];
        }

        $maker = strstr($model, '/', true);

        $same = array_filter($catalog['free'], fn (string $name) => $maker !== false && str_starts_with($name, "{$maker}/"));

        return array_slice([...$same, ...array_diff($catalog['free'], $same)], 0, self::SUGGESTED);
    }

    /**
     * Everything that names a model on a connection.
     *
     * @return list<Use>
     */
    private static function uses(): array
    {
        $uses = [];

        foreach (Agent::whereNotNull('connection_id')->whereNotNull('model')->where('model', '!=', '')->with(['user', 'project', 'creator'])->get() as $agent) {
            $uses[] = self::use($agent->connection_id, (string) $agent->model, "agent:{$agent->id}", "The agent “{$agent->name}”",
                'choose another model on its page, '.OwnerUrl::to($agent->owner(), 'agents.index').'.', $agent->owner(), $agent->creator);
        }

        foreach (KnowledgeBase::whereNotNull('connection_id')->whereNotNull('embed_model')->where('embed_model', '!=', '')->with(['user', 'project', 'creator'])->get() as $base) {
            $uses[] = self::use($base->connection_id, (string) $base->embed_model, "knowledge:{$base->id}", "The knowledge base “{$base->title}”",
                'choose another model for its embeddings on its page, '.OwnerUrl::to($base->owner(), 'knowledge.index').'.', $base->owner(), $base->creator);
        }

        foreach (ChatRoom::whereNotNull('ai_connection_id')->whereNotNull('model')->where('model', '!=', '')->with(['user', 'project', 'creator'])->get() as $room) {
            $owner = $room->user_id !== null ? $room->user : $room->project;
            $uses[] = self::use($room->ai_connection_id, (string) $room->model, "room:{$room->id}", "The chat “{$room->title}”",
                'choose another model in its settings, in Chat.', $owner, $room->creator);
        }

        foreach (Connection::query()->ai()->with(['user', 'project', 'creator'])->get() as $connection) {
            $usual = (string) $connection->setting('default_model');

            if ($usual !== '') {
                $uses[] = self::use($connection->id, $usual, "connection:{$connection->id}", "The connection “{$connection->name}”, for its usual model,",
                    'choose another usual model on its page, '.OwnerUrl::to($connection->owner(), 'connections.index').'.', $connection->owner(), $connection->creator);
            }
        }

        foreach (Workflow::where('enabled', true)->whereNotNull('published_version_id')->with(['publishedVersion', 'user', 'project', 'creator'])->get() as $workflow) {
            /** @var list<array<string, mixed>> $nodes */
            $nodes = $workflow->publishedVersion->definition['nodes'] ?? [];

            foreach ($nodes as $node) {
                $model = (string) ($node['config']['model'] ?? '');
                $ref = (string) ($node['config']['connection'] ?? '');

                // A model worked out as it runs can't be looked at beforehand
                if (($node['type'] ?? '') !== 'ai.chat' || $model === '' || $ref === '' || str_contains($model, '{{')) {
                    continue;
                }

                $connection = $workflow->owner()->connections()->where('ref_id', $ref)->value('id');

                if ($connection !== null) {
                    $label = (string) ($node['label'] ?? 'Ask AI');
                    $uses[] = self::use((int) $connection, $model, "step:{$workflow->id}:".($node['id'] ?? ''), "The step “{$label}” in the workflow “{$workflow->title}”",
                        'choose another model in it and publish it again, '.route('workflows.show', $workflow).'.', $workflow->owner(), $workflow->creator);
                }
            }
        }

        return $uses;
    }

    /**
     * @return Use
     */
    private static function use(int $connection, string $model, string $what, string $says, string $fix, ?Owner $owner, ?User $maker): array
    {
        return ['connection' => $connection, 'model' => $model, 'what' => $what, 'says' => $says, 'fix' => $fix, 'to' => self::recipient($owner, $maker)];
    }

    /**
     * Who hears of it: whose it is, or in a project, who made it while they
     * are still in it -- else one of its owners.
     */
    private static function recipient(?Owner $owner, ?User $maker): ?User
    {
        if ($owner instanceof User) {
            return $owner;
        }

        if (! $owner instanceof Project) {
            return null;
        }

        if ($maker !== null && $owner->roleOf($maker) !== null) {
            return $maker;
        }

        return $owner->members()->wherePivot('role', Project::OWNER)->orderBy('users.id')->first();
    }

    private static function key(Connection $connection): string
    {
        return "ai:catalog:{$connection->id}";
    }
}
