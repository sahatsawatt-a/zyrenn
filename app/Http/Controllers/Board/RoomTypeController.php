<?php

namespace App\Http\Controllers\Board;

use App\Http\Controllers\Controller;
use App\Models\Board\Board;
use App\Models\Board\BoardShape;
use App\Models\Project;
use App\Models\User;
use App\Support\FloorPlan\PlanItems;
use App\Support\FloorPlan\RoomTypes;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;

/**
 * A floor plan's room types (#187): rooms kept to put on any plan -- the
 * user's own on every plan, a project's on its plans -- each a BoardShape of
 * kind "room". Kept from a room on a plan, and updated from one: each update
 * is a new revision, and the rooms following the type on the person's other
 * plans are put down again from it (RoomTypes::follow); the plan it was
 * updated from does its own. Renamed and deleted as any of one's own shapes
 * (BoardShapeController); a type deleted leaves its rooms as copies.
 */
class RoomTypeController extends Controller
{
    /** The most pieces one room type is made of. */
    private const MOST = 400;

    /** The room types to put on this plan. */
    public function index(Request $request, Board $board): JsonResponse
    {
        Gate::authorize('view', $board);

        return response()->json(['types' => self::offered($request->user(), $board)
            ->map(fn (BoardShape $type) => self::shown($type, $request->user()))
            ->values()]);
    }

    /** A room kept as a type: the user's own, or the project's when asked on its plan. */
    public function store(Request $request, Board $board): JsonResponse
    {
        Gate::authorize('update', $board);

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            ...self::rules(),
            'for_project' => ['sometimes', 'boolean'],
        ]);

        $project = $board->project;
        $forProject = $request->boolean('for_project') && $project instanceof Project;
        $type = (new BoardShape([
            'kind' => BoardShape::ROOM,
            'name' => trim($validated['name']),
            'items' => self::cleaned((array) $request->input('items')),
            'width' => round((float) $validated['width'], 2),
            'height' => round((float) $validated['height'], 2),
            'preview' => $validated['preview'] ?? null,
        ]))->ownedBy($forProject ? $project : $request->user(), $request->user());
        $type->save();

        return response()->json(self::shown($type, $request->user()), 201);
    }

    /**
     * The type made as the room it was updated from now is: a new revision,
     * and the rooms following it on the person's other plans put down again.
     */
    public function update(Request $request, BoardShape $boardShape): JsonResponse
    {
        Gate::authorize('update', $boardShape);
        abort_unless($boardShape->kind === BoardShape::ROOM, 404);

        $validated = $request->validate([
            ...self::rules(),
            'board' => ['nullable', 'string', 'max:16'],
        ]);

        $boardShape->update([
            'items' => self::cleaned((array) $request->input('items')),
            'width' => round((float) $validated['width'], 2),
            'height' => round((float) $validated['height'], 2),
            'revision' => $boardShape->revision + 1,
            ...(array_key_exists('preview', $validated) ? ['preview' => $validated['preview']] : []),
        ]);

        $from = filled($validated['board'] ?? null) ? Board::query()->where('ref_id', $validated['board'])->first() : null;
        $followed = RoomTypes::follow($boardShape->refresh(), $request->user(), $from);

        return response()->json([...self::shown($boardShape, $request->user()), 'followed' => $followed]);
    }

    /** @return array<string, mixed> */
    private static function rules(): array
    {
        return [
            'items' => ['required', 'array', 'min:1', 'max:'.self::MOST],
            'items.*' => ['array'],
            'items.*.kind' => ['required', 'string', 'in:wall,door,window,room,furniture,stair'],
            'width' => ['required', 'numeric', 'min:1', 'max:100000'],
            'height' => ['required', 'numeric', 'min:1', 'max:100000'],
            'preview' => ['nullable', 'string', 'max:300000', 'starts_with:data:image/png;base64,'],
        ];
    }

    /**
     * A type's pieces as sent, cleaned as a plan's are (a door on one of its
     * walls, numbers in their ranges) and kept on no storey.
     *
     * @param  array<mixed>  $items
     * @return list<array<string, mixed>>
     */
    private static function cleaned(array $items): array
    {
        $sent = array_map(fn ($item) => is_array($item) ? [...$item, 'plan' => [...(array) ($item['plan'] ?? []), 'storey' => 'type']] : $item, array_values($items));

        try {
            $clean = PlanItems::clean($sent, ['type']);
        } catch (ValidationException $problem) {
            throw ValidationException::withMessages(['items' => collect($problem->errors())->flatten()->first() ?? 'That room could not be kept.']);
        }

        return array_map(function (array $item) {
            $plan = $item['plan'];
            unset($plan['storey'], $plan['type'], $plan['phase']);

            if ($item['kind'] === 'stair') {
                unset($plan['to']);
            }

            return [
                'id' => $item['id'],
                'kind' => $item['kind'],
                'x' => $item['x'],
                'y' => $item['y'],
                'width' => $item['width'],
                'height' => $item['height'],
                'rotation' => $item['rotation'],
                'text' => $item['text'],
                ...(isset($item['fontSize']) ? ['fontSize' => $item['fontSize']] : []),
                'plan' => $plan,
            ];
        }, $clean);
    }

    /**
     * The user's own room types, then the project's when the plan is one of its.
     *
     * @return Collection<int, BoardShape>
     */
    public static function offered(User $user, Board $board): Collection
    {
        $own = $user->boardShapes()->where('kind', BoardShape::ROOM)->orderBy('name')->get();
        $shared = $board->project?->boardShapes()->where('kind', BoardShape::ROOM)->orderBy('name')->get() ?? new Collection;

        return $own->concat($shared);
    }

    /** @return array<string, mixed> */
    public static function shown(BoardShape $type, User $user): array
    {
        return [
            'ref_id' => $type->ref_id,
            'name' => $type->name,
            'items' => $type->items,
            'width' => (float) $type->width,
            'height' => (float) $type->height,
            'revision' => (int) $type->revision,
            'preview' => $type->preview,
            'shared' => $type->project_id !== null,
            'can_change' => $user->can('update', $type),
        ];
    }
}
