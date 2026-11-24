<?php

namespace App\Support\Workflow\Running;

use App\Jobs\RunWorkflowStep;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\Alerts;
use App\Support\Workflow\Definition;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunLimits;
use App\Support\Workflow\RunStatus;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Engine: what follows from where a run's steps stand -- steps queued or
 * skipped, the run waiting, and the run ended with what waits on it told.
 *
 * @phpstan-import-type Shape from Definition
 */
trait Settles
{
    /**
     * Work out, under the run's lock, what follows from where its steps
     * stand: steps whose every way in has been decided are queued or
     * skipped, until nothing more changes; then, when nothing is left to
     * run, the run has succeeded.
     */
    private static function settle(WorkflowRun $run): void
    {
        if ($run->status->isFinal()) {
            return;
        }

        /** @var Shape $definition */
        $definition = $run->version->definition;
        /** @var Collection<string, WorkflowNodeRun> $steps */
        $steps = $run->steps()->get()->keyBy('node_id');
        $into = collect($definition['edges'])->groupBy('target');
        // A Merge that carries on with the first to arrive need not wait for the rest
        $first = collect($definition['nodes'])
            ->filter(fn (array $node) => $node['type'] === 'logic.merge' && ($node['config']['wait'] ?? 'all') === 'first')
            ->pluck('id')
            ->flip();
        // So many of its steps queued or running at once, when its workflow says: one more ready waits its turn
        $atOnce = RunLimits::ofRun($run)['at_once'];
        $going = $steps->filter(fn (WorkflowNodeRun $step) => in_array($step->status, [NodeStatus::Queued, NodeStatus::Running], true))->count();

        do {
            $changed = false;

            foreach ($steps as $id => $step) {
                if ($step->status !== NodeStatus::Pending) {
                    continue;
                }

                $edges = $into->get($id, collect());

                // A trigger the run didn't start from, or a step nothing leads to
                if ($edges->isEmpty()) {
                    self::move($step, NodeStatus::Skipped, ['finished_at' => now()]);
                    $changed = true;

                    continue;
                }

                $taken = false;
                $undecided = false;

                foreach ($edges as $edge) {
                    $parent = $steps->get($edge['source']);

                    if ($parent === null || in_array($parent->status, [NodeStatus::Failed, NodeStatus::Cancelled], true)) {
                        // The run is stopping; this step will be cancelled with it
                        $undecided = true;
                    } elseif ($parent->status === NodeStatus::Succeeded) {
                        $taken = $taken || $parent->handle === $edge['sourceHandle'];
                    } elseif ($parent->status !== NodeStatus::Skipped) {
                        $undecided = true;
                    }
                }

                if ($undecided && ! ($taken && $first->has($id))) {
                    continue;
                }

                if ($taken && $atOnce !== null && $going >= $atOnce) {
                    // Ready, and held: it goes when one going is done, settled again then
                    if ($step->waiting_for !== self::TURN) {
                        WorkflowNodeRun::whereKey($step->id)->update(['waiting_for' => self::TURN, 'updated_at' => now()]);
                        $step->waiting_for = self::TURN;
                        $step->syncOriginalAttribute('waiting_for');
                        self::changed($run->id);
                    }

                    continue;
                }

                if ($taken) {
                    self::queue($run, $id, $step);
                    $going++;
                } else {
                    self::move($step, NodeStatus::Skipped, ['finished_at' => now()]);
                }

                $changed = true;
            }
        } while ($changed);

        $open = $steps->reject(fn (WorkflowNodeRun $step) => $step->status->isFinal());

        if ($open->isEmpty()) {
            self::end($run, RunStatus::Succeeded);

            return;
        }

        // Nothing queued or running, so nothing to do but wait (the steps
        // still pending are behind a waiting one): the run waits too
        $onlyWaiting = ! $open->contains(fn (WorkflowNodeRun $step) => in_array($step->status, [NodeStatus::Queued, NodeStatus::Running], true));

        if ($onlyWaiting && $run->status === RunStatus::Running) {
            self::moveRun($run, RunStatus::Waiting);
            $run->save();
        } elseif (! $onlyWaiting && $run->status === RunStatus::Waiting) {
            self::moveRun($run, RunStatus::Running);
            $run->save();
        }
    }

    /**
     * Hand a pending step to a worker: marked queued, and its job written, together.
     */
    private static function queue(WorkflowRun $run, string $nodeId, ?WorkflowNodeRun $step = null): void
    {
        $step ??= $run->steps()->where('node_id', $nodeId)->firstOrFail();

        // (no longer waiting its turn, if it was: it is not carrying on after a wait)
        $moved = WorkflowNodeRun::whereKey($step->id)
            ->where('status', NodeStatus::Pending->value)
            ->update(['status' => NodeStatus::Queued->value, 'waiting_for' => null, 'queued_at' => now(), 'updated_at' => now()]);

        if ($moved === 1) {
            self::changed($run->id);
            $step->status = NodeStatus::Queued;
            $step->waiting_for = null;
            $step->syncOriginalAttributes(['status', 'waiting_for']);
            RunWorkflowStep::dispatch($step->id);
        }
    }

    /** Why a run that went on too long was stopped. */
    private static function overtime(int $minutes): string
    {
        $said = $minutes % 60 === 0 ? ($minutes / 60).' '.($minutes === 60 ? 'hour' : 'hours') : "{$minutes} ".($minutes === 1 ? 'minute' : 'minutes');

        return "The run went on longer than {$said}, the most it may: raise it under the workflow's Limits.";
    }

    /**
     * End a run, cancelling whatever of it has not started.
     */
    private static function end(WorkflowRun $run, RunStatus $status, ?string $reason = null, ?string $error = null): void
    {
        if ($run->status->isFinal()) {
            return;
        }

        self::moveRun($run, $status, [
            'reason' => $reason,
            'error' => $error === null ? null : mb_substr($error, 0, 2000),
            'finished_at' => now(),
            'started_at' => $run->started_at ?? now(),
        ]);
        $run->save();

        if ($status === RunStatus::Failed) {
            Alerts::failed($run);
        }

        // What waits on this one: the chat's next run, runs held for room, the
        // step that started it, and -- when it didn't succeed -- the runs it started
        $runId = $run->id;
        $workflowId = $run->workflow_id;
        $key = $run->run_key;
        $caller = $run->caller_node_run_id;
        DB::afterCommit(function () use ($runId, $workflowId, $key, $caller, $status) {
            if ($key !== null) {
                self::release($workflowId, $key);
            }

            if ($caller === null) {
                self::releaseTurns($workflowId);
            }

            if ($caller !== null) {
                self::wakeCaller($caller);
            }

            if ($status !== RunStatus::Succeeded) {
                self::stopChildren($runId);
            }
        });

        if ($status !== RunStatus::Succeeded) {
            $run->steps()
                ->whereIn('status', [NodeStatus::Pending->value, NodeStatus::Queued->value, NodeStatus::Waiting->value, NodeStatus::RetryWait->value])
                ->update(['status' => NodeStatus::Cancelled->value, 'finished_at' => now(), 'updated_at' => now()]);
        }
    }
}
