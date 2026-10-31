<?php

namespace App\Mcp\Tools\Exercises;

use App\Mcp\Tools\ExerciseTool;
use App\Models\Exercise\Exercise;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Get an exercise: its intro, settings and questions in order, each with its "id" (update-exercise changes questions by it). The right answers are included only when the user may change the exercise; otherwise each question comes as it is shown to someone doing it. Example: {"ref_id": "k3x9m2p7qa"}.')]
class GetExercise extends ExerciseTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);

        /** @var Exercise|null $exercise */
        $exercise = $this->find($owner, $validated['ref_id']);

        if (! $exercise) {
            return $this->notFound($validated['ref_id']);
        }

        $editable = $this->targetUser($request)->can('update', $exercise);

        return Response::structured([
            ...$this->summary($exercise),
            'intro' => $exercise->intro,
            'settings' => $exercise->rules(),
            'total_points' => $exercise->total(),
            'answers_included' => $editable,
            'questions' => $this->written($exercise, $editable),
        ]);
    }
}
