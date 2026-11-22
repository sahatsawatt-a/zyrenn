<?php

namespace App\Mcp\Tools\Boards;

use App\Models\Board\Board;
use App\Support\FloorPlan\HouseViews;
use App\Support\Live\Collab;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Validation\Rule;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use RuntimeException;

#[Description(<<<'TEXT'
Get a house's floor plan, as much of it as you ask for. Start cheap: "parts": ["summary"] gives each storey's
rooms (id, name, use), how many walls, doors, windows, rooms, stairs, pieces of furniture, fences and gates it
has, how many of each piece, and where its walls reach -- with the roof, north and site. Then read only what you need: one
"storey", some "parts", what is "within" a box, or furniture of some "pieces". Each piece comes with its id for
update-floor-plan. Rooms' areas are worked out on the plan's page, from the walls round them. "image": true also
sends a picture of the plan as its printed sheet draws it, to see the layout; look-at-house shows it in 3D.
"house_url" is the house in 3D.
TEXT.' '.FloorPlanTool::TABLES)]
class GetFloorPlan extends FloorPlanTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'storey' => $schema->string()->description('One storey, by its id (the summary lists them). Left out, every storey, with the roof, north and site.'),
            'parts' => $schema->array()->items($schema->string()->enum(['summary', ...self::PARTS]))->description('What to read: "summary" alone for the cheap first read, or some of walls, openings (doors and windows), rooms, stairs, furniture, fences, gates (each on its fence). Left out, all of them -- or only furniture when "pieces" is given.'),
            'within' => $schema->array()->items($schema->number())->description('Only pieces whose middle is in this box, [x1, y1, x2, y2] in metres.'),
            'pieces' => $schema->array()->items($schema->string())->description('Only furniture of these pieces, e.g. ["stock-rack", "forklift"].'),
            'image' => $schema->boolean()->description('true: also a picture of the plan, as its printed sheet draws it -- walls, doors, rooms with names and areas, furniture, dimensions, to scale -- of "storey" (or the lowest).'),
            'phase' => $schema->integer()->description('With "image": the plan as it stands once this phase is built.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'storey' => ['nullable', 'string', 'max:40'],
            'parts' => ['nullable', 'array'],
            'parts.*' => ['string', Rule::in(['summary', ...self::PARTS])],
            'within' => ['nullable', 'array', 'size:4'],
            'within.*' => ['numeric'],
            'pieces' => ['nullable', 'array', 'max:100'],
            'pieces.*' => ['string', 'max:40'],
            'image' => ['nullable', 'boolean'],
            'phase' => ['nullable', 'integer', 'min:1', 'max:9'],
        ]);

        /** @var Board|null $board */
        $board = $this->find($owner, $validated['ref_id']);

        if (! $board) {
            return $this->notFound($validated['ref_id']);
        }

        // As everyone drawing on it has it now
        Collab::flush($board);
        $board->refresh();
        $settings = $this->settingsOf($board);
        $items = array_values(array_filter($board->content['items'] ?? [], 'is_array'));
        $storey = $validated['storey'] ?? null;

        if ($storey !== null && ! in_array($storey, array_column($settings['storeys'], 'id'), true)) {
            return Response::error("No storey is \"{$storey}\": this plan has ".implode(', ', array_column($settings['storeys'], 'id')).'.');
        }

        $parts = array_values(array_unique($validated['parts'] ?? [])) ?: null;
        $pieces = isset($validated['pieces']) ? array_values(array_map('strval', $validated['pieces'])) : null;
        $answer = [...$this->summary($board), 'house_url' => route('houses.show', $board)];

        $structured = $parts !== null && in_array('summary', $parts, true)
            ? [...$answer, ...$this->wholeOf($settings), 'storeys' => $this->summarised($items, $settings, $storey)]
            : null;

        if ($structured === null) {
            $structured = [
                ...$answer,
                ...($storey === null ? $this->wholeOf($settings) : []),
                'storeys' => $this->described($items, $settings, [
                    'storey' => $storey,
                    'parts' => $parts ?? ($pieces !== null ? ['furniture'] : null),
                    'within' => isset($validated['within']) ? array_map('floatval', array_values($validated['within'])) : null,
                    'pieces' => $pieces,
                ]),
            ];
        }

        if (! ($validated['image'] ?? false)) {
            return Response::structured($structured);
        }

        // The picture is a help, not the answer: if it can't be drawn, say so and answer anyway
        try {
            $plan = HouseViews::look($board, array_filter([
                'plan' => true,
                'storey' => $storey,
                'phase' => $validated['phase'] ?? null,
            ], fn ($value) => $value !== null))['plan'];
        } catch (ConnectionException|RuntimeException $e) {
            report($e);
            $plan = null;
        }

        return Response::make([
            Response::text($plan === null
                ? 'The plan could not be drawn just now; its pieces are below.'
                : "\"{$board->title}\", its plan as the printed sheet draws it".(isset($validated['phase']) ? " once phase {$validated['phase']} is built" : '').'.'),
            ...($plan === null ? [] : [Response::image($plan, 'image/jpeg')]),
        ])->withStructuredContent($structured);
    }
}
