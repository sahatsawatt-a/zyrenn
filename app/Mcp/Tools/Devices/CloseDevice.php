<?php

namespace App\Mcp\Tools\Devices;

use App\Support\Browser\LivePages;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Let go of a device open-device held: every setting the steps changed on it is put back, and it is
free for checks and for others again.
TEXT)]
class CloseDevice extends DeviceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'held' => $schema->string()->max(40)->description('The device, as open-device gave it ("held").')->required(),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        LivePages::close($this->targetUser($request), trim((string) $request->get('held')));

        return Response::structured(['closed' => true]);
    }
}
