<?php

namespace App\Mcp\Tools\Devices;

use App\Support\Device\DeviceCheck;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description(<<<'TEXT'
What is on an Android device's screen now, without touching it: the app in front, and each field,
button, switch and piece of writing by the very name a device step's "target" would give it, with a
picture of the screen. For the app's admins.
TEXT)]
class LookAtScreen extends DeviceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'device' => $schema->string()->max(64)->description('Its serial or model (list-devices); left out, the one plugged in.'),
            'picture' => $schema->boolean()->default(true)->description('With a picture of the screen.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        if (($refused = $this->refused($request)) !== null) {
            return $refused;
        }

        try {
            $screen = DeviceCheck::look($request->get('device'));
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }

        return $this->withPicture($screen, $this->screenDescribed($screen), (bool) $request->get('picture', true));
    }
}
