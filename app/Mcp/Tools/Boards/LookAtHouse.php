<?php

namespace App\Mcp\Tools\Boards;

use App\Models\Board\Board;
use App\Support\FloorPlan\HouseViews;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Http\Client\ConnectionException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
See a house in 3D as a person there would, to check it looks right: one picture of up to 10 views, each
numbered and named, drawn by the app's own 3D. "room" (a name or id): from each of its corners across it,
from its middle looking up at the ceiling (a gap between a partition and the ceiling shows there), and from
above with the roof off -- with its ceiling height, its walls' height and its area said back. "views": points
to stand at, [x, y] in metres (x east, y north, as get-floor-plan reads), looking at a point ("look") or a
compass way ("toward", 0 north, 90 east), at an eye "height" (1.6 m). "outside": from the four corners, low,
as from across the road. "phase": as it stands once that phase is built. "above": the storey from over it, the roof off. Nothing asked: the outside. Drawn without a graphics
card: a big house takes up to a couple of minutes.
TEXT)]
class LookAtHouse extends FloorPlanTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'room' => $schema->string()->description('A room, by its name or its id: its corners, its ceiling, and from above.'),
            'views' => $schema->array()->items($schema->object([
                'at' => $schema->array()->items($schema->number())->required()->description('Where to stand, [x, y] in metres.'),
                'look' => $schema->array()->items($schema->number())->description('A point to look at, [x, y].'),
                'toward' => $schema->number()->description('Or a compass way to look: 0 north, 90 east.'),
                'height' => $schema->number()->description('Eye height, metres; 1.6 if left out.'),
                'storey' => $schema->string()->description('The storey stood on, by id.'),
                'name' => $schema->string()->description('What to call it on the picture.'),
            ]))->description('Points to look from.'),
            'outside' => $schema->boolean()->description('true: also from round the outside.'),
            'above' => $schema->boolean()->description('true: the storey from above, the roof off; with "room", false leaves its view from above out.'),
            'storey' => $schema->string()->description('The storey for "above" and "views", by id; left out, the lowest.'),
            'phase' => $schema->integer()->description('As it stands once this phase is built (pieces have a "phase", 1 if none); left out, all of it.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'room' => ['nullable', 'string', 'max:120'],
            'views' => ['nullable', 'array', 'max:10'],
            'views.*.at' => ['required', 'array', 'size:2'],
            'views.*.at.*' => ['numeric'],
            'views.*.look' => ['nullable', 'array', 'size:2'],
            'views.*.look.*' => ['numeric'],
            'views.*.toward' => ['nullable', 'numeric'],
            'views.*.height' => ['nullable', 'numeric', 'min:0.2', 'max:40'],
            'views.*.storey' => ['nullable', 'string', 'max:40'],
            'views.*.name' => ['nullable', 'string', 'max:80'],
            'outside' => ['nullable', 'boolean'],
            'above' => ['nullable', 'boolean'],
            'storey' => ['nullable', 'string', 'max:40'],
            'phase' => ['nullable', 'integer', 'min:1', 'max:9'],
        ]);

        /** @var Board|null $board */
        $board = $this->find($owner, $validated['ref_id']);

        if (! $board) {
            return $this->notFound($validated['ref_id']);
        }

        $ask = array_filter([
            'room' => $validated['room'] ?? null,
            'views' => isset($validated['views']) ? array_map(fn (array $view) => array_filter([
                'at' => array_map('floatval', array_values($view['at'])),
                'look' => isset($view['look']) ? array_map('floatval', array_values($view['look'])) : null,
                'toward' => isset($view['toward']) ? (float) $view['toward'] : null,
                'height' => isset($view['height']) ? (float) $view['height'] : null,
                'storey' => $view['storey'] ?? null,
                'name' => $view['name'] ?? null,
            ], fn ($value) => $value !== null), $validated['views']) : null,
            'outside' => $validated['outside'] ?? null,
            'above' => $validated['above'] ?? null,
            'storey' => $validated['storey'] ?? null,
            'phase' => $validated['phase'] ?? null,
        ], fn ($value) => $value !== null);

        try {
            $looked = HouseViews::look($board, $ask);
        } catch (ConnectionException|RuntimeException $e) {
            return Response::error('The house could not be pictured: '.$e->getMessage());
        }

        if ($looked['jpeg'] === null) {
            return Response::error('The house could not be pictured: nothing was drawn.');
        }

        $answer = array_filter([
            ...$this->summary($board),
            'house_url' => route('houses.show', $board),
            'room' => $looked['room'],
            'views' => $looked['views'],
        ], fn ($value) => $value !== null);

        return Response::make([
            Response::text("\"{$board->title}\" in 3D: ".count($looked['views']).' views, numbered on the picture.'),
            Response::image($looked['jpeg'], 'image/jpeg'),
        ])->withStructuredContent($answer);
    }
}
