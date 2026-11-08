<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\ServerUsb;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description('The boards plugged into this machine\'s own USB -- the server Zyrenn runs on, not the user\'s computer -- each by its port ("/dev/ttyUSB0") and its maker\'s id for it. For flash-thing and thing-serial. Admins only. A board on another computer is set up from its thing\'s page in a browser there (On USB).')]
class ListUsbBoards extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        if (! ServerUsb::allowed($this->targetUser($request))) {
            return Response::error('Only an admin reaches the boards on this machine\'s USB.');
        }

        try {
            return Response::structured(['boards' => ServerUsb::boards()]);
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }
    }
}
