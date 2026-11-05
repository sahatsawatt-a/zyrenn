<?php

namespace App\Mcp\Tools\Exercises;

use App\Mcp\Tools\ExerciseTool;
use App\Models\Exercise\Exercise;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Turn an exercise\'s public link on or off. On, anyone with the link can do it, with no account. Off, the link stops working, and tries made through it stay. Only do this when the user asked for it.')]
class ShareExercise extends ExerciseTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'shared' => $schema->boolean()->description('true for a link, false to take it away.')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16'], 'shared' => ['required', 'boolean']]);

        /** @var Exercise|null $exercise */
        $exercise = $this->find($this->targetOwner($request, changes: true), $validated['ref_id']);

        if (! $exercise) {
            return $this->notFound($validated['ref_id']);
        }

        if (! $validated['shared']) {
            $exercise->forceFill(['share_token' => null, 'shared_at' => null])->saveQuietly();
        } elseif ($exercise->share_token === null) {
            $exercise->forceFill(['share_token' => Str::random(40), 'shared_at' => now()])->saveQuietly();
        }

        return Response::structured(['ref_id' => $exercise->ref_id, 'shared' => $validated['shared'], 'url' => $exercise->shareUrl()]);
    }
}
