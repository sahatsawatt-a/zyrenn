<?php

namespace App\Mcp\Tools\Concerns;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;

/**
 * share-note and share-exercise: its public link on or off (the model's
 * SharedByLink), answered with the link, or null when it is off.
 */
trait SharesThing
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

        $thing = $this->find($this->targetOwner($request, changes: true), $validated['ref_id']);

        if (! $thing) {
            return $this->notFound($validated['ref_id']);
        }

        $thing->share($validated['shared']);

        return Response::structured(['ref_id' => $thing->ref_id, 'shared' => $validated['shared'], 'url' => $thing->shareUrl()]);
    }
}
