<?php

namespace App\Mcp\Tools\Exercises;

use App\Mcp\Tools\ExerciseTool;
use App\Models\Exercise\Exercise;
use App\Support\Exercise\Results;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('How everyone has done at an exercise, for those who may change it: each person\'s best score (percent, passed or not), how many tries they handed in and when last -- members, and guests who did it through its shared link by the name they gave ("guest": true); and for each question how many people had it right in their best try -- the hard ones stand out. Example: {"ref_id": "k3x9m2p7qa", "project": "Mechatronics"}.')]
class GetExerciseResults extends ExerciseTool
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

        if (! $this->targetUser($request)->can('update', $exercise)) {
            return Response::error('Only the exercise\'s owners and editors see how everyone did.');
        }

        return Response::structured([...$this->summary($exercise), ...Results::of($exercise)]);
    }
}
