<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Models\Drive\DriveFile;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Delete a Drive file: it waits in the trash for 30 days before its bytes go, and restore-file puts it back. Until then any note that shows it shows a broken image, so check with list-notes first if you are unsure.')]
class DeleteFile extends DriveTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
        ];
    }

    public function handle(Request $request): Response
    {
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate(['ref_id' => ['required', 'string', 'max:16']]);

        $file = $this->findFile($owner, $validated['ref_id']);

        if (! $file) {
            return Response::error("File {$validated['ref_id']} was not found.");
        }

        $file->delete();

        return Response::text("Deleted file {$validated['ref_id']} (\"{$file->name}\") from the Drive. It stays in the trash for ".DriveFile::TRASH_DAYS.' days; restore-file puts it back.');
    }
}
