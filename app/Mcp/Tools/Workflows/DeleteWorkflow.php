<?php

namespace App\Mcp\Tools\Workflows;

use App\Mcp\Tools\Concerns\DeletesThing;
use App\Mcp\Tools\WorkflowTool;
use App\Models\Workflow\Workflow;
use App\Support\Audit\Audit;
use Illuminate\Database\Eloquent\Model;
use Laravel\Mcp\Request;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Permanently delete a workflow, with every version and run of it. It stops listening at once. Chat rooms and tables it wrote in stay.')]
class DeleteWorkflow extends WorkflowTool
{
    use DeletesThing;

    /**
     * @param  Workflow  $thing
     */
    protected function deleting(Model $thing, Request $request): void
    {
        Audit::record($thing, 'workflow.deleted', $this->targetUser($request), ['by' => 'mcp']);
    }
}
