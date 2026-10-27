<?php

namespace App\Mcp\Tools\Devices;

use App\Support\Device\Devices;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Connect an Android device over the Wi-Fi rather than USB: on the device, Developer options >
Wireless debugging. The first time, "Pair device with pairing code" shows an address and a code: give
both to pair it. Then give the address the Wireless debugging screen itself shows (its port differs)
to connect. It is then in list-devices like one on USB. For the app's admins.
TEXT)]
class ConnectDevice extends DeviceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'address' => $schema->string()->max(80)->description('As the device shows it: "192.168.1.20:41235".')->required(),
            'code' => $schema->string()->max(10)->description('The six-digit pairing code, to pair it first; left out, it is only connected to.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        if (($refused = $this->refused($request)) !== null) {
            return $refused;
        }

        try {
            return Response::structured(Devices::connect(trim((string) $request->get('address')), $request->get('code')));
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }
    }
}
