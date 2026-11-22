<?php

namespace App\Mcp\Tools;

use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Owner;
use App\Support\Markdown\TiptapToMarkdown;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\JsonSchema\Types\Type;
use Laravel\Mcp\Response;

/**
 * Base for the Drive tools shared by both MCP servers. The user scoping and
 * folder-path handling live in ScopedTool.
 *
 * @extends ScopedTool<DriveFolder>
 */
abstract class DriveTool extends ScopedTool
{
    /** Text a tool will inline in a response, rather than point at. */
    protected const MAX_INLINE_BYTES = 256 * 1024;

    /**
     * @return HasMany<DriveFolder, covariant Model&Owner>
     */
    protected function folders(Owner $owner): HasMany
    {
        return $owner->driveFolders();
    }

    protected function findFile(Owner $owner, string $refId): ?DriveFile
    {
        return $owner->driveFiles()->where('ref_id', $refId)->first();
    }

    protected function notFound(string $refId): Response
    {
        return Response::error("File {$refId} was not found.");
    }

    /**
     * Schema for the file reference argument shared by single-file tools.
     */
    protected function refIdArgument(JsonSchema $schema): Type
    {
        return $schema->string()->description('The file\'s ref_id, as returned by list-drive or upload-file (e.g. "k3x9m2p7qa").')->required();
    }

    /**
     * The file's folder as a path, e.g. "Screenshots/2026", or null at the top level.
     *
     * @param  array<int, string>|null  $paths  folder paths by id, when listing many files
     */
    public static function folderPath(DriveFile $file, ?array $paths = null): ?string
    {
        if ($file->folder_id === null) {
            return null;
        }

        return $paths[$file->folder_id]
            ?? implode('/', array_map(fn (DriveFolder $folder) => $folder->name, $file->folder->ancestry()));
    }

    /**
     * The shape every Drive tool reports a file in.
     *
     * `markdown` is the ready-made line for putting an image or a video into a
     * note with create-note or update-note, so a client never has to build it.
     * Also what a request-upload link answers with (DriveUploadLinkController).
     *
     * @param  array<int, string>|null  $paths  folder paths by id, when listing many files
     * @return array<string, mixed>
     */
    public static function summary(DriveFile $file, ?array $paths = null): array
    {
        return [
            'ref_id' => $file->ref_id,
            'user_id' => $file->user_id,
            // The ref_id of the project it is shared in; null when it is the user's own
            'project' => $file->project_id !== null ? $file->project?->ref_id : null,
            'name' => $file->name,
            'folder' => self::folderPath($file, $paths),
            'mime' => $file->mime,
            'kind' => $file->kind,
            'size' => $file->size,
            'is_image' => $file->isImage(),
            'url' => $file->url(),
            'updated_at' => $file->updated_at?->toIso8601String(),
            ...$file->isImage() ? ['markdown' => '!['.$file->name.']('.$file->url().')'] : [],
            ...$file->isVideo() ? ['markdown' => TiptapToMarkdown::video($file->url(), $file->name)] : [],
        ];
    }
}
