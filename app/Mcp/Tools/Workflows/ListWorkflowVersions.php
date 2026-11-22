<?php

namespace App\Mcp\Tools\Workflows;

use App\Mcp\Tools\WorkflowTool;
use App\Support\Workflow\Versions;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List a workflow\'s published versions, the latest first: number, when, by whom, how many steps, and which one runs now ("live"). restore-workflow-version goes back to one.')]
class ListWorkflowVersions extends WorkflowTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $workflow = $this->asked($request);

        if ($workflow instanceof Response) {
            return $workflow;
        }

        return Response::structured(['ref_id' => $workflow->ref_id, 'versions' => Versions::of($workflow)]);
    }
}
