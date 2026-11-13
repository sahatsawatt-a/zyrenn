<?php

namespace App\Support\Workflow;

use App\Models\Workflow\WorkflowDelivery;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;

/**
 * A failed run tried again: from the start, or from the step that failed.
 * What it may do, and what it will do, said before it is done. The doing is
 * the engine's (Engine::again).
 *
 * The new run says which it is in its "trigger", and names the run it came
 * from as its origin. The old one is never written to. A run from the start
 * has every step do its work again. A retry keeps what its steps that were
 * done gave out, so they do nothing again, and starts at what was not done.
 *
 * @phpstan-import-type Node from Definition
 * @phpstan-import-type Shape from Definition
 */
final class Again
{
    /** The "trigger" of a run started again from the start, with the same trigger data. */
    public const FROM_START = 'rerun';

    /** The "trigger" of a run that kept what was done and starts at what failed. */
    public const FROM_FAILED = 'retry';

    /** What a client calls each. */
    private const HOW = [self::FROM_START => 'start', self::FROM_FAILED => 'failed'];

    /**
     * Whether a run is one of these, by what started it.
     */
    public static function is(WorkflowRun $run): bool
    {
        return isset(self::HOW[$run->trigger]);
    }

    /**
     * Whether this step of a run was kept from the run before, not done in it.
     * It keeps the times it had, which are from before the run began.
     */
    public static function kept(WorkflowRun $run, WorkflowNodeRun $step): bool
    {
        // A retry's, or a step run alone on what the steps before it last gave (#159)
        return in_array($run->trigger, [self::FROM_FAILED, Engine::ALONE], true)
            && $step->status->isFinal()
            && $step->finished_at !== null
            && $step->finished_at->lt($run->created_at);
    }

    /**
     * The run this one came from, and how. Its ref_id is null once that run
     * has been let go of (Retention); what was kept from it is still here.
     *
     * @return array{ref_id: string|null, how: string}|null
     */
    public static function from(WorkflowRun $run): ?array
    {
        return self::is($run) ? ['ref_id' => $run->origin?->ref_id, 'how' => self::HOW[$run->trigger]] : null;
    }

    /**
     * The runs tried again from this one, the latest first.
     *
     * @return list<array{ref_id: string, how: string, status: string}>
     */
    public static function tries(WorkflowRun $run): array
    {
        return array_values(self::of($run)
            ->latest('id')
            ->limit(5)
            ->get(['ref_id', 'trigger', 'status'])
            ->map(fn (WorkflowRun $try) => ['ref_id' => $try->ref_id, 'how' => self::HOW[$try->trigger], 'status' => $try->status->value])
            ->all());
    }

    /**
     * Why a run can't be tried again this way, in words to show; null when it can.
     */
    public static function refusal(WorkflowRun $run, bool $fromFailed): ?string
    {
        if ($run->status !== RunStatus::Failed) {
            return 'Only a run that failed can be run again this way.';
        }

        // Asked for whole: a page's list loads only a version's number
        $version = $run->version()->first();

        if ($version === null) {
            return 'The version it ran on is no longer kept, so it can\'t be run as it ran. Press Run to try the workflow as it is now.';
        }

        $steps = $run->steps()->get();

        // Its parallel way may still be sending: what comes of it isn't known yet
        if ($steps->contains(fn (WorkflowNodeRun $step) => $step->status === NodeStatus::Running)) {
            return 'One of its steps is still finishing. Try again in a moment.';
        }

        // Tried again, or the try tried again: each is this run going on
        $since = self::since($run);
        $going = $since->first(fn (WorkflowRun $try) => ! $try->status->isFinal());

        if ($going !== null) {
            return "It is being tried again already, as run {$going->ref_id}.";
        }

        if ($fromFailed) {
            if (! $steps->contains(fn (WorkflowNodeRun $step) => $step->status === NodeStatus::Failed)) {
                return 'No step of it failed, so there is no step to start from'.($run->error ? " ({$run->error})" : '').'. Run it again from the start instead.';
            }

            $right = $since->first(fn (WorkflowRun $try) => $try->status === RunStatus::Succeeded);

            if ($right !== null) {
                return "A try of this run already came right (run {$right->ref_id}), so a retry would do its steps a second time.";
            }
        }

        /** @var Shape $definition */
        $definition = $version->definition;
        $done = $fromFailed ? $steps->filter(fn (WorkflowNodeRun $step) => self::keeps($step))->pluck('node_id')->flip() : collect();
        $toRun = array_values(array_filter($definition['nodes'], fn (array $node) => ! $done->has($node['id'])));

        foreach ($toRun as $node) {
            $why = self::cantRun($node);

            if ($why !== null) {
                return "\"{$node['label']}\" can't run: {$why} It can't be run as it ran. Press Run to try the workflow as it is now.";
            }
        }

        $labels = array_column($toRun, 'label', 'id');

        foreach (References::problems($run->workflow, [...$definition, 'nodes' => $toRun]) as $problem) {
            if (isset($problem['node'], $labels[$problem['node']])) {
                return "\"{$labels[$problem['node']]}\" can't run as that version has it. {$problem['message']}";
            }
        }

        return null;
    }

    /**
     * What each way would do to this run, for whoever is about to choose:
     * why not, when not, and which steps it touches, by name.
     *
     * @return array{version: array{number: int, kind: string}|null, start: array{why: string|null, sends: list<string>}, failed: array{why: string|null, runs: list<string>, kept: list<string>, sent: list<string>, unsure: list<string>}}
     */
    public static function choices(WorkflowRun $run): array
    {
        $steps = $run->steps()->get();
        $version = $run->version()->first();
        /** @var array<string, Node> $nodes */
        $nodes = array_column($version->definition['nodes'] ?? [], null, 'id');
        $name = fn (WorkflowNodeRun $step) => $nodes[$step->node_id]['label'] ?? $step->node_key;
        $sends = fn (WorkflowNodeRun $step) => isset($nodes[$step->node_id]) && ! Engine::repeatable($nodes[$step->node_id]);
        $trigger = fn (WorkflowNodeRun $step) => $step->node_id === $run->trigger_node_id;
        // A send is on record once it was begun; whether it got there, only the service knows
        $tried = WorkflowDelivery::whereIn('workflow_node_run_id', $steps->pluck('id'))->pluck('workflow_node_run_id')->flip();

        $named = fn (callable $which) => array_values($steps->filter($which)->map($name)->all());

        return [
            'version' => $version === null ? null : ['number' => $version->number, 'kind' => $version->kind],
            'start' => [
                'why' => self::refusal($run, false),
                'sends' => $named(fn (WorkflowNodeRun $step) => in_array($step->status, [NodeStatus::Succeeded, NodeStatus::Failed], true) && $sends($step)),
            ],
            'failed' => [
                'why' => self::refusal($run, true),
                'runs' => $named(fn (WorkflowNodeRun $step) => $step->status === NodeStatus::Failed),
                // What did nothing has nothing to keep: only what went through its work
                'kept' => $named(fn (WorkflowNodeRun $step) => $step->status === NodeStatus::Succeeded && ! $trigger($step)),
                // Not one that failed and went on regardless: it is not known to have sent anything
                'sent' => $named(fn (WorkflowNodeRun $step) => $step->status === NodeStatus::Succeeded && $step->error === null && ($sends($step) || $tried->has($step->id))),
                'unsure' => $named(fn (WorkflowNodeRun $step) => $step->status === NodeStatus::Failed && $tried->has($step->id)),
            ],
        ];
    }

    /**
     * Whether a retry keeps this step as it was: it was done, or the run never
     * went its way. Whatever else it was, it hadn't finished its work.
     */
    public static function keeps(WorkflowNodeRun $step): bool
    {
        return in_array($step->status, [NodeStatus::Succeeded, NodeStatus::Skipped], true);
    }

    /**
     * The step whose key a send goes by: this one, or for a retry, the one it
     * takes up from, however many retries back. A send made under the failed
     * try and never heard of again is known by the service as the same send,
     * as it is for a try within one run (StepContext::sendKey).
     */
    public static function firstTry(WorkflowRun $run, WorkflowNodeRun $step): int
    {
        $first = $step->id;
        $at = $run;

        for ($back = 0; $back < 50 && $at->trigger === self::FROM_FAILED && $at->origin !== null; $back++) {
            $at = $at->origin;
            $first = $at->steps()->where('node_id', $step->node_id)->value('id') ?? $first;
        }

        return $first;
    }

    /**
     * Whether this app can run a step of a version as it was frozen.
     *
     * @param  Node  $node
     */
    private static function cantRun(array $node): ?string
    {
        $type = NodeTypes::get($node['type']);

        if ($type === null) {
            return "this app no longer has a step of the kind {$node['type']}.";
        }

        if ($node['nodeVersion'] > $type['version']) {
            return "its version {$node['nodeVersion']} is newer than this app runs ({$type['version']}).";
        }

        if ($node['nodeVersion'] < ($type['oldest'] ?? 1) && ! isset($type['kept'][$node['nodeVersion']])) {
            return "this app no longer runs its version {$node['nodeVersion']}.";
        }

        return null;
    }

    /**
     * Every run tried again from this one, and from those.
     *
     * @return Collection<int, WorkflowRun>
     */
    private static function since(WorkflowRun $run): Collection
    {
        $found = new Collection;
        $ids = [$run->id];

        for ($depth = 0; $depth < 50 && $ids !== []; $depth++) {
            $tries = WorkflowRun::whereIn('origin_run_id', $ids)->whereIn('trigger', array_keys(self::HOW))->get(['id', 'ref_id', 'status']);
            $found = $found->merge($tries);
            $ids = $tries->pluck('id')->all();
        }

        return $found;
    }

    /**
     * @return Builder<WorkflowRun>
     */
    private static function of(WorkflowRun $run): Builder
    {
        return WorkflowRun::where('origin_run_id', $run->id)->whereIn('trigger', array_keys(self::HOW));
    }
}
