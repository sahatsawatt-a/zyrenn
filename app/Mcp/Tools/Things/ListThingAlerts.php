<?php

namespace App\Mcp\Tools\Things;

use App\Http\Controllers\Thing\ThingAlertController;
use App\Mcp\Tools\ThingTool;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('A thing\'s simple alerts (save-thing-alert), each with how it stands now ("state": since when its rule has held, whether it is told, when last), what alerts can watch ("readable": its readings by path, name and unit; or "offline"), and where they can go besides Zyrenn Chat ("connections": its owner\'s Telegram and LINE).')]
class ListThingAlerts extends ThingTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $thing = $this->asked($request);

        if ($thing instanceof Response) {
            return $thing;
        }

        return Response::structured(['ref_id' => $thing->ref_id, ...ThingAlertController::shown($thing)]);
    }
}
