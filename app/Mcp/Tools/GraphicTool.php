<?php

namespace App\Mcp\Tools;

use App\Jobs\PictureGraphic;
use App\Models\Graphic\Graphic;
use App\Models\Owner;
use App\Models\User;
use App\Support\Graphic\GraphicEdits;
use App\Support\Graphic\GraphicLayers;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\JsonSchema\Types\Type;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;

/**
 * Base for the tools about graphics, the Media app's designs: a person's own
 * or a project's, kept in no folders. Their pages are read and changed by
 * GraphicEdits, under the rules the design editor saves by.
 */
abstract class GraphicTool extends SpaceTool
{
    /**
     * The one a tool asks for by its "ref_id", or the answer that it isn't there.
     */
    protected function asked(Request $request, bool $changes = false): Graphic|Response
    {
        $owner = $this->targetOwner($request, $changes);
        $ref = $request->validate(['ref_id' => ['required', 'string', 'max:16']])['ref_id'];

        return $owner->graphics()->where('ref_id', $ref)->first()
            ?? Response::error("Design {$ref} was not found: list-graphics lists this space's.");
    }

    protected function refIdArgument(JsonSchema $schema): Type
    {
        return $schema->string()->max(16)->description('The design\'s ref_id, as list-graphics gives it.')->required();
    }

    protected function edits(Graphic $graphic): GraphicEdits
    {
        return new GraphicEdits($graphic->owner(), ['width' => $graphic->width, 'height' => $graphic->height]);
    }

    /**
     * A page's id, named by number (1 is the first) or id; null when there is none.
     */
    protected function pageId(Graphic $graphic, string $named): ?string
    {
        $ids = array_map(fn (array $page) => (string) $page['id'], $graphic->pages);

        return in_array($named, $ids, true) ? $named : (ctype_digit($named) ? $ids[(int) $named - 1] ?? null : null);
    }

    /** Has its list's picture drawn again, when its first page isn't what it was. */
    protected function pictured(Graphic $graphic, ?string $before, User $user): void
    {
        if ($before !== self::first($graphic)) {
            PictureGraphic::dispatch($graphic->id, $user->id);
        }
    }

    protected static function first(Graphic $graphic): string
    {
        return (string) json_encode($graphic->pages[0]);
    }

    /**
     * A layer's fields, as one is made or changed.
     *
     * @return array<string, Type>
     */
    protected function layerArguments(JsonSchema $schema): array
    {
        return [
            'x' => $schema->number()->description('Its middle, from the left.'),
            'y' => $schema->number()->description('Its middle, from the top.'),
            'width' => $schema->number()->description('How wide; for words, where their lines wrap. A picture given only this or "height" keeps its shape.'),
            'height' => $schema->number()->description('A shape or a picture: how high.'),
            'angle' => $schema->number()->description('Turned clockwise, in degrees.'),
            'opacity' => $schema->number()->min(0)->max(1),
            'text' => $schema->string()->max(5000),
            'font' => $schema->string()->description('sans, serif, mono, round, modern (Inter), display (Prompt), elegant (Playfair Display), hand or marker; Thai in each.'),
            'size' => $schema->number()->description('Words: how high the letters are.'),
            'bold' => $schema->boolean(),
            'colour' => $schema->string()->description('Words: "#rrggbb".'),
            'align' => $schema->string()->enum(['left', 'center', 'right']),
            'shape' => $schema->string()->description('rect, ellipse, triangle, star, line or arrow.'),
            'fill' => $schema->string()->description('A shape: "#rrggbb" or "none".'),
            'stroke' => $schema->string()->description('A shape\'s line: "#rrggbb" or "none".'),
            'strokeWidth' => $schema->number(),
            'radius' => $schema->number()->description('A box\'s round corners.'),
            'src' => $schema->string()->max(64)->description('A picture in the same Drive: its ref_id or "/drive/files/<ref_id>".'),
            'position' => $schema->integer()->min(1)->description('Among the page\'s layers: 1 is at the back. New ones go in front.'),
        ];
    }

    protected function newLayer(JsonSchema $schema): Type
    {
        return $schema->object([
            'kind' => $schema->string()->enum(GraphicLayers::KINDS)->required(),
            ...$this->layerArguments($schema),
        ]);
    }

    protected function backgroundArgument(JsonSchema $schema): Type
    {
        return $schema->object([
            'colour' => $schema->string()->description('"#rrggbb"; white unless given.'),
            'fade' => $schema->string()->description('A second colour it fades to, top to bottom; "none" takes it off.'),
            'photo' => $schema->string()->max(64)->description('A picture in the same Drive, covering all of it; "none" takes it off.'),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    protected function summary(Graphic $graphic): array
    {
        return [
            'ref_id' => $graphic->ref_id,
            'project' => $graphic->project_id !== null ? $graphic->project?->ref_id : null,
            'name' => $graphic->name,
            'width' => $graphic->width,
            'height' => $graphic->height,
            'pages' => count($graphic->pages),
            'updated_at' => $graphic->updated_at?->toIso8601String(),
            'url' => route('graphics.show', $graphic),
        ];
    }

    /**
     * The space's brand kit, when it has one.
     *
     * @return array{colours: list<string>, fonts: list<string>, logos: list<array{src: string, name: string}>}|null
     */
    protected function brand(Owner $owner): ?array
    {
        $brand = $owner->brandKit()->first()?->content;

        return $brand === null || array_filter($brand) === [] ? null : $brand;
    }
}
