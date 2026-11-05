<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Support\Drive\Transcribing;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Start turning what is said in a sound or a video in the Drive into text, or do it again. It takes a while: get-transcript follows it. One under way is left to finish.')]
class TranscribeFile extends DriveTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);
        $file = $this->findFile($this->targetOwner($request, changes: true), $validated['ref_id']);

        if (! $file) {
            return Response::error("File {$validated['ref_id']} was not found.");
        }

        if (! Transcribing::wanted($file)) {
            return Response::error($file->kind === 'audio' || $file->kind === 'video'
                ? 'Transcribing is not set up on this machine.'
                : 'Only a recording, sound or a video, can be transcribed.');
        }

        $going = $file->transcript?->going() ? $file->transcript : null;

        return Response::structured(($going ?? Transcribing::start($file, $this->targetUser($request)))->card());
    }
}
