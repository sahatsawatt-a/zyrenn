<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Controller;
use App\Models\Exercise\Exercise;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Maths;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Values;
use App\Support\Formula\Formula;
use App\Support\Formula\FormulaError;
use App\Support\Formula\Functions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

/**
 * A question's formula as its writer types it -- an answer, a true or false,
 * its "Only when" -- worked out on one draw of the values written so far, for
 * the formula box: what it comes to with which values, or what is wrong in
 * plain words. Nothing is kept. `draw` picks another set of values.
 */
class ExerciseFormulaCheckController extends Controller
{
    public function __invoke(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        $validated = $request->validate([
            'expression' => ['present', 'nullable', 'string', 'max:2000'],
            'vars' => ['sometimes', 'nullable', 'array'],
            'where' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'draw' => ['sometimes', 'integer', 'min:1', 'max:1000000'],
        ]);

        $functions = Maths::SIGNATURES + Functions::SIGNATURES;
        $answer = fn (?string $problem, ?string $values = null, mixed $value = null) => response()->json([
            'problem' => $problem,
            'values' => $values,
            'value' => $value,
            'functions' => $functions,
        ]);

        $expression = trim((string) ($validated['expression'] ?? ''));

        if ($expression === '') {
            return $answer(null);
        }

        try {
            $vars = ($validated['vars'] ?? []) === []
                ? []
                : Values::clean($validated['vars'], fn (string $problem) => throw new ExerciseProblem($problem));
        } catch (ExerciseProblem $problem) {
            return $answer('Its values: '.$problem->getMessage());
        }

        try {
            Formula::parse($expression);
            $tried = Values::tried($vars, $validated['where'] ?? null, $expression, (int) ($validated['draw'] ?? 1));
        } catch (FormulaError $problem) {
            return $answer($problem->getMessage());
        }

        return $answer(
            null,
            $vars !== [] ? Values::said($tried['values']) : null,
            is_bool($tried['value']) ? $tried['value'] : (is_numeric($tried['value']) ? Questions::figure((float) $tried['value']) : $tried['value']),
        );
    }
}
