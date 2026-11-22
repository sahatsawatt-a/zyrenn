<?php

namespace App\Http\Controllers\Workflow;

use App\Http\Controllers\Controller;
use App\Support\Workflow\NodeTypes;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The services a person's step palette shows, of the many a workflow can
 * reach: the rest stay out of its list until searched for. Theirs on every
 * device, in their own workflows and their projects' alike.
 */
class WorkflowServicesController extends Controller
{
    /** The services chosen, or null to show every one again. */
    public function update(Request $request): JsonResponse
    {
        $valid = $request->validate([
            'services' => ['present', 'nullable', 'array'],
            'services.*' => ['string', 'distinct', Rule::in(NodeTypes::services())],
        ]);

        $services = isset($valid['services']) ? array_values($valid['services']) : null;

        $request->user()->forceFill(['workflow_services' => $services])->save();

        return response()->json(['services' => $services]);
    }
}
