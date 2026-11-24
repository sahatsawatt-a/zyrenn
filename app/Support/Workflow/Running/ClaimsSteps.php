<?php

namespace App\Support\Workflow\Running;

use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\Definition;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\RunLimits;
use App\Support\Workflow\RunScope;
use App\Support\Workflow\RunStatus;
use App\Support\Workflow\Steps\Step;
use App\Support\Workflow\Steps\StepContext;
use App\Support\Workflow\Steps\StepFailed;
use Illuminate\Support\Facades\DB;

/**
 * Engine: a queued step taken by a worker, within its run's limits, the
 * code that runs it, and what it may read of the steps before it.
 *
 * @phpstan-import-type Shape from Definition
 * @phpstan-import-type Node from Definition
 */
trait ClaimsSteps
{
    /**
     * Take a queued step for this worker, counting it against the run's
     * budget, and gather what it may read. Null when it isn't ours to run.
     *
     * @return array{WorkflowRun, WorkflowNodeRun, Node, StepContext}|null
     */
    private static function claim(int $nodeRunId): ?array
    {
        return DB::transaction(function () use ($nodeRunId) {
            $nodeRun = WorkflowNodeRun::find($nodeRunId);

            if ($nodeRun === null) {
                return null;
            }

            $run = self::lock($nodeRun->workflow_run_id);
            $nodeRun->refresh();

            // Its wait is over: it carries on
            // Due since its wait ended: a late pickup is time spent waiting for a worker
            if ($nodeRun->status === NodeStatus::Waiting && $nodeRun->resume_at?->lte(now()->addSecond())) {
                self::move($nodeRun, NodeStatus::Queued, ['queued_at' => $nodeRun->resume_at]);
            }

            // Its time to try again has come: a new try, counted as one
            if ($nodeRun->status === NodeStatus::RetryWait && $nodeRun->resume_at?->lte(now()->addSecond())) {
                self::move($nodeRun, NodeStatus::Queued, ['resume_at' => null, 'waiting_for' => null, 'queued_at' => $nodeRun->resume_at]);
            }

            if ($nodeRun->status !== NodeStatus::Queued) {
                return null;
            }

            // Carrying on after a wait is not a new step, nor a new try
            $resuming = $nodeRun->waiting_for !== null;

            if ($run->status->isFinal()) {
                self::move($nodeRun, NodeStatus::Cancelled, ['finished_at' => now()]);

                return null;
            }

            if (! $resuming && $run->executed_steps >= $run->max_executed_steps) {
                self::end($run, RunStatus::Failed, 'budget_exceeded', 'The run began '.$run->max_executed_steps.' '.($run->max_executed_steps === 1 ? 'step' : 'steps').", the most it may: raise it under the workflow's Limits.");

                return null;
            }

            // Gone on longer than its workflow gives a run, waits included
            $limits = RunLimits::ofRun($run);
            $minutes = $limits['minutes'];

            if ($minutes !== null && $run->started_at?->copy()->addMinutes($minutes)->isPast()) {
                self::end($run, RunStatus::Failed, 'budget_exceeded', self::overtime($minutes));

                return null;
            }

            // Its AI steps have used as many tokens as it may: nothing more begins (#162)
            $used = $limits['tokens'] === null || $resuming ? null : RunLimits::tokensUsed($run);

            if ($used !== null && $used['total'] >= $limits['tokens']) {
                self::end($run, RunStatus::Failed, 'budget_exceeded', 'Its AI steps used '.number_format($used['total']).' tokens; the run may use '.number_format($limits['tokens']).": raise it under the workflow's Limits.");

                return null;
            }

            if (! $resuming) {
                $run->executed_steps++;
            }

            if ($run->status !== RunStatus::Running) {
                self::moveRun($run, RunStatus::Running, ['started_at' => $run->started_at ?? now()]);
            }

            $run->save();

            self::move($nodeRun, NodeStatus::Running, [
                'attempt' => $resuming ? $nodeRun->attempt : $nodeRun->attempt + 1,
                'started_at' => $resuming ? $nodeRun->started_at : now(),
                'lease_until' => now()->addSeconds(self::LEASE_SECONDS),
            ]);

            /** @var Shape $definition */
            $definition = $run->version->definition;
            /** @var Node $node */
            $node = collect($definition['nodes'])->firstWhere('id', $nodeRun->node_id);

            return [$run, $nodeRun, $node, self::context($run, $nodeRun, $node, $definition, $resuming ? ($nodeRun->wait ?? []) : null)];
        });
    }

    /**
     * What a step may read: the trigger's output, what came in from the step
     * (or steps) just before it, and every step before it by key.
     *
     * @param  Node  $node
     * @param  Shape  $definition
     * @param  array<string, mixed>|null  $waited
     */
    private static function context(WorkflowRun $run, WorkflowNodeRun $nodeRun, array $node, array $definition, ?array $waited = null): StepContext
    {
        $steps = $run->steps()->get()->keyBy('node_id');
        $byId = array_column($definition['nodes'], null, 'id');
        $parents = collect($definition['edges'])->where('target', $node['id']);
        $before = self::ancestors($node['id'], $definition['edges']);

        $outputs = [];
        $skipped = [];

        foreach ($before as $id) {
            $step = $steps->get($id);
            $key = $byId[$id]['key'];

            if ($step?->status === NodeStatus::Succeeded) {
                $outputs[$key] = $step->output;
            } elseif ($step?->status === NodeStatus::Skipped) {
                $skipped[$key] = true;
            }
        }

        // Only the ways in that were taken
        $came = $parents
            ->filter(function (array $edge) use ($steps) {
                $parent = $steps->get($edge['source']);

                return $parent?->status === NodeStatus::Succeeded && $parent->handle === $edge['sourceHandle'];
            })
            ->pluck('source')
            ->unique()
            ->values();

        $input = match ($came->count()) {
            0 => null,
            1 => $steps->get($came[0])?->output,
            // From several at once: each by its key
            default => $came->mapWithKeys(fn (string $id) => [$byId[$id]['key'] => $steps->get($id)?->output])->all(),
        };

        $trigger = $steps->get($run->trigger_node_id);

        return new StepContext(
            $run,
            $nodeRun,
            $node,
            new RunScope($trigger?->status === NodeStatus::Succeeded ? $trigger->output : null, $input, $outputs, $skipped, Definition::envFor($run->version->definition, $run->version->kind)),
            $input,
            $waited,
        );
    }

    /**
     * @param  Node  $node
     */
    private static function stepFor(array $node): Step
    {
        // A run keeps the version of each step it was published with, so a
        // step changed in a way old runs must not see keeps its old code in
        // its kind's "kept" for as long as runs of it may still be waiting
        $type = NodeTypes::get($node['type']);
        $version = $node['nodeVersion'];
        $kept = $type['kept'][$version] ?? null;
        $class = $kept ?? $type['runs'] ?? null;

        if ($class === null || $type === null) {
            throw new StepFailed("This app can't run a step of the kind {$node['type']}.");
        }

        // Published by a newer app than this one -- one rolled back since
        if ($version > $type['version']) {
            throw new StepFailed("This step is of version {$version}, newer than this app runs ({$type['version']}). It runs once the app is updated again.");
        }

        if ($kept === null && $version < ($type['oldest'] ?? 1)) {
            throw new StepFailed("This step is of version {$version}, which this app no longer runs. Publish the workflow again to bring it up to date.");
        }

        return app($class);
    }

    /**
     * Every step before one, directly or not.
     *
     * @param  list<array{source: string, target: string}>  $edges
     * @return list<string>
     */
    private static function ancestors(string $id, array $edges): array
    {
        $found = [];
        $queue = [$id];

        while ($queue !== []) {
            $next = array_shift($queue);

            foreach ($edges as $edge) {
                if ($edge['target'] === $next && ! isset($found[$edge['source']])) {
                    $found[$edge['source']] = true;
                    $queue[] = $edge['source'];
                }
            }
        }

        return array_keys($found);
    }
}
