<?php

namespace App\Mcp\Tools\Devices;

use App\Support\Browser\BrowserCheck;
use App\Support\Browser\LivePages;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Do one step on a device open-device holds, there and once, and see what came of it and what is on the
screen now -- each field, button, switch and piece of writing by the name a step goes by. With "keep",
a step that works is added to the check the device was opened for; one that fails is not, and says
why. Several taps on one screen are quick: the screen is read once, until a step changes it.
TEXT)]
class DoDeviceStep extends DeviceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'held' => $schema->string()->max(40)->description('The device, as open-device gave it ("held").')->required(),
            'step' => $this->stepSchema($schema)->required(),
            'keep' => $schema->boolean()->default(false)->description('Add it to the check being built, once it has worked.'),
            'picture' => $schema->boolean()->default(false)->description('With a picture of the screen after it.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        if (($refused = $this->refused($request)) !== null) {
            return $refused;
        }

        $user = $this->targetUser($request);
        $id = trim((string) $request->get('held'));
        $suite = LivePages::suiteOf($user, $id);

        if (! LivePages::onDevice($user, $id)) {
            return Response::error('That is a page in the browser: use do-browser-step.');
        }

        if (! $user->can('update', $suite)) {
            return Response::error('Only the owners and editors of the suite\'s project can build on it.');
        }

        $validated = validator(['steps' => [$request->get('step')]], BrowserCheck::stepRules('steps'))->validate();

        try {
            $screen = LivePages::step($user, $id, $validated['steps'][0], (bool) $request->get('keep', false));
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }

        return $this->withPicture($screen, [
            'step' => BrowserCheck::say($validated['steps'][0]),
            'worked' => $screen['step']['ok'],
            'why' => $screen['step']['error'] ?? null,
            'kept' => (bool) ($screen['kept'] ?? false),
            ...$this->screenDescribed($screen),
        ], (bool) $request->get('picture', false));
    }
}
