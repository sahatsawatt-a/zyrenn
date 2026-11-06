<?php

namespace App\Mcp\Tools\Workflows;

use App\Mcp\Tools\WorkflowTool;
use App\Support\Audit\Audit;
use App\Support\Workflow\Engine;
use DomainException;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Try a failed run again, as a new run on the version it ran on, with the same trigger data; the old run
stays as it was, and the new one names it as "again_of". "from": "failed" keeps what its finished steps
gave out and starts at the step that failed, so a message already sent is not sent again (a step marked
"kept" did nothing this time); the failed step itself runs again, and may repeat anything it sent before
it failed unless its service knows the try by its key. "from": "start" runs every step again, so
everything is sent again, for real. Refused, saying why, for a run that did not fail, one being tried
already, or a version that can no longer run. get-workflow-run on the failed run lists its "tried_again".
With "wait" (seconds, up to 60) it answers once the new run has ended or the time is up.
TEXT)]
class RunWorkflowAgain extends WorkflowTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'run' => $schema->string()->max(16)->description('The failed run\'s ref_id (from list-workflow-runs with status "failed").')->required(),
            'from' => $schema->string()->enum(['failed', 'start'])->description('"failed": keep what was done and start at the step that failed. "start": every step again.')->required(),
            'wait' => $schema->integer()->min(0)->max(60)->default(0)->description('Seconds to wait for it to end.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'run' => ['required', 'string', 'max:16'],
            'from' => ['required', 'in:failed,start'],
            'wait' => ['nullable', 'integer', 'min:0', 'max:60'],
        ]);

        $from = $this->findRun($owner, $validated['run']);

        if (! $from) {
            return Response::error("Run {$validated['run']} was not found.");
        }

        $user = $this->targetUser($request);

        try {
            $run = Engine::again($from, $user, $validated['from'] === 'failed');
        } catch (DomainException $e) {
            return Response::error($e->getMessage());
        }

        Audit::record($from->workflow, 'workflow.run', $user, ['run' => $run->ref_id, 'again_of' => $from->ref_id, 'from' => $validated['from'], 'by' => 'mcp']);

        return Response::structured($this->reportAfter($run, (int) ($validated['wait'] ?? 0)));
    }
}
