<?php

namespace App\Mcp\Tools\Boards;

use App\Mcp\Tools\BoardTool;
use App\Models\Board\Board;
use App\Models\Drive\DriveFile;
use App\Support\Board\BoardParts;
use App\Support\Board\BoardRender;
use App\Support\Live\Collab;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Http\Client\ConnectionException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Export a board, or one frame of it, as a file kept in the Drive of the space the board is in, and
answer with the file. "format": "svg" (vectors: shapes, lines, fades and words, the typefaces carried
in it -- for print, signs and other design tools), "png" (a picture) or "pdf" (a page for each frame,
the whole board at once). "clear": true leaves out what is behind it -- the frames' fill and the page
-- so a logo goes on any background (SVG and PNG).
TEXT)]
class ExportBoard extends BoardTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'frame' => $schema->string()->max(255)->description('A frame\'s id or title: just that frame. Left out, the whole board (for a PDF, a page for each frame).'),
            'format' => $schema->string()->enum(['svg', 'png', 'pdf'])->description('"svg" (the default), "png" or "pdf".'),
            'clear' => $schema->boolean()->description('true: nothing behind what is drawn -- no frame fill, no page. SVG and PNG.'),
            'outline' => $schema->boolean()->description('true: an SVG\'s words as the outlines of their letters, so it needs no font -- as printers and sign makers want.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $board = $this->asked($request, changes: true);

        if ($board instanceof Response) {
            return $board;
        }

        /** @var Board $board */
        $validated = $request->validate([
            'frame' => ['nullable', 'string', 'max:255'],
            'format' => ['nullable', 'in:svg,png,pdf'],
            'clear' => ['nullable', 'boolean'],
            'outline' => ['nullable', 'boolean'],
        ]);
        $format = $validated['format'] ?? 'svg';
        $clear = (bool) ($validated['clear'] ?? false);

        // As everyone drawing on it has it now
        Collab::flush($board);
        $board->refresh();

        $frame = null;

        if (filled($validated['frame'] ?? null)) {
            $frame = BoardParts::frame($board->content['items'] ?? [], (string) $validated['frame']);

            if (! $frame) {
                return Response::error("There is no frame \"{$validated['frame']}\" on this board.");
            }
        }

        try {
            $bytes = match (true) {
                $format === 'pdf' => BoardRender::pdf($board),
                $format === 'png' && ! $clear => BoardRender::png($board, $frame),
                default => BoardRender::file($board, $frame, $format, $clear, outline: (bool) ($validated['outline'] ?? false)),
            };
        } catch (ConnectionException|RuntimeException $e) {
            report($e);

            return Response::error("The board couldn't be drawn as ".strtoupper($format).' just now. Try again in a moment.');
        }

        $owner = $board->owner();
        $title = trim($board->title) ?: 'Untitled board';
        $part = $frame && $format !== 'pdf' ? ' - '.(trim((string) ($frame['text'] ?? '')) ?: 'Frame') : '';
        $base = str_replace(['/', '\\'], '-', $title.$part);
        $path = tempnam(sys_get_temp_dir(), 'board-export-');

        try {
            file_put_contents($path, $bytes);
            $file = DriveFile::keep($path, DriveFile::freeName($owner, null, $base, $format), $owner, null, $this->targetUser($request));
        } finally {
            @unlink($path);
        }

        return Response::structured([
            'file' => [
                'ref_id' => $file->ref_id,
                'name' => $file->name,
                'url' => $file->url(),
                'bytes' => $file->size,
            ],
            'note' => 'Kept at the top of the Drive of the space the board is in.',
        ]);
    }
}
