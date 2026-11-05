<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Support\Drive\Transcribing;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('Read what was said in a sound or a video in the Drive: its transcript, a line a piece, each after where it starts, and how far it has got if still working. transcribe-file starts one.')]
class GetTranscript extends DriveTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $file = $this->findFile($this->targetOwner($request), $validated['ref_id']);

        if (! $file) {
            return Response::error("File {$validated['ref_id']} was not found.");
        }

        if ($file->transcript === null) {
            return Response::error("\"{$file->name}\" has no transcript yet: transcribe-file starts one.");
        }

        return Response::structured($file->transcript->card(Transcribing::heldFrom($file, $this->targetUser($request))));
    }
}
