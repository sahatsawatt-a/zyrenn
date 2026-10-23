<?php

namespace App\Mcp\Tools\Designs;

use App\Http\Controllers\Design\DesignController;
use App\Mcp\Tools\DesignTool;
use App\Models\Design\Design;
use App\Support\Design\DesignText;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change a 3D design, sending only what changes: "parts" sets a part's line by its name (what follows
"name: ", e.g. {"usb": "hole box 12, 6, 7 at 0, -20, 6"}), adds a part not there yet at the end, or
with null takes one away; "sizes" gives a size a new value, keeping its slider ({"w": 80}); "source"
replaces the whole text instead. Also "title" and "folder". The text is written as create-design
says; text with problems is refused, each problem by line, and nothing is changed.
TEXT)]
class UpdateDesign extends DesignTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'title' => $schema->string()->max(255)->description('New title.'),
            'source' => $schema->string()->max(DesignController::MAX_SOURCE)->description('The whole text, in place of what is there.'),
            'parts' => $schema->object()->description('Parts by name: the rest of its line, or null to take it away.'),
            'sizes' => $schema->object()->description('Sizes by name: a new value (a number or a formula).'),
            'folder' => $this->folderArgument($schema, 'Move the design to this folder; folders that don\'t exist yet are created.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'title' => ['sometimes', 'string', 'max:255'],
            'source' => ['sometimes', 'string', 'max:'.DesignController::MAX_SOURCE],
            'parts' => ['sometimes', 'array'],
            'parts.*' => ['nullable', 'string', 'max:2000'],
            'sizes' => ['sometimes', 'array'],
            'sizes.*' => ['required'],
            'folder' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ]);

        /** @var Design|null $design */
        $design = $this->find($owner, $validated['ref_id']);

        if (! $design) {
            return $this->notFound($validated['ref_id']);
        }

        $source = $validated['source'] ?? $design->source;

        if (isset($validated['parts']) || isset($validated['sizes'])) {
            $sizes = [];

            foreach ($validated['sizes'] ?? [] as $name => $value) {
                $sizes[(string) $name] = is_int($value) || is_float($value) || is_string($value) ? $value : '';
            }

            $changed = DesignText::change($source, $validated['parts'] ?? [], $sizes);

            if ($changed['missing'] !== []) {
                return Response::error('Nothing was changed: the design has no '.implode(', ', $changed['missing']).'.');
            }

            $source = $changed['source'];
        }

        if (strlen($source) > DesignController::MAX_SOURCE) {
            return Response::error('The design would be too long to keep.');
        }

        if ($wrong = $this->problems($source)) {
            return $wrong;
        }

        $design->source = $source;

        if (isset($validated['title'])) {
            $design->title = $validated['title'];
        }

        if (array_key_exists('folder', $validated)) {
            $design->folder_id = $this->ensureFolderAt($owner, $validated['folder'] ?? '', $user)?->id;
        }

        $design->save();

        return Response::structured($this->answer($design->refresh(), $this->outline($design)));
    }
}
