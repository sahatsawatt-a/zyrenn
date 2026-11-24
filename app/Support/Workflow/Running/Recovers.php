<?php

namespace App\Support\Workflow\Running;

use App\Jobs\RunWorkflowStep;
use App\Models\Workflow\WorkflowDelivery;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\Alerts;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunLimits;
use App\Support\Workflow\RunStatus;
use Illuminate\Support\Facades\DB;

/**
 * Engine: the minute sweep (workflows:recover) that puts right what a dead
 * worker, a lost job or a run gone on too long left behind.
 */
trait Recovers
{
    /**
     * Put right what a dead worker or a lost job left behind -- run every
     * minute by the scheduler (workflows:recover):
     *
     *  - a step held past its lease: its worker is gone. It is handed to
     *    another, up to MAX_ATTEMPTS tries in all, then failed;
     *  - a wait past its time that nobody woke: woken;
     *  - a run left open with nothing left to do: settled.
     *
     * @return array{requeued: int, asked: int, failed: int, woken: int, settled: int, stuck: int, overtime: int}
     */
    public static function recover(): array
    {
        $done = ['requeued' => 0, 'asked' => 0, 'failed' => 0, 'woken' => 0, 'settled' => 0, 'stuck' => 0, 'overtime' => 0];

        WorkflowNodeRun::where('status', NodeStatus::Running->value)
            ->where('lease_until', '<', now())
            ->pluck('id')
            ->each(function (int $id) use (&$done) {
                DB::transaction(function () use ($id, &$done) {
                    $step = WorkflowNodeRun::findOrFail($id);
                    $run = self::lock($step->workflow_run_id);
                    $step->refresh();

                    if ($step->status !== NodeStatus::Running || ! $step->lease_until?->isPast()) {
                        return;
                    }

                    $node = self::nodeOf($run, $step->node_id);
                    $unsure = self::repeatable($node) ? 'retry' : ($node['config']['unsure'] ?? 'ask');

                    // Whatever it was sending when its worker died may have gone out
                    WorkflowDelivery::where('workflow_node_run_id', $step->id)->where('status', 'sending')->update(['status' => 'unknown', 'updated_at' => now()]);

                    if ($run->status->isFinal()) {
                        self::move($step, NodeStatus::Cancelled, ['finished_at' => now(), 'lease_until' => null]);
                    } elseif ($unsure === 'ask') {
                        self::move($step, NodeStatus::Waiting, [
                            'waiting_for' => 'resend',
                            'resume_at' => null,
                            'wait' => ['message' => "“{$node['label']}” may not have gone out: its worker stopped partway through. Send it again?"],
                            'lease_until' => null,
                        ]);
                        Alerts::asks($step);
                        self::settle($run);
                        $done['asked']++;
                    } elseif ($unsure === 'never') {
                        self::fail($run, $step, $node, 'Its worker stopped partway, so it may not have gone out; it is not sent again unasked.', false, null);
                        $done['failed']++;
                    } elseif ($step->attempt < max(self::MAX_ATTEMPTS, self::triesOf($node))) {
                        // A worker dying is not the step failing: "don't try again" doesn't stop this
                        self::move($step, NodeStatus::Queued, ['lease_until' => null]);
                        RunWorkflowStep::dispatch($step->id);
                        $done['requeued']++;
                    } else {
                        self::fail($run, $step, $node, 'Its worker stopped before it finished, '.$step->attempt.' times.', false, null);
                        $done['failed']++;
                    }
                });
            });

        WorkflowNodeRun::whereIn('status', [NodeStatus::Waiting->value, NodeStatus::RetryWait->value])
            ->where('resume_at', '<', now()->subMinutes(2))
            ->pluck('id')
            ->each(function (int $id) use (&$done) {
                RunWorkflowStep::dispatch($id);
                $done['woken']++;
            });

        WorkflowRun::whereIn('status', [RunStatus::Queued->value, RunStatus::Running->value, RunStatus::Waiting->value])
            ->where('updated_at', '<', now()->subMinutes(5))
            ->whereDoesntHave('steps', fn ($steps) => $steps->whereNotIn('status', [
                NodeStatus::Succeeded->value, NodeStatus::Failed->value, NodeStatus::Skipped->value, NodeStatus::Cancelled->value,
            ]))
            ->pluck('id')
            ->each(function (int $id) use (&$done) {
                DB::transaction(fn () => self::settle(self::lock($id)));
                $done['settled']++;
            });

        // A chat's held runs whose turn never came -- the run ahead deleted, say
        WorkflowRun::where('status', RunStatus::Queued->value)
            ->whereNotNull('run_key')
            ->where('created_at', '<', now()->subMinute())
            ->select(['workflow_id', 'run_key'])->distinct()->get()
            ->each(fn (WorkflowRun $held) => self::release($held->workflow_id, (string) $held->run_key));

        // And runs held for room that never came -- one going was deleted, say
        WorkflowRun::where('status', RunStatus::Queued->value)
            ->whereNull('caller_node_run_id')
            ->where('created_at', '<', now()->subMinute())
            ->distinct()->pluck('workflow_id')
            ->each(fn (int $workflowId) => self::releaseTurns($workflowId));

        // Runs gone on past the minutes their workflow gives them, waiting on something or not:
        // only those whose workflow sets minutes, while no admin sets them for everyone
        WorkflowRun::whereIn('status', [RunStatus::Running->value, RunStatus::Waiting->value])
            ->whereNotNull('started_at')
            ->where('started_at', '<', now()->subMinutes(RunLimits::FLOOR['minutes']))
            ->when(RunLimits::most()['minutes'] === null, fn ($runs) => $runs->whereHas(
                'version', fn ($version) => $version->whereNotNull('definition->settings->limits->minutes'),
            ))
            ->pluck('id')
            ->each(function (int $id) use (&$done) {
                DB::transaction(function () use ($id, &$done) {
                    $run = self::lock($id);
                    $minutes = RunLimits::ofRun($run)['minutes'];

                    if ($run->status->isFinal() || $minutes === null || ! $run->started_at?->copy()->addMinutes($minutes)->isPast()) {
                        return;
                    }

                    self::end($run, RunStatus::Failed, 'budget_exceeded', self::overtime($minutes));
                    $done['overtime']++;
                });
            });

        // Steps no worker has taken for a while: someone is told
        $done['stuck'] = Alerts::stuck();

        return $done;
    }
}
