<?php

namespace App\Support\Workflow;

use App\Events\WorkflowRunChanged;
use App\Jobs\RunWorkflowStep;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowDelivery;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowRunLog;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Live\Live;
use App\Support\Workflow\Steps\Approval;
use App\Support\Workflow\Steps\Step;
use App\Support\Workflow\Steps\StepContext;
use App\Support\Workflow\Steps\StepFailed;
use App\Support\Workflow\Steps\StepResult;
use DomainException;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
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
 * @phpstan-import-type Shape from Definition
 * @phpstan-import-type Node from Definition
 */
final class Engine
{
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
     * A failed run tried again, as a run of its own on the same version, with
     * the same trigger data, by whoever asked. From the start every step does
     * its work again; from the failed step, what was done is kept as it was
     * and only what was not done runs. The old run isn't touched.
     *
     * It doesn't come in as a message would: it is no repeat of anything for
     * Ingest to turn away, stops no chat's other runs and waits behind none,
     * and answers to no "For each". It goes no deeper than the run it tries.
     *
     * @throws DomainException saying why not (Again::refusal)
     */
    public static function again(WorkflowRun $from, User $by, bool $fromFailed): WorkflowRun
    {
        return DB::transaction(function () use ($from, $by, $fromFailed) {
            $from = self::lock($from->id);
            $why = Again::refusal($from, $fromFailed);

            if ($why !== null) {
                throw new DomainException($why);
            }

            /** @var Shape $definition */
            $definition = $from->version->definition;

            $run = WorkflowRun::create([
                'workflow_id' => $from->workflow_id,
                'workflow_version_id' => $from->workflow_version_id,
                'status' => RunStatus::Queued,
                'trigger' => $fromFailed ? Again::FROM_FAILED : Again::FROM_START,
                'trigger_node_id' => $from->trigger_node_id,
                'trigger_data' => $from->trigger_data,
                'started_by' => $by->id,
                'origin_run_id' => $from->id,
                'depth' => $from->depth,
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

            if ($fromFailed) {
                self::keepDone($from, $run);
            }

            // A trigger that was done is kept; one that failed starts it, as any run
            self::queue($run, $from->trigger_node_id);
            self::settle($run);

            return $run;
        });
    }

    /** What starts a run of one step alone (#159), as a run's trigger says. */
    public const ALONE = 'step';

    /**
     * One step run alone (#159), as a test run of a version (the draft
     * frozen), on what the steps before it gave in run $from: each of those
     * that was done there is kept as it was, every other step is skipped from
     * the start, and only this one runs -- nothing after it. It acts for real,
     * as Run by hand does.
     *
     * Like again(), it doesn't come in as a message would: it waits behind no
     * other run and answers to no "For each".
     */
    public static function alone(Workflow $workflow, WorkflowVersion $version, WorkflowRun $from, string $nodeId, User $by): WorkflowRun
    {
        return DB::transaction(function () use ($workflow, $version, $from, $nodeId, $by) {
            /** @var Shape $definition */
            $definition = $version->definition;
            $nodes = collect($definition['nodes'])->keyBy('id');

            if (! $nodes->has($nodeId)) {
                throw new InvalidArgumentException('There is no such step in this workflow.');
            }

            // What leads to it, however far back
            $into = collect($definition['edges'])->groupBy('target');
            $before = [];
            $todo = [$nodeId];

            while ($todo !== []) {
                foreach ($into->get(array_pop($todo), collect()) as $edge) {
                    if (! isset($before[$edge['source']])) {
                        $before[$edge['source']] = true;
                        $todo[] = $edge['source'];
                    }
                }
            }

            // The trigger the run it reads from began at, if this version has it
            $trigger = $nodes->has((string) $from->trigger_node_id)
                ? $from->trigger_node_id
                : ($nodes->first(fn (array $node) => str_starts_with($node['type'], 'trigger.'))['id'] ?? $nodeId);

            $run = WorkflowRun::create([
                'workflow_id' => $workflow->id,
                'workflow_version_id' => $version->id,
                'status' => RunStatus::Queued,
                'trigger' => self::ALONE,
                'trigger_node_id' => $trigger,
                'trigger_data' => $from->trigger_data,
                'started_by' => $by->id,
                'origin_run_id' => $from->id,
                'depth' => 0,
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

            $old = $from->steps()->get()->keyBy('node_id');

            foreach ($run->steps()->get() as $step) {
                if ($step->node_id === $nodeId) {
                    continue;
                }

                $was = $old->get($step->node_id);

                if (isset($before[$step->node_id]) && $was !== null && Again::keeps($was)) {
                    $step->forceFill($was->only(['status', 'attempt', 'handle', 'input', 'output', 'error', 'queued_at', 'started_at', 'finished_at']))->save();
                } else {
                    $step->forceFill(['status' => NodeStatus::Skipped, 'finished_at' => $now])->save();
                }
            }

            self::queue($run, $nodeId);
            self::settle($run);

            return $run;
        });
    }

    /**
     * What a retry takes from the run before, as it was: each step that was
     * done, with what it gave and the way it went. Not a step's move, so not
     * by move(): it did not happen in this run.
     */
    private static function keepDone(WorkflowRun $from, WorkflowRun $run): void
    {
        $steps = $run->steps()->get()->keyBy('node_id');

        foreach ($from->steps()->get() as $old) {
            if (Again::keeps($old) && $steps->has($old->node_id)) {
                $steps->get($old->node_id)->forceFill([
                    ...$old->only(['status', 'attempt', 'handle', 'input', 'output', 'error', 'queued_at', 'started_at', 'finished_at']),
                ])->save();
            }
        }
    }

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

    private static function succeed(WorkflowRun $run, WorkflowNodeRun $nodeRun, StepResult $result, StepContext $context): void
    {
        DB::transaction(function () use ($run, $nodeRun, $result, $context) {
            $run = self::lock($run->id);
            $nodeRun->refresh();

            if ($nodeRun->status !== NodeStatus::Running) {
                return;
            }

            // It waits: woken by a job put off until its time, or by an answer
            if ($result->waits()) {
                self::move($nodeRun, NodeStatus::Waiting, [
                    'waiting_for' => $result->waitingFor,
                    'resume_at' => $result->resumeAt,
                    'wait' => $result->wait,
                    'input' => ['input' => $context->input, 'settings' => $context->settingsWorkedOut()],
                    'lease_until' => null,
                ]);

                if ($result->resumeAt !== null) {
                    RunWorkflowStep::dispatch($nodeRun->id)->delay($result->resumeAt);
                }

                self::settle($run);

                return;
            }

            self::move($nodeRun, NodeStatus::Succeeded, [
                'handle' => $result->handle,
                'input' => ['input' => $context->input, 'settings' => $context->settingsWorkedOut()],
                'output' => $result->output,
                'finished_at' => now(),
                'lease_until' => null,
            ]);

            self::settle($run);
        });
    }

    /**
     * How many times in all a step is tried when trouble is only for the
     * moment: as many as its builder said, or the usual.
     *
     * @param  Node  $node
     */
    private static function triesOf(array $node): int
    {
        return isset($node['retries']) ? $node['retries'] + 1 : self::MAX_ATTEMPTS;
    }

    /**
     * Whether a step is set to take its error path, and something is joined to it.
     *
     * @param  Node  $node
     */
    private static function hasErrorPath(WorkflowRun $run, array $node): bool
    {
        if ($node['onError'] !== 'branch') {
            return false;
        }

        /** @var Shape $definition */
        $definition = $run->version->definition;

        return array_any($definition['edges'], fn (array $edge) => $edge['source'] === $node['id'] && $edge['sourceHandle'] === NodeTypes::ERROR);
    }

    /**
     * A step that failed. One with an error path goes down it. One set to
     * carry on gives out what went wrong and the run goes on down its first
     * way out. Otherwise the run stops.
     *
     * @param  Node  $node
     */
    private static function fail(WorkflowRun $run, WorkflowNodeRun $nodeRun, array $node, string $message, bool $retryable, ?StepContext $context, ?int $retryAfter = null): void
    {
        DB::transaction(function () use ($run, $nodeRun, $node, $message, $retryable, $context, $retryAfter) {
            $run = self::lock($run->id);
            $nodeRun->refresh();

            if ($nodeRun->status->isFinal()) {
                return;
            }

            // Given up on before it was taken: it was begun, and failed
            if ($nodeRun->status === NodeStatus::Queued) {
                self::move($nodeRun, NodeStatus::Running, ['attempt' => $nodeRun->attempt + 1, 'started_at' => now()]);
            }

            $error = ['message' => $message, 'retryable' => $retryable];
            $input = $context === null ? null : ['input' => $context->input, 'settings' => $context->settingsWorkedOut()];

            // A moment's trouble: tried again later, sooner if the service said when
            if ($retryable && $nodeRun->status === NodeStatus::Running && $nodeRun->attempt < self::triesOf($node)) {
                $wait = $retryAfter ?? $node['retryWait'] ?? 5 * 3 ** ($nodeRun->attempt - 1) + random_int(0, 2);
                $at = now()->addSeconds(min(max($wait, 1), 3600));

                self::move($nodeRun, NodeStatus::RetryWait, [
                    'input' => $input,
                    'error' => $error,
                    'resume_at' => $at,
                    'lease_until' => null,
                ]);
                RunWorkflowStep::dispatch($nodeRun->id)->delay($at);
                self::settle($run);

                return;
            }

            // Its tries are over, and it has a way to go when that happens: the
            // run follows it rather than failing, and what follows can read why
            if (self::hasErrorPath($run, $node)) {
                self::move($nodeRun, NodeStatus::Succeeded, [
                    'handle' => NodeTypes::ERROR,
                    'input' => $input,
                    'output' => [
                        ...(NodeTypes::get($node['type'])['empty'] ?? []),
                        // "error", as a step set to carry on gives it
                        'error' => $message,
                        'message' => $message,
                        'step' => $node['label'],
                        'key' => $node['key'],
                        'attempt' => $nodeRun->attempt,
                    ],
                    'error' => $error,
                    'finished_at' => now(),
                    'lease_until' => null,
                ]);

                WorkflowRunLog::create([
                    'workflow_run_id' => $run->id,
                    'workflow_node_run_id' => $nodeRun->id,
                    'level' => 'warning',
                    'message' => mb_substr("{$node['label']} failed, so the run took its error path: {$message}", 0, 10000),
                ]);

                // Told as a failed run is, when it was set to be; a version kept before there was the choice isn't
                if (($node['errorAlert'] ?? false) === true) {
                    Alerts::tookErrorPath($run, $node['id'], $node['label'], $message);
                }

                self::settle($run);

                return;
            }

            $carryOn = $node['onError'] === 'continue';

            if ($carryOn) {
                self::move($nodeRun, NodeStatus::Succeeded, [
                    'handle' => NodeTypes::outputsOf($node)[0] ?? NodeTypes::OUT,
                    'input' => $input,
                    // What it gives out when empty, if its kind says, so later steps read nothing
                    'output' => [...(NodeTypes::get($node['type'])['empty'] ?? []), 'error' => $message],
                    'error' => $error,
                    'finished_at' => now(),
                    'lease_until' => null,
                ]);

                self::settle($run);

                return;
            }

            self::move($nodeRun, NodeStatus::Failed, [
                'input' => $input,
                'error' => $error,
                'finished_at' => now(),
                'lease_until' => null,
            ]);

            self::end($run, RunStatus::Failed, 'node_failed', "{$node['label']}: {$message}");
        });
    }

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

    /**
     * Whether a step may simply be run again when its worker died partway:
     * not one that sends something outside, which may have gone out already.
     *
     * @param  Node  $node
     */
    public static function repeatable(array $node): bool
    {
        if ($node['type'] === 'http.request') {
            return in_array(strtoupper((string) ($node['config']['method'] ?? 'GET')), ['GET', 'HEAD'], true);
        }

        return NodeTypes::get($node['type'])['repeatable'] ?? true;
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
