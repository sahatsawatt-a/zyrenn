<?php

namespace App\Mcp\Tools\Graphics;

use App\Mcp\Tools\GraphicTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;

#[IsDestructive]
#[Description('Permanently delete a graphic. Files exported from it, and the pictures in it, stay in the Drive.')]
class DeleteGraphic extends GraphicTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return ['ref_id' => $this->refIdArgument($schema)];
    }

    public function handle(Request $request): Response
    {
        $graphic = $this->asked($request, changes: true);

        if ($graphic instanceof Response) {
            return $graphic;
        }

        $graphic->delete();

        return Response::text("Deleted design {$graphic->ref_id} (\"{$graphic->name}\").");
    }
}
