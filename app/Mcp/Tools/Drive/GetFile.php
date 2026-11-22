<?php

namespace App\Mcp\Tools\Drive;

use App\Mcp\Tools\DriveTool;
use App\Models\Drive\DriveFile;
use App\Support\Spreadsheet\DriveSheets;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Facades\Storage;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description('Get one Drive file: its details plus the file itself where that makes sense -- images come back as an image, text files as their text. The response also carries the "markdown" line for embedding an image in a note. A spreadsheet (xlsx, xlsm, xls, ods, csv, tsv, Numbers, xlsb) is read in parts: first its "sheets" with their used ranges; then, given "sheet", that sheet\'s cells by "range" (e.g. "A1:H40") or by "page" (100 rows a page) -- each cell the text it shows as Excel shows it, or {shows, formula, value, link, note} when it has more. Change one with edit-spreadsheet.')]
class GetFile extends DriveTool
{
    use ReadsSheets;

    /** An image much bigger than this is not worth pushing through a tool call. */
    private const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'sheet' => $schema->string()->max(100)->description('For a spreadsheet: the sheet to read, by its name or its number from 0. Left out, its sheets are listed.'),
            'range' => $schema->string()->max(30)->description('For a spreadsheet\'s sheet: the cells to read, e.g. "A1:H40" or "B26".'),
            'page' => $schema->integer()->min(1)->description('For a spreadsheet\'s sheet, when no "range": which 100 rows, from 1.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'sheet' => ['nullable', 'string', 'max:100'],
            'range' => ['nullable', 'string', 'max:30'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $file = $this->findFile($owner, $validated['ref_id']);

        if (! $file) {
            return Response::error("File {$validated['ref_id']} was not found.");
        }

        $disk = Storage::disk(DriveFile::DISK);

        if (! $disk->exists($file->path)) {
            return Response::error("File {$validated['ref_id']} (\"{$file->name}\") is listed in the Drive but its contents are missing.");
        }

        $summary = $this->summary($file);
        $parts = [Response::text("{$file->name} ({$file->kind}, {$file->size} bytes) at {$file->url()}")];

        // A CSV asked for whole is still its text, as before
        if (DriveSheets::wanted($file) && (filled($validated['sheet'] ?? null) || ! $this->isText($file))) {
            try {
                if (filled($validated['sheet'] ?? null)) {
                    $summary['cells'] = $this->sheetCells($file, (string) $validated['sheet'], $validated['range'] ?? null, (int) ($validated['page'] ?? 1));
                    $parts[] = Response::text('Sheet "'.$summary['cells']['sheet'].'", '.$summary['cells']['range'].': '.count($summary['cells']['rows']).' rows with something in them (in "cells").');
                } else {
                    $summary['sheets'] = $this->sheetList($file);
                    $parts[] = Response::text('A spreadsheet of '.count($summary['sheets']).' sheets (in "sheets"). Read one with "sheet" and a "range" or "page".');
                }
            } catch (RuntimeException $e) {
                return Response::error($e->getMessage());
            }
        } elseif ($file->isImage() && $file->mime !== 'image/svg+xml' && $file->size <= self::MAX_IMAGE_BYTES) {
            $parts[] = Response::image($disk->get($file->path), (string) $file->mime);
        } elseif ($this->isText($file) && $file->size <= self::MAX_INLINE_BYTES) {
            $text = (string) $disk->get($file->path);
            $parts[] = Response::text($text);
            $summary['text'] = $text;
        }

        return Response::make($parts)->withStructuredContent($summary);
    }

    /**
     * Files worth handing back as text. SVG counts: it is markup, and reading
     * it is more useful than rendering it.
     */
    private function isText(DriveFile $file): bool
    {
        return str_starts_with((string) $file->mime, 'text/')
            || in_array($file->mime, ['application/json', 'application/xml', 'image/svg+xml'], true)
            || in_array($file->ext, ['md', 'txt', 'csv', 'json', 'xml', 'yml', 'yaml', 'log', 'svg'], true);
    }
}
