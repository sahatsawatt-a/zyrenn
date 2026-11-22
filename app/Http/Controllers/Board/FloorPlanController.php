<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Support\Dashboard\Previews;
use App\Support\FloorPlan\PlanItems;
use App\Support\FloorPlan\PlanSettings;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Floor plans and houses (#140): a house drawn to scale, storey by storey --
 * walls, doors, windows, rooms, stairs and furniture -- on a board of kind
 * floor_plan, live with everyone like any board, and the house in 3D made
 * from it, to look round and walk through. The plan is listed under Boards
 * as Floor plans and under 3D as Houses: the same thing, at two addresses
 * (/floor-plans/{board} draws it, /houses/{board} shows it in 3D).
 */
class FloorPlanController extends Controller
{
    use ActsForOwner;

    public function index(Request $request): Response
    {
        return $this->listed($request, 'floorplans/Index');
    }

    /** The same plans, as the 3D sub menu lists them: each a house. */
    public function houses(Request $request): Response
    {
        return $this->listed($request, 'houses/Index');
    }

    /**
     * A new plan, opened to be drawn: empty, or with what is sent on it --
     * a sample house, or a file brought in (IFC, Sweet Home 3D), read on the
     * page into the plan's pieces.
     */
    public function store(Request $request): RedirectResponse
    {
        $owner = $this->owner($request, 'contribute');
        $valid = $request->validate([
            'title' => ['nullable', 'string', 'max:255'],
            'plan' => ['sometimes', 'array'],
            ...collect(PlanSettings::rules())->mapWithKeys(fn ($rule, $key) => ["plan.{$key}" => $rule])->all(),
            'items' => ['sometimes', 'array', 'max:'.PlanItems::MOST],
            'house' => ['sometimes', 'boolean'],
        ]);

        $settings = PlanSettings::merge(null, (array) ($valid['plan'] ?? []));
        $items = PlanItems::clean(
            array_values((array) $request->input('items', [])),
            array_column($settings['storeys'], 'id'),
        );

        $board = (new Board)->ownedBy($owner, $request->user());
        $board->title = trim((string) ($valid['title'] ?? '')) ?: 'Untitled house';
        $board->kind = Board::FLOOR_PLAN;
        $board->plan = $settings;
        $board->content = ['items' => $items];
        $board->save();

        return to_route(($valid['house'] ?? false) ? 'houses.show' : 'floorplans.show', $board);
    }

    /** It, to draw: the board page, drawn as a floor plan. */
    public function show(Board $board): Response
    {
        Gate::authorize('view', $board);
        abort_unless($board->isFloorPlan(), 404);

        return BoardController::page($board);
    }

    /** It as a house in 3D, to look round and walk through, full page. */
    public function house(Board $board): Response
    {
        Gate::authorize('view', $board);
        abort_unless($board->isFloorPlan(), 404);

        return Inertia::render('houses/Show', [
            'board' => $board->only(['ref_id', 'title', 'content', 'updated_at']),
            'plan' => PlanSettings::merge($board->plan),
            'breadcrumbs' => [],
            'can_edit' => Gate::allows('update', $board),
        ]);
    }

    /**
     * Its settings changed: storeys, wall thickness, the roof, north, where it
     * stands. Its pieces change on the board itself, live.
     */
    public function update(Request $request, Board $board): RedirectResponse
    {
        Gate::authorize('update', $board);
        abort_unless($board->isFloorPlan(), 404);

        $changes = $request->validate(PlanSettings::rules());
        $board->plan = PlanSettings::merge($board->plan, $changes);
        $board->save();

        return back();
    }

    private function listed(Request $request, string $page): Response
    {
        $plans = $this->owner($request)->floorPlans()->with('editor:id,name')->latest('updated_at')->get();
        /** @var Collection<int, array{kind: string, ref_id: string}> $glimpses */
        $glimpses = $plans->map(fn (Board $board) => ['kind' => 'board', 'ref_id' => $board->ref_id])->toBase();

        return Inertia::render($page, [
            'plans' => $plans->map(function (Board $board) {
                $items = array_filter((array) ($board->content['items'] ?? []), 'is_array');
                $count = fn (string $kind) => count(array_filter($items, fn ($item) => ($item['kind'] ?? null) === $kind));

                return [
                    'ref_id' => $board->ref_id,
                    'title' => $board->title,
                    'storeys' => count(PlanSettings::merge($board->plan)['storeys']),
                    'rooms' => $count('room'),
                    'walls' => $count('wall'),
                    'updated_at' => $board->updated_at,
                    'edited_by' => $board->getRelationValue('editor')?->getAttribute('name'),
                ];
            })->values(),
            'previews' => Previews::of($glimpses),
        ]);
    }
}
