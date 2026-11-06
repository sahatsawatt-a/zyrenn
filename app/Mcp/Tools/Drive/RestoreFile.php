<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Models\Drive\DriveFile;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description('Put a Drive file back from the trash (list-drive with "trash": true lists what is there). Notes and boards that show it show it again. If its folder was deleted too, it comes back at the top of the Drive.')]
class RestoreFile extends DriveTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);

        /** @var DriveFile|null $file */
        $file = $owner->driveFiles()->onlyTrashed()->where('ref_id', $validated['ref_id'])->first();

        if (! $file) {
            return Response::error("File {$validated['ref_id']} isn't in the trash.");
        }

        $file->restore();

        return Response::text("Put back \"{$file->name}\" ({$file->ref_id}).");
    }
}
