<?php

namespace App\Mcp\Tools\Boards;

use App\Models\Board\Board;
use App\Support\FloorPlan\FromRooms;
use App\Support\FloorPlan\PlanItems;
use App\Support\FloorPlan\PlanSettings;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\ValidationException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Create a house: a floor plan drawn to scale, storey by storey -- walls, doors, windows, rooms with their
areas, stairs, furniture, fences and gates -- in the Floor plans app, with the house in 3D (to look round and walk
through) at its "house_url". Describe it by its rooms in "house" (see there); the walls are worked out
from where the rooms meet. It answers with each storey's rooms (with their ids) and how many of each piece it
has; get-floor-plan reads the pieces back, update-floor-plan adds to it or changes it. It is for planning and seeing a house, not a check of its structure, the law or cost.
TEXT)]
class CreateFloorPlan extends FloorPlanTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'title' => $schema->string()->max(255)->description('Its title. Left out, "Untitled house".'),
            'house' => $this->houseArgument($schema, 'The house, by its rooms.')->required(),
            'folder' => $this->folderArgument($schema, 'A folder of boards to put it in, by path; made if missing.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'title' => ['nullable', 'string', 'max:255'],
            'house' => ['required', 'array'],
            'house.storeys' => ['required', 'array', 'min:1', 'max:'.PlanSettings::MOST_STOREYS],
            'folder' => ['nullable', 'string', 'max:255'],
        ]);

        try {
            $built = FromRooms::build($validated['house']);
            $settings = PlanSettings::merge(null, $built['settings']);
            $items = PlanItems::clean($built['items'], array_column($settings['storeys'], 'id'));
        } catch (ValidationException $problem) {
            return Response::error(collect($problem->errors())->flatten()->first() ?? 'That house could not be made.');
        }

        $board = (new Board)->ownedBy($owner, $user);
        $board->title = trim((string) ($validated['title'] ?? '')) ?: 'Untitled house';
        $board->kind = Board::FLOOR_PLAN;
        $board->plan = $settings;
        $board->content = ['items' => $items];

        if (filled($validated['folder'] ?? null)) {
            $board->folder_id = $this->ensureFolderAt($owner, $validated['folder'], $user)?->getKey();
        }

        $board->save();

        return Response::structured($this->answer($board->refresh(), array_filter([
            'house_url' => route('houses.show', $board),
            // What it came to, not every piece: get-floor-plan reads those
            'storeys' => $this->summarised($items, $settings),
            'warnings' => ! empty($built['warnings']) ? $built['warnings'] : null,
        ])));
    }
}
