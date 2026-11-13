<?php

namespace App\Http\Controllers\Workflow;

use App\Http\Controllers\Controller;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowRunLog;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Audit\Audit;
use App\Support\Workflow\Again;
use App\Support\Workflow\Engine;
use App\Support\Workflow\References;
use App\Support\Workflow\RunLimits;
use App\Support\Workflow\RunStatus;
use Carbon\CarbonInterface;
use DomainException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * Running a workflow from its editor, and looking at how its runs went.
 */
class WorkflowRunController extends Controller
{
    /**
     * Its latest runs, newest first.
     */
    public function index(Workflow $workflow): JsonResponse
    {
        Gate::authorize('view', $workflow);

        return response()->json([
            'runs' => $workflow->runs()
                ->with(['version:id,number,kind', 'starter:id,name', 'origin:id,ref_id'])
                ->latest('id')
                ->limit(30)
                ->get()
                ->map(fn (WorkflowRun $run) => $this->summary($run)),
        ]);
    }

    /**
     * Run the draft as it was last saved, from its "Run by hand" trigger. The
     * draft is frozen into a test version first -- or the frozen copy of it
     * already made is reused -- so the run keeps what it ran even as the
     * draft goes on changing.
     */
    public function store(Request $request, Workflow $workflow): JsonResponse
    {
        Gate::authorize('update', $workflow);

        $validated = $request->validate(['revision' => ['required', 'integer', 'min:0']]);

        if ($validated['revision'] !== $workflow->revision) {
            return response()->json(['message' => __('Someone else changed this workflow since you opened it.')], 409);
        }

        $problems = References::allProblems($workflow);

        if ($problems !== []) {
            return response()->json(['message' => __('Fix what stands in the way first.'), 'problems' => $problems], 422);
        }

        if (! collect($workflow->draft()['nodes'])->contains('type', 'trigger.manual')) {
            return response()->json(['message' => __('Add a "Run by hand" trigger to run it from here.')], 422);
        }

        $version = $workflow->versions()
            ->where('revision', $workflow->revision)
            ->latest('id')
            ->first() ?? $workflow->freeze(WorkflowVersion::TEST, $request->user());

        $run = Engine::start($workflow, $version, $request->user());
        Audit::record($workflow, 'workflow.run', $request->user(), ['run' => $run->ref_id]);

        return response()->json(['run' => $this->detail($run->fresh() ?? $run)], 201);
    }

    /**
     * One step of the draft run alone (#159), on what the steps before it
     * gave in a run chosen in its Test data: a test run like Run by hand's,
     * acting for real. A step that sends or changes something outside asks
     * to be confirmed first.
     */
    public function step(Request $request, Workflow $workflow): JsonResponse
    {
        Gate::authorize('update', $workflow);

        $validated = $request->validate([
            'revision' => ['required', 'integer', 'min:0'],
            'node' => ['required', 'string', 'max:100'],
            'from' => ['required', 'string', 'max:40'],
            'confirmed' => ['sometimes', 'boolean'],
        ]);

        if ($validated['revision'] !== $workflow->revision) {
            return response()->json(['message' => __('Someone else changed this workflow since you opened it.')], 409);
        }

        $draft = $workflow->draft();
        $node = collect($draft['nodes'])->firstWhere('id', $validated['node']);

        if ($node === null) {
            return response()->json(['message' => __('There is no such step in this workflow.')], 422);
        }

        if (str_starts_with($node['type'], 'trigger.')) {
            return response()->json(['message' => __('A trigger starts a run: run the workflow to try it.')], 422);
        }

        $from = $workflow->runs()->where('ref_id', $validated['from'])->first();

        if ($from === null) {
            return response()->json(['message' => __('That run is no longer kept: pick another in Test data.')], 422);
        }

        if (! $from->status->isFinal()) {
            return response()->json(['message' => __('That run is still going: wait for it to end, then run the step.')], 409);
        }

        $problems = References::problems($workflow, [...$draft, 'nodes' => [$node]]);

        if ($problems !== []) {
            return response()->json(['message' => __('Fix what stands in the way first.'), 'problems' => $problems], 422);
        }

        // It acts for real: one that sends something outside is asked for twice
        if (! Engine::repeatable($node) && ! ($validated['confirmed'] ?? false)) {
            return response()->json([
                'confirm' => true,
                'message' => __('":step" sends or changes something outside Zyrenn, for real. Run it?', ['step' => $node['label']]),
            ], 409);
        }

        $version = $workflow->versions()
            ->where('revision', $workflow->revision)
            ->latest('id')
            ->first() ?? $workflow->freeze(WorkflowVersion::TEST, $request->user());

        $run = Engine::alone($workflow, $version, $from, $node['id'], $request->user());
        Audit::record($workflow, 'workflow.run', $request->user(), ['run' => $run->ref_id, 'step' => $node['key'], 'from' => $from->ref_id]);

        return response()->json(['run' => $this->detail($run->fresh() ?? $run)], 201);
    }

    /**
     * One run: where each of its steps stands, what each was given and gave
     * out, and its log.
     */
    public function show(WorkflowRun $run): JsonResponse
    {
        Gate::authorize('view', $run->workflow);

        return response()->json(['run' => $this->detail($run)]);
    }

    /**
     * Approve or reject a step that asks for it; the run carries on that way.
     */
    public function answer(Request $request, WorkflowRun $run, string $node): JsonResponse
    {
        Gate::authorize('update', $run->workflow);

        $validated = $request->validate([
            'approved' => ['required', 'boolean'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $step = $run->steps()->where('node_id', $node)->firstOrFail();

        try {
            Engine::answer($step, $validated['approved'], $request->user(), $validated['note'] ?? null);
            Audit::record($run->workflow, $validated['approved'] ? 'workflow.approved' : 'workflow.rejected', $request->user(), ['run' => $run->ref_id, 'step' => $step->node_key]);
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 409);
        }

        return response()->json(['run' => $this->detail($run->fresh() ?? $run)]);
    }

    /**
     * Try a failed run again, as a new run: from the start, or keeping what
     * was done and starting at the step that failed. Saying why not, when not.
     */
    public function again(Request $request, WorkflowRun $run): JsonResponse
    {
        Gate::authorize('update', $run->workflow);

        $validated = $request->validate(['from' => ['required', 'in:start,failed']]);

        try {
            $new = Engine::again($run, $request->user(), $validated['from'] === 'failed');
        } catch (DomainException $e) {
            return response()->json(['message' => $e->getMessage()], 409);
        }

        Audit::record($run->workflow, 'workflow.run', $request->user(), ['run' => $new->ref_id, 'again_of' => $run->ref_id, 'from' => $validated['from']]);

        return response()->json(['run' => $this->detail($new->fresh() ?? $new)], 201);
    }

    /**
     * Stop a run that has not ended.
     */
    public function cancel(Request $request, WorkflowRun $run): JsonResponse
    {
        Gate::authorize('update', $run->workflow);

        Engine::cancel($run, $request->user());
        Audit::record($run->workflow, 'workflow.stopped', $request->user(), ['run' => $run->ref_id]);

        return response()->json(['run' => $this->detail($run->fresh() ?? $run)]);
    }

    /**
     * @return array<string, mixed>
     */
    private function summary(WorkflowRun $run): array
    {
        return [
            ...$run->only(['ref_id', 'reason', 'error', 'trigger', 'created_at', 'started_at', 'finished_at']),
            'status' => $run->status->value,
            // Queued and not let go yet: waiting its turn
            'held' => Engine::isHeld($run),
            'version' => ['number' => $run->version->number, 'kind' => $run->version->kind],
            'started_by' => $run->starter?->name,
            'again_of' => Again::from($run),
            'duration_ms' => $this->duration($run->started_at, $run->finished_at),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function detail(WorkflowRun $run): array
    {
        $run->loadMissing(['version:id,number,kind', 'starter:id,name', 'origin:id,ref_id']);
        $canAct = Gate::allows('update', $run->workflow);

        return [
            ...$this->summary($run),
            'can' => ['act' => $canAct],
            'tried_again' => Again::tries($run),
            // What trying it again would do, for whoever may
            'again' => $canAct && $run->status === RunStatus::Failed ? Again::choices($run) : null,
            'steps' => $run->steps()->orderBy('id')->get()->map(fn (WorkflowNodeRun $step) => [
                ...$step->only(['node_id', 'node_key', 'node_type', 'handle', 'attempt', 'input', 'output', 'error', 'started_at', 'finished_at', 'waiting_for', 'resume_at', 'wait']),
                'status' => $step->status->value,
                'kept' => Again::kept($run, $step),
                'duration_ms' => $this->duration($step->started_at, $step->finished_at),
            ]),
            // What its AI steps used, as their hosts told it (#162)
            'tokens' => RunLimits::tokensUsed($run),
            // How many of its steps go at once, when its workflow says: a step held waits its turn (#163)
            'at_once' => RunLimits::of((array) $run->version()->first(['id', 'definition'])?->definition)['at_once'],
            'logs' => $run->logs()->orderBy('id')->get()->map(fn (WorkflowRunLog $log) => [
                ...$log->only(['level', 'message', 'created_at']),
                'node_id' => $log->workflow_node_run_id === null
                    ? null
                    : $run->steps()->whereKey($log->workflow_node_run_id)->value('node_id'),
            ]),
        ];
    }

    private function duration(?CarbonInterface $from, ?CarbonInterface $to): ?int
    {
        return $from === null || $to === null ? null : (int) round($from->diffInMilliseconds($to));
    }
}
