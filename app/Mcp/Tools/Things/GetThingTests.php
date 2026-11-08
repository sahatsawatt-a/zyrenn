<?php

namespace App\Mcp\Tools\Things;

use App\Http\Controllers\Thing\ThingTestController;
use App\Mcp\Tools\ThingTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
A thing's part tests (run-thing-test): the one running, if any ("step" and "steps" -- what the person
at the bench is asked to do -- and "until"), the parts still to test after it ("next"), each part's
last result ("last": state passed or failed, "said" -- what it saw, or its likely cause -- and
"values"), its runs newest first, and what each part's test is ("plans": steps, whether it moves,
whether water is involved).
TEXT)]
class GetThingTests extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $thing = $this->thing($this->targetOwner($request), $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        return Response::structured(['ref_id' => $thing->ref_id, ...ThingTestController::shown($thing)]);
    }
}
