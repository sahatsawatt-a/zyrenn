<?php

namespace App\Mcp\Tools\Graphics;

use App\Mcp\Tools\GraphicTool;
use App\Models\Graphic\Graphic;
use App\Support\Graphic\GraphicEdits;
use App\Support\Graphic\GraphicPages;
use App\Support\Graphic\GraphicSizes;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Make a graphic, as the Media app's design editor does: a post, a story, a poster, a card -- pages at one
size, each a "background" and "layers" from the back to the front. Everything is in the design's pixels;
a layer's "x" and "y" are its middle. The person can change all of it on its page.

- {kind: "text", text, x, y, size, width, font, colour, bold, align}: wraps at "width" and grows up and
  down from its middle. A line is about 1.1 of its "size" high, so leave room. Also italic, underline,
  strike, spacing (thousandths of the size), lineHeight, highlight and outline (colours, or "none").
- {kind: "shape", shape: rect|ellipse|triangle|star|line|arrow, x, y, width, height, fill, stroke,
  strokeWidth, radius}: a line or an arrow runs across its "width", turned by "angle", in its "stroke".
- {kind: "picture", src, x, y, width}: a picture in the same Drive. Also "filters": [{kind: blur|motion|
  sharpen|noise|pixelate|emboss|vignette|posterize|duotone, amount, size, angle, dark, light}].
- Any of them: angle, opacity, blend (multiply, screen, overlay, soft-light ...), name, hidden, locked,
  flipX, flipY, and "style": {shadow: {colour, opacity, blur, distance, angle}, glow: {colour, opacity,
  size}, outline: {colour, width}} -- each part as needed.

Use the space's brand kit (list-graphics) when it has one. Then look at it: get-graphic with "image".
export-graphic makes its PNG, JPG or PDF.
TEXT)]
class CreateGraphic extends GraphicTool
{
    protected function arguments(JsonSchema $schema): array
    {
        [$least, $most] = GraphicPages::SIDES;

        return [
            'name' => $schema->string()->max(255)->required(),
            'size' => $schema->string()->enum(array_keys(GraphicSizes::all()))->description('A usual size: '.implode(', ', array_map(
                fn (string $id, array $size) => "{$id} {$size['width']}x{$size['height']}",
                array_keys(GraphicSizes::all()),
                GraphicSizes::all(),
            )).'. Or give "width" and "height".'),
            'width' => $schema->integer()->min($least)->max($most),
            'height' => $schema->integer()->min($least)->max($most),
            'pages' => $schema->array()->max(GraphicPages::MOST)->items($schema->object([
                'background' => $this->backgroundArgument($schema),
                'layers' => $schema->array()->items($this->newLayer($schema)),
            ]))->description('Its pages in order. Left out, one white page.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);
        $user = $this->targetUser($request);
        [$least, $most] = GraphicPages::SIDES;
        $validated = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'size' => ['nullable', 'required_without_all:width,height', 'in:'.implode(',', array_keys(GraphicSizes::all()))],
            'width' => ['nullable', 'required_with:height', 'integer', "between:{$least},{$most}"],
            'height' => ['nullable', 'required_with:width', 'integer', "between:{$least},{$most}"],
            'pages' => ['nullable', 'array', 'min:1', 'max:'.GraphicPages::MOST],
            'pages.*' => ['array:background,layers'],
            'pages.*.background' => ['nullable', 'array'],
            'pages.*.layers' => ['nullable', 'array'],
            'pages.*.layers.*' => ['array'],
        ]);

        $size = isset($validated['width'])
            ? ['width' => (int) $validated['width'], 'height' => (int) $validated['height']]
            : array_intersect_key(GraphicSizes::all()[$validated['size']], ['width' => 0, 'height' => 0]);

        $graphic = (new Graphic)->ownedBy($owner, $user);
        $graphic->fill([
            ...$size,
            'name' => trim($validated['name']) ?: __('Untitled design'),
            // As given, not as validated: a layer's own fields are checked by its kind
            'pages' => isset($validated['pages'])
                ? (new GraphicEdits($owner, $size))->pages($request->get('pages'))
                : GraphicPages::starter($size['width'], $size['height']),
        ])->save();
        $this->pictured($graphic, null, $user);

        return Response::structured([
            ...$this->summary($graphic),
            'pages' => array_map(fn (array $page) => ['id' => $page['id'], 'layers' => array_column($page['layers']['items'], 'id')], $graphic->pages),
        ]);
    }
}
