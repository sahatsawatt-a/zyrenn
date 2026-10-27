<?php

namespace App\Mcp\Tools\Devices;

use App\Support\Browser\BrowserCheck;
use App\Support\Browser\LivePages;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Hold an Android device to build a device check on it step by step, as a person tapping through an app
would: do-device-step does each next step there, once, and answers with what is on the screen then.
Give "check" to build on that check of the suite -- its steps so far are done first, and do-device-step
with "keep" adds each step that works to it (a device check of that name is made, from "steps", when
there is none). Or give only "steps" to try something without keeping it.

A device's steps: "launch" an app (text: its package, e.g. "fbms.app", or package/activity -- it is
closed and opened fresh), "install" one (file: an .apk in the Drive), "clear" an app's data (text: its
package), "set" the device (target: airplane, wifi, rotation, width or touches; text: on/off,
portrait/landscape/auto, phone/reset), and as in the browser "click" (a tap), "type" (into a field by
its label), "scroll" (to a thing, or a screen down), "back", "press" (Enter, Back, Home, ...), "see",
"gone" and "shot". Every setting changed is put back when the device is closed.

One held device a user, and the device is theirs alone meanwhile: close-device lets it go (it is let go
after five quiet minutes too). For the app's admins.
TEXT)]
class OpenDevice extends DeviceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'suite' => $schema->string()->max(200)->description('The suite\'s ref_id or name: its hidden values are what {{name}} types.')->required(),
            'check' => $schema->string()->max(200)->description('The device check to build on, by name.'),
            'steps' => $schema->array()->items($this->stepSchema($schema))->description('What to do first, e.g. [{"do": "launch", "text": "fbms.app"}]. Left out with "check", the check\'s own steps.'),
            'device' => $schema->string()->max(64)->description('Its serial or model (list-devices). Left out, the check\'s own, or the one plugged in.'),
            'log_tag' => $schema->string()->max(64)->description('For a check made here: the tag the app logs its own lines under, kept with each run.'),
            'picture' => $schema->boolean()->default(false)->description('With a picture of the screen.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        if (($refused = $this->refused($request)) !== null) {
            return $refused;
        }

        $user = $this->targetUser($request);
        $suite = $this->suiteCalled($this->targetOwner($request, changes: true), trim((string) $request->get('suite')));
        $title = trim((string) $request->get('check', ''));
        $given = $request->get('steps');
        $check = $title === '' ? null : collect($suite->checks)->firstWhere('title', $title);

        if ($given !== null) {
            validator(['steps' => $given], BrowserCheck::stepRules('steps', complete: false))->validate();
        }

        if ($check !== null && ! isset($check['device'])) {
            return Response::error("\"{$title}\" is a browser check: build on it with open-browser-page.");
        }

        $device = $request->get('device') ?? $check['device'] ?? 'any';

        if ($title !== '' && $check === null) {
            if (! is_array($given)) {
                return Response::error("\"{$suite->title}\" has no check called \"{$title}\": give \"steps\" to start it with.");
            }

            $check = array_filter([
                'id' => Str::lower(Str::random(8)),
                'title' => $title,
                'device' => $device,
                'log_tag' => $request->get('log_tag'),
                'steps' => $given,
            ], fn ($part) => $part !== null && $part !== '');
            $suite->take(['checks' => [...$suite->checks, $check]])->save();
        }

        $steps = $check !== null && $given === null ? $check['steps'] : ($given ?? []);

        try {
            $screen = LivePages::open($user, $suite, array_values($steps), check: $check['id'] ?? null, title: $title, device: $device);
        } catch (RuntimeException $problem) {
            return Response::error($problem->getMessage());
        }

        return $this->withPicture($screen, [
            'held' => $screen['id'],
            'building' => $check === null ? null : $this->checkDescribed($this->checkCalled($suite, $check['title'])),
            ...$this->screenDescribed($screen),
        ], (bool) $request->get('picture', false));
    }
}
