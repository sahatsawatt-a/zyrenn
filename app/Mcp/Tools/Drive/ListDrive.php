<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List the files and folders in the user\'s Drive, newest first unless "order" says. Optionally narrow to one folder, search file names, or keep only one kind (image, pdf, doc, audio, video, archive, other). Each image and video comes back with a "markdown" line ready to put in a note.')]
class ListDrive extends DriveTool
{
    /** The orders files can come in, as the Drive page offers them: column and way. */
    private const ORDERS = [
        'newest' => ['id', 'desc'],
        'oldest' => ['id', 'asc'],
        'name' => ['name', 'asc'],
        'name_desc' => ['name', 'desc'],
        'largest' => ['size', 'desc'],
        'smallest' => ['size', 'asc'],
    ];

    private const KINDS = ['image', 'pdf', 'doc', 'audio', 'video', 'model', 'archive', 'other'];

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'search' => $schema->string()->description('Only files whose name contains this (case-insensitive). Searches every folder.'),
            'folder' => $this->folderArgument($schema, 'Only files directly in this folder.'),
            'kind' => $schema->string()->enum(self::KINDS)->description('Only files of this kind ("model": 3D models, STL, GLB/glTF, OBJ, 3MF or PLY).'),
            'limit' => $schema->integer()->min(1)->max(100)->default(25)->description('Maximum number of files to return.'),
            'order' => $schema->string()->enum(array_keys(self::ORDERS))->description('"newest" (the default), "oldest", "name" (A to Z), "name_desc" (Z to A), "largest" or "smallest" first: with "limit", the biggest files, say.'),
            'trash' => $schema->boolean()->description('What was deleted and can be put back with restore-file, instead of what is in the Drive.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);

        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:255'],
            'folder' => ['nullable', 'string', 'max:1000'],
            // Every kind the argument offers, 3D models too
            'kind' => ['nullable', 'string', 'in:'.implode(',', self::KINDS)],
            'order' => ['nullable', 'string', 'in:'.implode(',', array_keys(self::ORDERS))],
            'limit' => ['nullable', 'integer', 'min:1', 'max:100'],
            'trash' => ['nullable', 'boolean'],
        ]);

        $inFolder = array_key_exists('folder', $validated);
        $folder = $inFolder ? $this->folderAt($owner, $validated['folder'] ?? '') : null;

        if ($folder === false) {
            return Response::error("There is no folder \"{$validated['folder']}\" in the Drive. Call list-drive without a folder to see what is there.");
        }

        $paths = DriveFolder::pathsById($owner->driveFolders()->get(['id', 'parent_id', 'name']), '/');

        $files = $owner->driveFiles()
            ->when($validated['trash'] ?? false, fn ($query) => $query->onlyTrashed())
            ->when($inFolder, fn ($query) => $query->where('folder_id', $folder?->id))
            ->when($validated['search'] ?? null, fn ($query, string $search) => $query->whereLike('name', "%{$search}%"))
            ->when($validated['kind'] ?? null, fn ($query, string $kind) => $query->where('kind', $kind))
            ->with('project:id,ref_id')
            ->orderBy(...self::ORDERS[$validated['order'] ?? 'newest'])
            // Same name or size: newest first
            ->orderByDesc('id')
            ->limit($validated['limit'] ?? 25)
            ->get()
            ->map(fn (DriveFile $file) => $this->summary($file, $paths))
            ->all();

        $folders = collect($paths)
            ->values()
            ->sort(SORT_NATURAL | SORT_FLAG_CASE)
            ->values()
            ->all();

        return Response::structured([
            'files' => $files,
            'folders' => $folders,
        ]);
    }
}
