<?php

namespace App\Support\Workflow\Running;

use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\Again;
use App\Support\Workflow\Definition;
use App\Support\Workflow\NodeStatus;
use App\Support\Workflow\RunLimits;
use App\Support\Workflow\RunStatus;
use DomainException;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Engine: a run started from another -- a failed run tried again, from the
 * start or from its failed step, and one step run alone on what an earlier
 * run gave.
 *
 * @phpstan-import-type Shape from Definition
 */
trait RunsAgain
{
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
}
