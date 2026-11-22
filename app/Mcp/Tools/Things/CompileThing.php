<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\Network;
use App\Support\Things\ThingProblem;
use App\Support\Things\ThingProgram;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Compile a thing's program for its board on the server (arduino-cli: the ESP32 core, or the Uno's): its
sketch as kept (get-thing-sketch), or "sketch" to try one before keeping it. Answers "ok" with how much
flash and RAM it takes, or "errors", each by the sketch's own line (0: none of its lines). An ESP32's
takes ~25 s, longer the first time after the compiler starts or when it uses other libraries. It
changes nothing, on the thing or on the board.
TEXT)]
class CompileThing extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'sketch' => $schema->string()->description('A sketch to compile in place of its own, to try it first.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'sketch' => ['sometimes', 'string', 'max:70000'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return $this->notFound($validated['ref_id']);
        }

        try {
            return Response::structured(['ref_id' => $thing->ref_id, ...ThingProgram::compile($thing, Network::here(), $validated['sketch'] ?? null)]);
        } catch (ThingProblem|RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }
    }
}
