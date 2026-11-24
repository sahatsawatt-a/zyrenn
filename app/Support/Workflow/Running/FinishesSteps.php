<?php

namespace App\Support\Workflow\Running;

use App\Jobs\RunWorkflowStep;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowRunLog;
use App\Support\Workflow\Alerts;
use App\Support\Workflow\Definition;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\RunStatus;
use App\Support\Workflow\Steps\StepContext;
use App\Support\Workflow\Steps\StepResult;
use Illuminate\Support\Facades\DB;

/**
 * Engine: what comes of a step that ran -- it waits, it is done, or it
 * failed and is tried again, takes its error path, carries on or stops the
 * run.
 *
 * @phpstan-import-type Shape from Definition
 * @phpstan-import-type Node from Definition
 */
trait FinishesSteps
{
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
}
