<?php

namespace App\Mcp\Tools\Graphics;

use App\Mcp\Tools\DriveTool;
use App\Mcp\Tools\GraphicTool;
use App\Models\Drive\DriveFile;
use App\Support\Graphic\GraphicRender;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Http\Client\ConnectionException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description('Export a graphic as files kept in the Drive of the space it is in, at its full size: "png" or "jpg" (a picture a page; "page" for just one) or "pdf" (all its pages in one, or one page). Answers with each file: its "markdown" is the line for a note, its "ref_id" a picture for save-post.')]
class ExportGraphic extends GraphicTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'format' => $schema->string()->enum(GraphicRender::FORMATS)->default('png'),
            'page' => $schema->string()->max(40)->description('Just this page: its number (1 is the first) or id.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $graphic = $this->asked($request, changes: true);

        if ($graphic instanceof Response) {
            return $graphic;
        }

        $validated = $request->validate([
            'format' => ['nullable', 'in:'.implode(',', GraphicRender::FORMATS)],
            'page' => ['nullable', 'max:40'],
        ]);
        $user = $this->targetUser($request);
        $format = $validated['format'] ?? 'png';
        $named = isset($validated['page']) ? (string) $validated['page'] : null;
        $asked = $named === null ? null : $this->pageId($graphic, $named);

        if ($named !== null && $asked === null) {
            return Response::error("The design has no page \"{$named}\": its pages are 1 to ".count($graphic->pages).'.');
        }

        $base = trim((string) preg_replace('/[\\\\\/:*?"<>|]+/', ' ', $graphic->name)) ?: 'Design';
        $several = count($graphic->pages) > 1;
        $files = [];

        // Every page drawn before any is kept: all of them, or none
        try {
            if ($format === 'pdf') {
                $files[$base] = GraphicRender::file($graphic, 'pdf', $asked, viewer: $user);
            } else {
                foreach ($graphic->pages as $at => $page) {
                    if ($asked === null || (string) $page['id'] === $asked) {
                        $files[$base.($several ? ' '.($at + 1) : '')] = GraphicRender::file($graphic, $format, (string) $page['id'], viewer: $user);
                    }
                }
            }
        } catch (ConnectionException|RuntimeException $e) {
            report($e);

            return Response::error('The design couldn\'t be drawn as '.strtoupper($format).": {$e->getMessage()}");
        }

        $owner = $graphic->owner();
        $kept = [];

        foreach ($files as $name => $bytes) {
            $path = (string) tempnam(sys_get_temp_dir(), 'graphic-export-');

            try {
                file_put_contents($path, $bytes);
                $file = DriveFile::keep($path, DriveFile::freeName($owner, null, (string) $name, $format), $owner, null, $user);
                $kept[] = array_intersect_key(DriveTool::summary($file), array_flip(['ref_id', 'name', 'size', 'url', 'markdown']));
            } finally {
                @unlink($path);
            }
        }

        return Response::structured(['files' => $kept]);
    }
}
