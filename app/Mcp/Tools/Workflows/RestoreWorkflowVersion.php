<?php

namespace App\Mcp\Tools\Workflows;

use App\Mcp\Tools\WorkflowTool;
use App\Models\Workflow\Workflow;
use App\Support\Workflow\Versions;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Go back to a published version (list-workflow-versions). "to": "live" makes it the one that runs, at once, and leaves the draft alone. "to": "draft" replaces the draft with its steps, to change and publish again: give the "revision" get-workflow showed, so someone\'s newer work is not lost.')]
class RestoreWorkflowVersion extends WorkflowTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'number' => $schema->integer()->min(1)->required()->description('The version\'s number.'),
            'to' => $schema->string()->enum(['live', 'draft'])->required(),
            'revision' => $schema->integer()->min(0)->description('The draft\'s revision, for "to": "draft".'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'number' => ['required', 'integer', 'min:1'],
            'to' => ['required', 'in:live,draft'],
            'revision' => ['required_if:to,draft', 'integer', 'min:0'],
        ]);

        /** @var Workflow|null $workflow */
        $workflow = $this->find($owner, $validated['ref_id']);

        if (! $workflow) {
            return $this->notFound($validated['ref_id']);
        }

        $version = Versions::find($workflow, $validated['number']);

        if (! $version) {
            return Response::error("It has no published version {$validated['number']}. list-workflow-versions lists them.");
        }

        if ($validated['to'] === 'draft') {
            if ((int) $validated['revision'] !== $workflow->revision) {
                return Response::error("The draft changed since revision {$validated['revision']}; it is at {$workflow->revision}. Read it with get-workflow first.");
            }

            Versions::toDraft($workflow, $version, $user, 'mcp');

            return Response::structured($this->described($workflow->refresh()));
        }

        $problems = Versions::problems($workflow, $version);

        if ($problems !== []) {
            return Response::error('Version '.$version->number.' can\'t run today: '.implode(' ', $problems));
        }

        Versions::makeLive($workflow, $version, $user, 'mcp');

        return Response::structured($this->described($workflow->refresh()));
    }
}
