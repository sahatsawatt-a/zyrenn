<?php

namespace App\Mcp\Tools\Devices;

use App\Support\Device\Devices;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;
use RuntimeException;

#[IsReadOnly]
#[Description(<<<'TEXT'
The Android phones and tablets plugged into this machine by USB, or connected over Wi-Fi
(connect-device): each by its serial, with its model, Android version, screen size, battery, and
whether it is ready -- one that is not says why, most often that "Allow USB debugging" has not been
tapped on it yet. A device check names one by its serial or model; look-at-screen and open-device
use one. For the app's admins.
TEXT)]
class ListDevices extends DeviceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        if (($refused = $this->refused($request)) !== null) {
            return $refused;
        }

        try {
            return Response::structured(['devices' => Devices::all()]);
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }
    }
}
