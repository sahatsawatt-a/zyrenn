<?php

namespace App\Mcp\Tools\Graphics;

use App\Mcp\Tools\GraphicTool;
use App\Support\Graphic\GraphicPages;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change a graphic a part at a time, by the ids get-graphic gives; only what is sent changes, and if one
change can't be made, none are. Layers are written as create-graphic says.

- "update_layers": [{id, and the fields to change}]; a "position" moves it among its page's layers, 1
  at the back. "add_layers": [{page, kind, ...}]. "delete_layers": [ids].
- "update_pages": [{page, background, position}]: a background changes by what it is given.
  "add_pages": [{background, layers, position, copy_of}]: "copy_of" starts it as that page was left by
  this call's other changes. "delete_pages": [pages].

A page is its number, as the design was before this call, or its id. Someone with the design open sees
the change, or, with unsaved changes of their own, is asked which to keep. Then look at it: get-graphic
with "image".
TEXT)]
class UpdateGraphic extends GraphicTool
{
    private const PARTS = ['add_pages', 'update_pages', 'delete_pages', 'add_layers', 'update_layers', 'delete_layers'];

    protected function arguments(JsonSchema $schema): array
    {
        // Each use its own: required() marks the type it is called on
        $page = fn () => $schema->string()->max(40)->description('A page: its number (1 is the first) or id.');
        $position = fn () => $schema->integer()->min(1)->max(GraphicPages::MOST)->description('Where among the pages: 1 is first.');

        return [
            'ref_id' => $this->refIdArgument($schema),
            'name' => $schema->string()->max(255),
            'update_layers' => $schema->array()->items($schema->object(['id' => $schema->string()->max(40)->required(), ...$this->layerArguments($schema)])),
            'add_layers' => $schema->array()->items($schema->object([
                'page' => $page(),
                'kind' => $schema->string()->enum(['text', 'shape', 'picture'])->required(),
                ...$this->layerArguments($schema),
            ])),
            'delete_layers' => $schema->array()->items($schema->string()->max(40)),
            'update_pages' => $schema->array()->items($schema->object(['page' => $page()->required(), 'background' => $this->backgroundArgument($schema), 'position' => $position()])),
            'add_pages' => $schema->array()->items($schema->object([
                'background' => $this->backgroundArgument($schema),
                'layers' => $schema->array()->items($this->newLayer($schema)),
                'position' => $position(),
                'copy_of' => $page(),
            ])),
            'delete_pages' => $schema->array()->items($page()),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $graphic = $this->asked($request, changes: true);

        if ($graphic instanceof Response) {
            return $graphic;
        }

        $position = ['nullable', 'integer', 'min:1'];
        $validated = $request->validate([
            'name' => ['sometimes', 'string', 'max:255'],
            ...array_fill_keys(self::PARTS, ['sometimes', 'array', 'max:500']),
            'update_layers.*' => ['array'],
            'update_layers.*.id' => ['required', 'max:40'],
            'update_layers.*.position' => $position,
            'add_layers.*' => ['array'],
            'add_layers.*.position' => $position,
            'delete_layers.*' => ['required', 'max:40'],
            'update_pages.*' => ['array:page,background,position'],
            'update_pages.*.page' => ['required', 'max:40'],
            'update_pages.*.position' => $position,
            'add_pages.*' => ['array:background,layers,position,copy_of'],
            'add_pages.*.layers' => ['nullable', 'array'],
            'add_pages.*.position' => $position,
            'delete_pages.*' => ['required', 'max:40'],
        ]);

        // As given, not as validated: a layer's own fields are checked by its kind
        $changes = array_filter(array_map(fn (string $part) => $request->get($part), array_combine(self::PARTS, self::PARTS)));

        if ($changes === [] && ! isset($validated['name'])) {
            return Response::error('Nothing to change was sent.');
        }

        $before = self::first($graphic);
        $made = $this->edits($graphic)->apply($graphic, $changes);
        $graphic->pages = $made['pages'];

        if (isset($validated['name'])) {
            $graphic->name = trim($validated['name']) ?: __('Untitled design');
        }

        $graphic->save();
        $this->pictured($graphic, $before, $this->targetUser($request));

        return Response::structured([
            ...$this->summary($graphic),
            ...array_filter(['new_pages' => $made['new_pages'], 'new_layers' => $made['new_layers']]),
        ]);
    }
}
