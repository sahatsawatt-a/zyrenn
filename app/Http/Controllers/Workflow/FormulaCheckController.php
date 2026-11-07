<?php

namespace App\Http\Controllers\Workflow;

use App\Http\Controllers\Controller;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Formula\Formula;
use App\Support\Formula\FormulaError;
use App\Support\Formula\Functions;
use App\Support\Workflow\Definition;
use App\Support\Workflow\RunScope;
use App\Support\Workflow\Template;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A step's formula or template worked out as it is written, for the box it
 * is written in: on the test data the editor shows -- what the trigger, the
 * way in and each step before gave -- and the workflow's values as a test
 * run reads them. What it comes to, or what is wrong; nothing runs and
 * nothing is kept. With it, the functions a formula can call.
 */
class FormulaCheckController extends Controller
{
    public function __invoke(Request $request, Workflow $workflow): JsonResponse
    {
        Gate::authorize('view', $workflow);

        $validated = $request->validate([
            'expression' => ['present', 'nullable', 'string', 'max:20000'],
            'kind' => ['required', 'in:formula,template'],
            'trigger' => ['nullable'],
            'input' => ['nullable'],
            'steps' => ['nullable', 'array'],
        ]);

        $scope = new RunScope(
            $validated['trigger'] ?? null,
            $validated['input'] ?? null,
            $validated['steps'] ?? [],
            env: Definition::envFor($workflow->draft(), WorkflowVersion::TEST),
        );
        $written = (string) ($validated['expression'] ?? '');
        $answer = ['problem' => null, 'value' => null, 'worked' => false];

        if (trim($written) !== '') {
            try {
                $answer['value'] = $validated['kind'] === 'formula'
                    ? Formula::shown(Formula::evaluate($written, $scope))
                    : Template::render($written, $scope);
                $answer['worked'] = true;
            } catch (FormulaError $problem) {
                $answer['problem'] = $problem->getMessage();
            }
        }

        return response()->json([...$answer, 'functions' => Functions::SIGNATURES]);
    }
}
