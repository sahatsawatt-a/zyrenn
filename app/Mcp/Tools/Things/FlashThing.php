<?php

namespace App\Mcp\Tools\Things;

use App\Mcp\Tools\ThingTool;
use App\Support\Things\Network;
use App\Support\Things\ServerUsb;
use App\Support\Things\ThingProblem;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Write a thing's program (get-thing-sketch) to a board plugged into this machine's own USB
(list-usb-boards): compiled on the server with its secret in, written with esptool (an ESP32) or
avrdude (an Uno), and the board started again running it -- what it ran before is gone. Answers
"ok" and the writer's last words, or the sketch's "errors" when it doesn't compile. An ESP32 then
needs its Wi-Fi: thing-serial "wifi". Admins only.
TEXT)]
class FlashThing extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->required()->description('The thing, by ref_id (list-things).'),
            'port' => $schema->string()->max(32)->required()->description('The board\'s port, as list-usb-boards gives it ("/dev/ttyUSB0").'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request, changes: true);

        if (! ServerUsb::allowed($this->targetUser($request))) {
            return Response::error('Only an admin writes to a board on this machine\'s USB.');
        }

        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'port' => ['required', 'string', 'regex:#^/dev/tty(USB|ACM)[0-9]{1,2}$#'],
        ]);
        $thing = $this->thing($owner, $validated['ref_id']);

        if ($thing === null) {
            return Response::error("Thing {$validated['ref_id']} was not found.");
        }

        try {
            return Response::structured(['ref_id' => $thing->ref_id, 'port' => $validated['port'], ...ServerUsb::flash($thing, Network::here(), $validated['port'])]);
        } catch (ThingProblem|RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }
    }
}
