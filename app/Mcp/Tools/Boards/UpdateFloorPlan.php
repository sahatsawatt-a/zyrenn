<?php

namespace App\Mcp\Tools\Boards;

use App\Models\Board\Board;
use App\Support\FloorPlan\FromRooms;
use App\Support\FloorPlan\Furniture;
use App\Support\FloorPlan\PlanItems;
use App\Support\FloorPlan\PlanMistakes;
use App\Support\FloorPlan\PlanSettings;
use App\Support\FloorPlan\RoomTypes;
use App\Support\FloorPlan\WallMerge;
use App\Support\Live\Collab;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Validation\ValidationException;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Change a house's floor plan, live with anyone drawing on it: "add" rooms, doors, windows, stairs,
furniture, fences and gates described as create-floor-plan's "house" (a storey by its id, or a new id for a storey above
the top one; rooms against walls already there share them; doors go on any wall, gates on any fence); "remove" pieces by
id (a wall takes its doors and windows with it, a fence its gates); "change" pieces by id; "merge_walls" -- walls lying
on each other made one; and "settings" -- the roof,
north, the site, storeys' names and heights. In metres, x east and y north, as get-floor-plan reads it.
Several pieces change in one call (e.g. "height_cm" on many walls at once). It answers with the ids added, changed
and removed, and the pieces added and changed as get-floor-plan's tables -- not the whole plan.
TEXT.' '.FloorPlanTool::TABLES)]
class UpdateFloorPlan extends FloorPlanTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $this->refIdArgument($schema),
            'add' => $this->houseArgument($schema, 'What to add, as a house is described.'),
            'remove' => $schema->array()->items($schema->string())->description('Pieces to take away, by id.'),
            'change' => $schema->array()->items($schema->object([
                'id' => $schema->string()->required(),
                'a' => $schema->array()->items($schema->number())->description('A wall or fence: its a end, [x, y]. A fence joined to it is not moved with it: move its end too.'),
                'b' => $schema->array()->items($schema->number())->description('A wall or fence: its b end, [x, y].'),
                'thickness_cm' => $schema->number()->description('A wall or fence: how thick.'),
                'height_cm' => $schema->number()->description('A wall or fence: how tall; 0 for as its storey (a fence: its style\'s usual).'),
                'outside' => $schema->boolean()->description('A wall: an outside wall.'),
                'piers' => $schema->integer()->description('A wall: how many columns are cast in it, spaced evenly end to end (its frame\'s piles); 0 for none.'),
                'at' => $schema->array()->items($schema->number())->description('A door, window or gate: its middle moved along its wall or fence to the point nearest this [x, y].'),
                'width' => $schema->number()->description('A door, window, gate or piece of furniture: how wide, m.'),
                'height' => $schema->number()->description('A door, window or gate: how tall, m.'),
                'sill' => $schema->number()->description('A window: its sill off the floor, m.'),
                'style' => $schema->string()->description('A door, window or gate: how it opens; a fence: mesh, palisade or hedge.'),
                'flip' => $schema->boolean()->description('A door or gate: open to the other side.'),
                'name' => $schema->string()->description('A room: its name.'),
                'use' => $schema->string()->description('A room: what it is used as.'),
                'floor' => $schema->string()->description('A room: what its floor is.'),
                'ceiling_cm' => $schema->number()->description('A room: a ceiling of its own, cm above its floor (180 to 1000); 0 for as its storey.'),
                'move_to' => $schema->array()->items($schema->number())->description('A room\'s name, a stair or a piece of furniture: its middle to [x, y].'),
                'turn' => $schema->number()->description('A stair or a piece of furniture: degrees clockwise.'),
                'facing' => $schema->string()->enum(['north', 'east', 'south', 'west'])->description('A piece of furniture: the way its front looks -- the side one sits or stands at, a sign\'s face. Kept in its place.'),
            ]))->description('Pieces changed by id, only what is said.'),
            'merge_walls' => $schema->array()->items($schema->string())->description('Walls lying on each other (a room\'s wall drawn along a warehouse\'s) made one: these walls by id and whatever lies on them, or ["all"] for every wall on the plan. The outside, then the thicker, then the longer is kept; the other is cut back to what it doesn\'t cover, its doors and windows moved into the kept one and the walls meeting it carried onto its line. Done after add, remove and change.'),
            'settings' => $schema->object()->description('{"roof"?: {kind, pitch, overhang, finish, along}, "north"?, "site"?: {lat, lng}, "storeys"?: [{id, name?, height? (m)}] -- renamed, or made taller or lower floor to floor (the storeys above move with it)}.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);
        $validated = $request->validate([
            'ref_id' => ['required', 'string', 'max:16'],
            'add' => ['nullable', 'array'],
            'remove' => ['nullable', 'array', 'max:'.PlanItems::MOST],
            'remove.*' => ['string', 'max:40'],
            'change' => ['nullable', 'array', 'max:'.PlanItems::MOST],
            'change.*.id' => ['required', 'string', 'max:40'],
            'settings' => ['nullable', 'array'],
            'merge_walls' => ['nullable', 'array', 'max:'.PlanItems::MOST],
            'merge_walls.*' => ['string', 'max:40'],
        ]);

        /** @var Board|null $board */
        $board = $this->find($owner, $validated['ref_id']);

        if (! $board) {
            return $this->notFound($validated['ref_id']);
        }

        Collab::flush($board);
        $board->refresh();
        $all = array_values(array_filter($board->content['items'] ?? [], 'is_array'));
        $settings = $this->settingsOf($board);

        try {
            if (! empty($validated['settings'])) {
                $settings = $this->changedSettings($settings, $validated['settings']);
            }

            // Taken away, a wall's doors and windows with it, a fence's gates
            $gone = array_flip($validated['remove'] ?? []);

            foreach ($all as $item) {
                if (isset($gone[$item['plan']['wall'] ?? ''])) {
                    $gone[$item['id']] = true;
                }
            }

            $missing = array_diff(array_keys($gone), array_column($all, 'id'));

            if ($missing !== []) {
                return Response::error('No piece of this plan is '.implode(', ', $missing).'.');
            }

            /** @var list<array<string, mixed>> $kept */
            $kept = array_values(array_filter($all, fn ($item) => ! isset($gone[$item['id']])));
            $changed = [];

            // As sent: what was validated of each is only its id
            foreach (array_values((array) $request->get('change', [])) as $change) {
                $at = array_search($change['id'], array_column($kept, 'id'), true);

                if ($at === false) {
                    return Response::error("No piece of this plan is \"{$change['id']}\".");
                }

                $kept[$at] = $this->changed($kept[$at], $change, $kept);
                $changed[$change['id']] = true;
            }

            $added = [];

            if (! empty($validated['add'])) {
                // New ids, never one just taken away: the live copy sets the
                // new pieces before it deletes the old
                $built = FromRooms::build($validated['add'], $kept, $settings, array_column($all, 'id'));
                $settings = PlanSettings::merge($settings, ['storeys' => $built['settings']['storeys']]);
                $added = $built['items'];
            }

            $plan = array_values(array_filter([...$kept, ...$added], fn ($item) => in_array($item['kind'] ?? null, PlanItems::KINDS, true)));
            $others = array_values(array_filter($kept, fn ($item) => ! in_array($item['kind'] ?? null, PlanItems::KINDS, true)));
            $cleaned = PlanItems::clean($plan, array_column($settings['storeys'], 'id'));

            // Walls lying on each other made one, after the rest
            if (! empty($validated['merge_walls'])) {
                $merged = $this->merged($cleaned, $validated['merge_walls'], array_column($all, 'id'));
                $cleaned = $merged['items'];

                foreach ($merged['removed'] as $id) {
                    $gone[$id] = true;
                }

                foreach ($merged['changed'] as $id) {
                    $changed[$id] = true;
                }
            }
        } catch (ValidationException $problem) {
            return Response::error(collect($problem->errors())->flatten()->first() ?? 'That change could not be made.');
        }

        // Each piece as the plan keeps it, its drawing's look kept as it was
        $before = array_column($all, null, 'id');
        $cleaned = array_map(fn ($item) => isset($before[$item['id']]) && ! isset($changed[$item['id']]) ? $before[$item['id']] : [...($before[$item['id']] ?? []), ...$item], $cleaned);
        $addedIds = array_column($added, 'id');
        $set = array_values(array_filter($cleaned, fn ($item) => isset($changed[$item['id']]) || in_array($item['id'], $addedIds, true)));

        $live = Collab::apply($board, [
            ['do' => 'set', 'items' => $set],
            ['do' => 'delete', 'ids' => array_keys($gone)],
        ], $user);

        if ($live === null) {
            $board->content = [...($board->content ?? []), 'items' => [...$others, ...$cleaned]];
        }

        $board->plan = $settings;
        $board->save();
        $board->refresh();

        $warnings = PlanMistakes::find($cleaned, $settings);

        // Only what this call did: the rest is as get-floor-plan read it
        return Response::structured([
            'ref_id' => $board->ref_id,
            'url' => $this->urlOf($board),
            'house_url' => route('houses.show', $board),
            'added' => $addedIds,
            'changed' => array_keys($changed),
            'removed' => array_keys($gone),
            ...(! empty($validated['settings']) ? [...$this->wholeOf($settings), 'storey_settings' => ['columns' => ['id', 'name', 'elevation', 'height'], 'rows' => array_map(fn ($storey) => [$storey['id'], $storey['name'], round($storey['elevation'] / 100, 2), round($storey['height'] / 100, 2)], $settings['storeys'])]] : []),
            'storeys' => $this->described(array_values(array_filter($board->content['items'] ?? [], 'is_array')), $settings, ['ids' => [...$addedIds, ...array_keys($changed)]]),
            ...($warnings !== [] ? ['warnings' => $warnings] : []),
        ]);
    }

    /**
     * The plan's walls lying on each other made one (WallMerge): those asked
     * and whatever lies on them, or all; storey by storey.
     *
     * @param  list<array<string, mixed>>  $items
     * @param  list<string>  $asked
     * @param  list<string>  $taken  ids not to give again
     * @return array{items: list<array<string, mixed>>, removed: list<string>, changed: list<string>}
     */
    private function merged(array $items, array $asked, array $taken): array
    {
        $ids = array_column($items, 'id');
        $all = in_array('all', $asked, true);
        $unknown = $all ? [] : array_diff($asked, $ids);

        if ($unknown !== []) {
            throw ValidationException::withMessages(['merge_walls' => 'No wall of this plan is '.implode(', ', $unknown).'.']);
        }

        $used = array_flip([...$taken, ...$ids]);
        $newId = function () use (&$used): string {
            $n = 1;

            while (isset($used['w'.$n])) {
                $n++;
            }

            $used['w'.$n] = true;

            return 'w'.$n;
        };
        $removed = [];
        $changed = [];
        $storeys = array_unique(array_map(fn (array $item) => (string) ($item['plan']['storey'] ?? ''), $items));

        foreach ($storeys as $storey) {
            $walls = [];
            $gaps = [];

            foreach ($items as $item) {
                if (($item['plan']['storey'] ?? '') !== $storey) {
                    continue;
                }

                if ($item['kind'] === 'wall') {
                    $walls[$item['id']] = $item['plan'];
                } elseif (in_array($item['kind'], ['door', 'window'], true)) {
                    $gaps[$item['id']] = $item['plan'];
                }
            }

            $merged = WallMerge::merge($walls, $gaps, $newId, $all ? null : array_fill_keys($asked, true));

            if ($merged['merges'] === 0) {
                continue;
            }

            $gone = array_flip($merged['removed']);
            $hosts = [...array_diff_key($walls, $gone), ...$merged['changed'], ...$merged['added']];
            $items = array_values(array_filter($items, fn (array $item) => ! isset($gone[$item['id']])));

            foreach ($items as $at => $item) {
                if (isset($merged['changed'][$item['id']])) {
                    $items[$at] = [...$item, ...PlanItems::wallBox($merged['changed'][$item['id']]), 'plan' => $merged['changed'][$item['id']]];
                    $changed[] = $item['id'];
                } elseif (isset($merged['openings'][$item['id']])) {
                    $plan = $merged['openings'][$item['id']];
                    $items[$at] = [...$item, ...PlanItems::openingBox($hosts[$plan['wall']], $plan), 'plan' => $plan];
                    $changed[] = $item['id'];
                }
            }

            foreach ($merged['added'] as $id => $wall) {
                $items[] = RoomTypes::asBoardItem(['id' => (string) $id, 'kind' => 'wall', ...PlanItems::wallBox($wall), 'rotation' => 0, 'text' => '', 'plan' => $wall]);
                $changed[] = (string) $id;
            }

            $removed = [...$removed, ...$merged['removed']];
        }

        return ['items' => $items, 'removed' => $removed, 'changed' => $changed];
    }

    /**
     * @param  array<string, mixed>  $settings
     * @param  array<string, mixed>  $changes
     * @return array<string, mixed>
     */
    private function changedSettings(array $settings, array $changes): array
    {
        $storeys = $settings['storeys'];

        foreach ((array) ($changes['storeys'] ?? []) as $storey) {
            $at = array_search($storey['id'] ?? null, array_column($storeys, 'id'), true);

            if ($at === false) {
                throw ValidationException::withMessages(['settings' => 'No storey is "'.($storey['id'] ?? '').'": add one with "add".']);
            }

            if (isset($storey['name'])) {
                $storeys[$at]['name'] = (string) $storey['name'];
            }

            // Made taller or lower, it carries the storeys above with it
            if (isset($storey['height'])) {
                $by = (float) $storey['height'] * 100 - (float) $storeys[$at]['height'];
                $from = (float) $storeys[$at]['elevation'];

                foreach ($storeys as $i => $one) {
                    if ((float) $one['elevation'] > $from) {
                        $storeys[$i]['elevation'] = (float) $one['elevation'] + $by;
                    }
                }

                $storeys[$at]['height'] = (float) $storey['height'] * 100;
            }
        }

        $valid = validator([...$changes, 'storeys' => $storeys], PlanSettings::rules())->validate();

        return PlanSettings::merge($settings, $valid);
    }

    /**
     * A piece changed as said.
     *
     * @param  array<string, mixed>  $item
     * @param  array<string, mixed>  $change
     * @param  list<array<string, mixed>>  $items
     * @return array<string, mixed>
     */
    private function changed(array $item, array $change, array $items): array
    {
        $plan = $item['plan'] ?? [];
        $cm = fn ($m) => round((float) $m * 100, 2);
        $point = fn ($p) => ['x' => $cm($p[0] ?? 0), 'y' => 0 - $cm($p[1] ?? 0)];

        switch ($item['kind']) {
            case 'wall':
            case 'fence':
                // A fence in a new style takes that style's thickness, unless its own was set
                if ($item['kind'] === 'fence' && isset($change['style']) && ! isset($change['thickness_cm'])) {
                    $was = PlanItems::FENCE_STYLES[$plan['style'] ?? 'mesh'] ?? null;
                    $now = PlanItems::FENCE_STYLES[(string) $change['style']] ?? null;

                    if ($now !== null && ($was === null || abs((float) ($plan['thickness'] ?? 0) - $was[0]) < 0.01)) {
                        $plan['thickness'] = $now[0];
                    }
                }

                if ($item['kind'] === 'fence' && isset($change['style'])) {
                    $plan['style'] = (string) $change['style'];
                }

                foreach (['a', 'b'] as $end) {
                    if (isset($change[$end])) {
                        $plan[$end] = $point($change[$end]);
                    }
                }

                if (isset($change['thickness_cm'])) {
                    $plan['thickness'] = (float) $change['thickness_cm'];
                }

                if (isset($change['height_cm'])) {
                    $change['height_cm'] > 0 ? $plan['height'] = (float) $change['height_cm'] : $plan = array_diff_key($plan, ['height' => 1]);
                }

                if ($item['kind'] === 'fence') {
                    break;
                }

                if (isset($change['piers'])) {
                    $change['piers'] > 0 ? $plan['piers'] = (int) $change['piers'] : $plan = array_diff_key($plan, ['piers' => 1]);
                }

                if (isset($change['outside'])) {
                    $change['outside'] ? $plan['exterior'] = true : $plan = array_diff_key($plan, ['exterior' => 1]);
                }

                break;
            case 'door':
            case 'window':
            case 'gate':
                foreach (['width', 'height', 'sill'] as $key) {
                    if (isset($change[$key])) {
                        $plan[$key] = $cm($change[$key]);
                    }
                }

                if (isset($change['style'])) {
                    $plan['style'] = (string) $change['style'];
                }

                if (! empty($change['flip'])) {
                    $plan['side'] = ($plan['side'] ?? 'left') === 'left' ? 'right' : 'left';
                }

                if (isset($change['at'])) {
                    $wall = collect($items)->firstWhere('id', $plan['wall']);

                    if ($wall) {
                        $to = $point($change['at']);
                        $a = $wall['plan']['a'];
                        $b = $wall['plan']['b'];
                        $length = hypot($b['x'] - $a['x'], $b['y'] - $a['y']) ?: 1;
                        $plan['at'] = round((($to['x'] - $a['x']) * ($b['x'] - $a['x']) + ($to['y'] - $a['y']) * ($b['y'] - $a['y'])) / $length, 2);
                    }
                }

                break;
            case 'room':
                if (isset($change['name'])) {
                    $item['text'] = (string) $change['name'];
                }

                foreach (['use', 'floor'] as $key) {
                    if (isset($change[$key])) {
                        $plan[$key] = (string) $change[$key];
                    }
                }

                if (isset($change['ceiling_cm'])) {
                    $change['ceiling_cm'] > 0 ? $plan['ceiling'] = (float) $change['ceiling_cm'] : $plan = array_diff_key($plan, ['ceiling' => 1]);
                }

                break;
            case 'furniture':
                if (isset($change['width'])) {
                    $item['width'] = $cm($change['width']);
                }

                break;
        }

        if (isset($change['facing']) && $item['kind'] === 'furniture') {
            $change['turn'] = Furniture::turnFacing($change['facing']);
            // Turned about its middle, which stays where it was
            $change['move_to'] ??= (function () use ($item) {
                $turn = deg2rad((float) ($item['rotation'] ?? 0));

                return [($item['x'] + $item['width'] / 2 * cos($turn) - $item['height'] / 2 * sin($turn)) / 100, -($item['y'] + $item['width'] / 2 * sin($turn) + $item['height'] / 2 * cos($turn)) / 100];
            })();
        }

        if (isset($change['turn']) && in_array($item['kind'], ['furniture', 'stair'], true)) {
            $item['rotation'] = (float) $change['turn'];
        }

        // Its middle moved: its corner put where that comes out right, as it is turned
        if (isset($change['move_to']) && in_array($item['kind'], ['room', 'furniture', 'stair'], true)) {
            $to = $point($change['move_to']);
            $turn = deg2rad((float) ($item['rotation'] ?? 0));
            $item['x'] = round($to['x'] - ($item['width'] / 2 * cos($turn) - $item['height'] / 2 * sin($turn)), 2);
            $item['y'] = round($to['y'] - ($item['width'] / 2 * sin($turn) + $item['height'] / 2 * cos($turn)), 2);
        }

        $item['plan'] = $plan;

        return $item;
    }
}
