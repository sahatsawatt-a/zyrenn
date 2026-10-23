<?php

namespace App\Http\Controllers\Workflow;

use App\Http\Controllers\Controller;
use App\Models\Workflow\Workflow;
use App\Support\Formula\FormulaError;
use App\Support\Workflow\HtmlText;
use App\Support\Workflow\RunScope;
use App\Support\Workflow\Template;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A template of HTML worked out as a run would, for the preview beside a
 * step's settings: filled from the test data the editor shows -- what the
 * trigger, the way in and each step before gave. Nothing runs and nothing
 * is kept; a formula that can't be worked out yet stays as written, and is
 * said.
 */
class HtmlPreviewController extends Controller
{
    public function __invoke(Request $request, Workflow $workflow): JsonResponse
    {
        Gate::authorize('view', $workflow);

        $validated = $request->validate([
            'html' => ['present', 'nullable', 'string', 'max:500000'],
            'trigger' => ['nullable'],
            'input' => ['nullable'],
            'steps' => ['nullable', 'array'],
        ]);

        $scope = new RunScope($validated['trigger'] ?? null, $validated['input'] ?? null, $validated['steps'] ?? []);
        $problems = [];

        try {
            $html = Template::html((string) ($validated['html'] ?? ''), $scope, function (string $formula, string $problem) use (&$problems) {
                $problems[] = ['formula' => $formula, 'problem' => $problem];

                return e('{{ '.$formula.' }}');
            });
        } catch (FormulaError $problem) {
            // One never closed: nothing can be worked out
            return response()->json(['html' => null, 'text' => null, 'problems' => [['formula' => null, 'problem' => $problem->getMessage()]]]);
        }

        return response()->json(['html' => $html, 'text' => HtmlText::of($html), 'problems' => array_values(array_unique($problems, SORT_REGULAR))]);
    }
}
