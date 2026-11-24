<?php

namespace App\Support\Workflow\Running;

use App\Jobs\RunWorkflowStep;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Engine: what waits on what -- a chat's runs one after another, runs held
 * while their trigger's "at once" has no room, and a "For each" step woken
 * by (or stopping) the runs it started.
 */
trait TakesTurns
{
    /**
     * A chat's runs that have not ended, the held ones too.
     *
     * @return Builder<WorkflowRun>
     */
    private static function keyed(int $workflowId, string $key): Builder
    {
        return WorkflowRun::where('workflow_id', $workflowId)
            ->where('run_key', $key)
            ->whereIn('status', [RunStatus::Queued->value, RunStatus::Running->value, RunStatus::Waiting->value]);
    }

    /**
     * The next run held for a chat, let go once none ahead of it is going --
     * and, when its trigger lets only so many go at once, once there's room.
     */
    public static function release(int $workflowId, string $key): void
    {
        DB::transaction(function () use ($workflowId, $key) {
            $runs = self::keyed($workflowId, $key)->orderBy('id')->get();
            $next = $runs->first(fn (WorkflowRun $run) => self::isHeld($run));

            if ($next === null || $runs->contains(fn (WorkflowRun $run) => $run->id < $next->id && ! self::isHeld($run))) {
                return;
            }

            $most = $next->caller_node_run_id === null ? self::mostAtOnce(self::nodeOf($next, $next->trigger_node_id)) : null;

            if ($most !== null) {
                self::lockWorkflow($workflowId);

                if (self::going($workflowId)->count() >= $most) {
                    return;
                }
            }

            $next = self::lock($next->id);

            if (self::isHeld($next)) {
                self::queue($next, $next->trigger_node_id);
                self::settle($next);
            }
        });
    }

    /**
     * Runs held only for room let go, oldest first, while their trigger's
     * "at once" has room: one has ended, or the sweep came by. A chat's run
     * with one ahead of it still waits for that one (release).
     */
    public static function releaseTurns(int $workflowId): void
    {
        DB::transaction(function () use ($workflowId) {
            self::lockWorkflow($workflowId);

            $held = WorkflowRun::where('workflow_id', $workflowId)
                ->whereNull('caller_node_run_id')
                ->where('status', RunStatus::Queued->value)
                ->orderBy('id')
                ->get()
                ->filter(fn (WorkflowRun $run) => self::isHeld($run));

            if ($held->isEmpty()) {
                return;
            }

            $going = self::going($workflowId)->count();

            foreach ($held as $run) {
                $most = self::mostAtOnce(self::nodeOf($run, $run->trigger_node_id));

                // Not held for room, or behind another of its chat
                if ($most === null || ($run->run_key !== null && self::keyed($workflowId, $run->run_key)->where('id', '<', $run->id)->exists())) {
                    continue;
                }

                // In the order they came: none jumps the queue
                if ($going >= $most) {
                    return;
                }

                $run = self::lock($run->id);

                if (self::isHeld($run)) {
                    self::queue($run, $run->trigger_node_id);
                    self::settle($run);
                    $going++;
                }
            }
        });
    }

    /**
     * A workflow's runs going now: started, or let go to start, and not
     * ended -- a run waiting on a delay or a person too. Not those held, and
     * not those a "For each" started.
     *
     * @return Builder<WorkflowRun>
     */
    private static function going(int $workflowId): Builder
    {
        return WorkflowRun::where('workflow_id', $workflowId)
            ->whereNull('caller_node_run_id')
            ->whereIn('status', [RunStatus::Queued->value, RunStatus::Running->value, RunStatus::Waiting->value])
            ->where(fn (Builder $runs) => $runs->where('status', '!=', RunStatus::Queued->value)
                ->orWhereDoesntHave('steps', fn (Builder $steps) => $steps
                    ->whereColumn('workflow_node_runs.node_id', 'workflow_runs.trigger_node_id')
                    ->where('status', NodeStatus::Pending->value)));
    }

    /**
     * How many runs a trigger lets go at once; null when it doesn't say.
     *
     * @param  array<string, mixed>  $trigger
     */
    private static function mostAtOnce(array $trigger): ?int
    {
        $most = $trigger['atOnce'] ?? null;

        return is_int($most) && $most > 0 ? $most : null;
    }

    /**
     * Holds the workflow while its runs are counted, so two starting at
     * once can't both take the last place.
     */
    private static function lockWorkflow(int $workflowId): void
    {
        Workflow::whereKey($workflowId)->lockForUpdate()->first(['id']);
    }

    /**
     * Held: queued, its trigger not yet queued -- waiting its turn, behind
     * another of its chat or for room among the runs going at once.
     */
    public static function isHeld(WorkflowRun $run): bool
    {
        return $run->status === RunStatus::Queued
            && $run->steps()->where('node_id', $run->trigger_node_id)->where('status', NodeStatus::Pending->value)->exists();
    }

    /**
     * A "For each" step waiting on the runs it started: one has ended, so it
     * counts them again, starting more or gathering what they gave.
     */
    public static function wakeCaller(int $nodeRunId): void
    {
        DB::transaction(function () use ($nodeRunId) {
            $step = WorkflowNodeRun::find($nodeRunId);

            if ($step === null) {
                return;
            }

            self::lock($step->workflow_run_id);
            $step->refresh();

            if ($step->status === NodeStatus::Waiting && $step->waiting_for === 'children') {
                self::move($step, NodeStatus::Queued);
                RunWorkflowStep::dispatch($step->id);
            }
        });
    }

    /**
     * Stop the runs a run's "For each" steps started, once it has stopped.
     */
    private static function stopChildren(int $runId): void
    {
        WorkflowRun::whereIn('caller_node_run_id', WorkflowNodeRun::where('workflow_run_id', $runId)->select('id'))
            ->whereIn('status', [RunStatus::Queued->value, RunStatus::Running->value, RunStatus::Waiting->value])
            ->pluck('id')
            ->each(fn (int $id) => DB::transaction(fn () => self::end(self::lock($id), RunStatus::Cancelled, 'caller_stopped', 'The run that started it stopped.')));
    }
}
