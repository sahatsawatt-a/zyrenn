<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\ServerUsb;
use App\Support\Things\ThingProblem;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Talk to a board on this machine's own USB (list-usb-boards) as its serial monitor does, at 115200:
send it one line (or none), then read what it prints for "seconds" (2 unless said, 10 at most).
The sketch Zyrenn makes takes: status, read, stop, test <part>, forget, or a JSON message. "wifi"
{"name", "password"} gives it its Wi-Fi (join name | password); the password goes to the board only
and is never in the answer. Admins only.
TEXT)]
class ThingSerial extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'port' => $schema->string()->max(32)->required()->description('The board\'s port ("/dev/ttyUSB0").'),
            'send' => $schema->string()->max(512)->description('One line to send it first.'),
            'wifi' => $schema->object()->description('Its Wi-Fi to give it: {"name", "password"} (no password for an open network).'),
            'seconds' => $schema->number()->min(0.2)->max(ServerUsb::MOST_LISTEN)->description('How long to read what it prints. 2 unless said.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        if (! ServerUsb::allowed($this->targetUser($request))) {
            return Response::error('Only an admin reaches the boards on this machine\'s USB.');
        }

        $validated = $request->validate([
            'port' => ['required', 'string', 'regex:#^/dev/tty(USB|ACM)[0-9]{1,2}$#'],
            'send' => ['sometimes', 'nullable', 'string', 'max:512', 'not_regex:/[\r\n]/'],
            'wifi' => ['sometimes', 'array'],
            'wifi.name' => ['required_with:wifi', 'string', 'max:32'],
            'wifi.password' => ['sometimes', 'nullable', 'string', 'max:63'],
            'seconds' => ['sometimes', 'numeric', 'min:0.2', 'max:'.ServerUsb::MOST_LISTEN],
        ]);

        try {
            $send = isset($validated['wifi'])
                ? ServerUsb::joinLine($validated['wifi']['name'], (string) ($validated['wifi']['password'] ?? ''))
                : ($validated['send'] ?? null);

            return Response::structured(['port' => $validated['port'], ...ServerUsb::serial($validated['port'], $send, (float) ($validated['seconds'] ?? 2))]);
        } catch (ThingProblem|RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }
    }
}
