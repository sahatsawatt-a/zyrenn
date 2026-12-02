<?php

namespace App\Support\Planner;

use App\Models\Project;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Audit\Audit;
use App\Support\Workflow\Listeners;

/**
 * The project's workflow that puts its planned posts out (#198), made for
 * it the first time someone who can change the project opens the Planner or
 * publishes a post and there is none: "A planned post is due", then "Publish
 * the post" -- each platform's account the project's own, where it has one
 * -- published and switched on. Both steps are kept: they can be set up but
 * never taken away, and anything may be added before, between or after.
 *
 * A project with any workflow that starts on a planned post has one, made
 * here or by hand, switched on or off; this makes no second.
 */
final class PlannerWorkflow
{
    public const TITLE = 'Publish planned posts';

    /** The project's workflow that starts on a planned post, if it has one. */
    public static function of(Project $project): ?Workflow
    {
        return Workflow::where('project_id', $project->id)
            ->orderBy('id')
            ->get()
            ->first(fn (Workflow $workflow) => self::startsOnAPost($workflow));
    }

    /** The project's, made now when it has none. */
    public static function ensure(Project $project, User $by): Workflow
    {
        return self::of($project) ?? self::make($project, $by);
    }

    public static function make(Project $project, User $by): Workflow
    {
        $config = [];

        // The project's own account on each platform, its first where it has several
        foreach (Platforms::keys() as $platform) {
            $config[$platform] = (string) $project->connections()->where('service', $platform)->orderBy('id')->value('ref_id');
        }

        $workflow = (new Workflow)->ownedBy($project, $by);
        $workflow->title = self::TITLE;
        $workflow->definition = [
            'nodes' => [
                ['id' => 'due', 'key' => 'due', 'type' => 'trigger.post', 'position' => ['x' => 0, 'y' => 0], 'config' => [], 'kept' => true],
                ['id' => 'publish', 'key' => 'publish', 'type' => 'planner.publish', 'position' => ['x' => 320, 'y' => 0], 'config' => array_filter($config), 'kept' => true],
            ],
            'edges' => [
                ['id' => 'due.out.publish', 'source' => 'due', 'sourceHandle' => 'out', 'target' => 'publish'],
            ],
        ];
        $workflow->save();
        Audit::record($workflow, 'workflow.created', $by, ['by' => 'planner']);

        $version = $workflow->freeze(WorkflowVersion::PUBLISHED, $by);
        $workflow->forceFill(['published_version_id' => $version->id, 'enabled' => true])->save();
        Listeners::rebuild($workflow);

        return $workflow;
    }

    /**
     * Which platforms it has an account for, as the Planner shows it.
     *
     * @return array{ref_id: string, title: string, enabled: bool, accounts: array<string, string|null>}|null
     */
    public static function described(Project $project): ?array
    {
        $workflow = self::of($project);

        if ($workflow === null) {
            return null;
        }

        /** @var list<array<string, mixed>> $nodes */
        $nodes = $workflow->publishedVersion?->definition['nodes'] ?? $workflow->definition['nodes'] ?? [];
        $publish = collect($nodes)->firstWhere('type', 'planner.publish');
        $accounts = [];

        foreach (Platforms::keys() as $platform) {
            $ref = (string) ($publish['config'][$platform] ?? '');
            $accounts[$platform] = $ref === '' ? null : $project->connections()->where('ref_id', $ref)->value('name');
        }

        return [
            'ref_id' => $workflow->ref_id,
            'title' => $workflow->title,
            'enabled' => (bool) $workflow->enabled,
            // Only when it publishes by "Publish the post": one made by hand says nothing of its accounts
            'accounts' => $publish === null ? [] : $accounts,
        ];
    }

    private static function startsOnAPost(Workflow $workflow): bool
    {
        /** @var list<array<string, mixed>> $nodes */
        $nodes = $workflow->definition['nodes'] ?? [];

        return array_any($nodes, fn (array $node) => $node['type'] === 'trigger.post');
    }
}
