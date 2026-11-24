<?php

namespace App\Support\Workflow;

use App\Events\WorkflowRunChanged;
use App\Jobs\RunWorkflowStep;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Live\Live;
use App\Support\Workflow\Running\ClaimsSteps;
use App\Support\Workflow\Running\FinishesSteps;
use App\Support\Workflow\Running\Recovers;
use App\Support\Workflow\Running\RunsAgain;
use App\Support\Workflow\Running\Settles;
use App\Support\Workflow\Running\TakesTurns;
use App\Support\Workflow\Steps\StepFailed;
use DomainException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;
use Throwable;

/**
 * Runs workflows: the one place a run or a step changes status.
 *
 * The database is what is true. Every change to a run -- a step claimed, a
 * step done, what can run next -- happens in a transaction that first locks
 * the run's row, so two steps finishing at once can neither both start the
 * step after them nor both miss it. A step is handed to a worker by a job
 * written in that same transaction (the queue is a table of the same
 * database), so a step is never marked queued without its job, nor the
 * other way round. A job that comes twice finds its step no longer queued
 * and does nothing.
 *
 * A step runs when every step before it has finished: it runs if at least
 * one of the ways into it was taken, and is skipped if none was -- an If's
 * other way, or steps that were themselves skipped.
 *
 * Here are a run's start and the moves every part makes; the rest is in
 * Running/: a step taken by a worker (ClaimsSteps), what came of it
 * (FinishesSteps), what follows from where the steps stand (Settles), runs
 * waiting on others (TakesTurns), runs started from another (RunsAgain), and
 * the minute sweep (Recovers).
 *
 * @phpstan-import-type Shape from Definition
 * @phpstan-import-type Node from Definition
 */
final class Engine
{
    use ClaimsSteps;
    use FinishesSteps;
    use Recovers;
    use RunsAgain;
    use Settles;
    use TakesTurns;

    /** The run whose step is working right now, for what that step sets off. */
    public static ?WorkflowRun $stepping = null;

    /** The most steps one run may begin, unless its workflow says (RunLimits). */
    public const MAX_STEPS = 1000;

    /** The most a step may give out, as JSON, unless its workflow says (RunLimits). */
    public const MAX_OUTPUT_BYTES = 256 * 1024;

    /** How long a worker may hold a step before it is presumed gone. */
    public const LEASE_SECONDS = 180;

    /** How many times a step is tried: handed to another worker, or tried again later. */
    public const MAX_ATTEMPTS = 3;

    /** What a ready step waits for while as many of its run's steps go as the run lets at once (#163). */
    public const TURN = 'turn';

    /** How many runs deep one run may start another (a workflow answering its own message), unless its workflow says (RunLimits). */
    public const MAX_DEPTH = 5;

    /** What starts a run of one step alone (#159), as a run's trigger says. */
    public const ALONE = 'step';

    /** @var array<int, true> runs changed in the transaction under way, to be told of once it commits */
    private static array $changed = [];

    /**
     * Start a run of a frozen version, from one of its triggers.
     *
     * @throws InvalidArgumentException when it has no trigger to start from
     */
    public static function start(
        Workflow $workflow,
        WorkflowVersion $version,
        ?User $by,
        string $trigger = 'manual',
        ?string $triggerNodeId = null,
        mixed $triggerData = null,
        ?WorkflowRun $origin = null,
        // The "For each" step it answers to, and which item it was started for
        ?WorkflowNodeRun $caller = null,
        ?int $callerIndex = null,
    ): WorkflowRun {
        /** @var Shape $definition */
        $definition = $version->definition;
        $start = collect($definition['nodes'])->first(fn (array $node) => $triggerNodeId !== null
            ? $node['id'] === $triggerNodeId
            : $node['type'] === 'trigger.'.$trigger);

        if ($start === null) {
            throw new InvalidArgumentException('This workflow has nothing to start it this way.');
        }

        // Runs for one chat may be kept in order, or only the latest let run
        $perChat = $start['config']['per_chat'] ?? 'each';
        $chat = is_array($triggerData) ? ($triggerData['chat']['id'] ?? $triggerData['room']['ref'] ?? null) : null;
        $key = $perChat !== 'each' && is_scalar($chat) && $chat !== '' ? mb_substr("{$start['id']}:{$chat}", 0, 191) : null;

        // At most so many at once: one more waits its turn. Not a "For each"'s, which its caller waits on
        $most = $caller === null ? self::mostAtOnce($start) : null;

        return DB::transaction(function () use ($workflow, $version, $by, $trigger, $start, $triggerData, $definition, $origin, $caller, $callerIndex, $perChat, $key, $most) {
            // A newer message for the chat: the runs still going for it stop
            if ($key !== null && $perChat === 'latest') {
                self::keyed($workflow->id, $key)->pluck('id')->each(fn (int $id) => self::end(
                    self::lock($id), RunStatus::Cancelled, 'superseded', 'A newer message came for this chat.',
                ));
            }

            // Another for the chat still going: this one waits its turn, its trigger not yet queued
            $held = $key !== null && $perChat === 'one' && self::keyed($workflow->id, $key)->exists();

            // As many going as it lets go at once: this one waits for one to end
            if ($most !== null) {
                self::lockWorkflow($workflow->id);
                $held = $held || self::going($workflow->id)->count() >= $most;
            }

            $run = WorkflowRun::create([
                'workflow_id' => $workflow->id,
                'workflow_version_id' => $version->id,
                'status' => RunStatus::Queued,
                'trigger' => $trigger,
                'trigger_node_id' => $start['id'],
                'run_key' => $key,
                'trigger_data' => $triggerData,
                'started_by' => $by?->id,
                'origin_run_id' => $origin?->id,
                'caller_node_run_id' => $caller?->id,
                'caller_index' => $callerIndex,
                'depth' => $origin === null ? 0 : $origin->depth + 1,
                'max_executed_steps' => RunLimits::of($definition)['steps'],
            ]);

            $now = now();
            WorkflowNodeRun::insert(array_map(fn (array $node) => [
                'workflow_run_id' => $run->id,
                'node_id' => $node['id'],
                'node_key' => $node['key'],
                'node_type' => $node['type'],
                'node_version' => $node['nodeVersion'],
                'status' => NodeStatus::Pending->value,
                'created_at' => $now,
                'updated_at' => $now,
            ], $definition['nodes']));

            if ($held) {
                return $run;
            }

            self::queue($run, $start['id']);
            // Any other trigger, and what only it leads to, is skipped
            self::settle($run);

            return $run;
        });
    }

    /**
     * Run one queued step: claim it, do its work, and record what came of
     * it. Called by its job; a step that is no longer queued is left alone.
     */
    public static function runStep(int $nodeRunId): void
    {
        $claimed = self::claim($nodeRunId);

        if ($claimed === null) {
            return;
        }

        [$run, $nodeRun, $node, $context] = $claimed;

        try {
            self::$stepping = $run;

            try {
                $result = self::stepFor($node)->run($context);
            } finally {
                self::$stepping = null;
            }

            $size = strlen((string) json_encode($result->output));
            $kb = RunLimits::ofRun($run)['kb'];

            if ($size > $kb * 1024) {
                throw new StepFailed('It gave out '.number_format($size / 1024).' KB; a step of this workflow can give out at most '.$kb.' KB (its Limits).');
            }

            if (! $result->waits() && ! in_array($result->handle, NodeTypes::outputsOf($node), true)) {
                throw new StepFailed("It chose a way out it doesn't have: {$result->handle}.");
            }

            self::succeed($run, $nodeRun, $result, $context);
        } catch (StepFailed $e) {
            self::fail($run, $nodeRun, $node, $e->getMessage(), $e->retryable, $context, $e->retryAfter);
        } catch (ValidationException $e) {
            // Refused by the app, saying why -- a note block the app being
            // served would drop (#65), say: its words are the step's
            self::fail($run, $nodeRun, $node, $e->getMessage(), false, $context);
        } catch (Throwable $e) {
            report($e);
            self::fail($run, $nodeRun, $node, 'Something went wrong inside this step.', false, $context);
        }
    }

    /**
     * A step whose job gave up without finishing it. When the job that gave
     * up was the one running it ($mine: it ran out of time), the step failed.
     * When it was a second copy turned away, the step may be running
     * elsewhere: that is for the sweep (recover) to judge, once its hold lapses.
     */
    public static function abandon(int $nodeRunId, string $why, bool $mine = true): void
    {
        $nodeRun = WorkflowNodeRun::find($nodeRunId);

        if ($nodeRun === null || $nodeRun->status->isFinal()) {
            return;
        }

        if (! $mine) {
            // Never taken, and its job is gone: it gets a new one
            if ($nodeRun->status === NodeStatus::Queued) {
                RunWorkflowStep::dispatch($nodeRun->id);
            }

            // Running elsewhere, or waiting: the sweep decides (recover)
            return;
        }

        self::fail($nodeRun->run, $nodeRun, self::nodeOf($nodeRun->run, $nodeRun->node_id), $why, false, null);
    }

    /**
     * Someone's answer to a step asking for approval: it carries on, that way.
     *
     * @throws DomainException when that step is not waiting for an answer
     */
    public static function answer(WorkflowNodeRun $step, bool $approved, User $by, ?string $note = null): void
    {
        DB::transaction(function () use ($step, $approved, $by, $note) {
            self::lock($step->workflow_run_id);
            $step->refresh();

            if ($step->status !== NodeStatus::Waiting || ! in_array($step->waiting_for, ['approval', 'resend'], true)) {
                throw new DomainException('This step is not waiting for an answer.');
            }

            // Not to be sent again: it ends there
            if ($step->waiting_for === 'resend' && ! $approved) {
                $run = $step->run;
                self::fail($run, $step, self::nodeOf($run, $step->node_id), "Not sent again: {$by->name} said so.", false, null);

                return;
            }

            self::move($step, NodeStatus::Queued, [
                'resume_at' => null,
                'wait' => [...($step->wait ?? []), 'answer' => [
                    'approved' => $approved,
                    'by' => $by->name,
                    'note' => $note,
                    'at' => now()->toIso8601String(),
                ]],
            ]);

            RunWorkflowStep::dispatch($step->id);
        });
    }

    /**
     * Stop a run: what has not begun never will. A step already running
     * finishes, and nothing comes after it.
     */
    public static function cancel(WorkflowRun $run, User $by): void
    {
        DB::transaction(function () use ($run, $by) {
            $run = self::lock($run->id);

            self::end($run, RunStatus::Cancelled, 'cancelled', "Cancelled by {$by->name}.");
        });
    }

    /**
     * A step of the run's version, as defined.
     *
     * @return Node
     */
    private static function nodeOf(WorkflowRun $run, string $nodeId): array
    {
        /** @var Shape $definition */
        $definition = $run->version->definition;

        return collect($definition['nodes'])->firstWhere('id', $nodeId)
            ?? throw new \LogicException("The run's version has no step {$nodeId}.");
    }

    /**
     * Tell whoever has the workflow open that a run moved on -- once what
     * moved it is saved, and once however many steps moved with it.
     */
    private static function changed(int $runId): void
    {
        if (isset(self::$changed[$runId])) {
            return;
        }

        self::$changed[$runId] = true;

        DB::afterCommit(function () use ($runId) {
            unset(self::$changed[$runId]);
            $run = WorkflowRun::with('workflow:id,ref_id')->find($runId);

            if ($run !== null) {
                Live::tellEveryone(new WorkflowRunChanged($run));
            }
        });

        // Nothing was saved, so there is nothing to tell -- and the next change is told afresh
        DB::afterRollBack(function () use ($runId) {
            unset(self::$changed[$runId]);
        });
    }

    private static function lock(int $runId): WorkflowRun
    {
        return WorkflowRun::whereKey($runId)->lockForUpdate()->firstOrFail();
    }

    /**
     * @param  array<string, mixed>  $with
     */
    private static function move(WorkflowNodeRun $step, NodeStatus $to, array $with = []): void
    {
        if (! $step->status->canBecome($to)) {
            throw new \LogicException("A step can't go from {$step->status->value} to {$to->value}.");
        }

        // When it began waiting for a worker, so how long it waited can be told
        if ($to === NodeStatus::Queued && ! array_key_exists('queued_at', $with)) {
            $with['queued_at'] = now();
        }

        $step->forceFill(['status' => $to, ...$with])->save();
        self::changed($step->workflow_run_id);
    }

    /**
     * @param  array<string, mixed>  $with
     */
    private static function moveRun(WorkflowRun $run, RunStatus $to, array $with = []): void
    {
        if (! $run->status->canBecome($to)) {
            throw new \LogicException("A run can't go from {$run->status->value} to {$to->value}.");
        }

        $run->forceFill(['status' => $to, ...$with]);
        self::changed($run->id);
    }
}
