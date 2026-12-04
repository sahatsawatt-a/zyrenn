<?php

namespace App\Http\Controllers\Map;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Map\Place;
use App\Models\Map\PlaceList;
use App\Models\Owner;
use App\Support\Note\PageLinks;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Exists;

/**
 * Saved places, changed from the map page with fetch. A place is always in
 * one of its owner's lists, and belongs to whoever the list belongs to.
 */
class PlaceController extends Controller
{
    use ActsForOwner;

    /**
     * Every saved place, with the list it is in, for offering them wherever a
     * place is chosen -- a trip's stop, a table's location cell.
     */
    public function pick(Request $request): JsonResponse
    {
        $places = $this->owner($request)->places()
            ->with('list:id,ref_id,name,color,icon')
            ->orderBy('name')
            ->limit(1000)
            ->get();

        return response()->json([
            'places' => $places->map(fn (Place $place) => [
                ...array_intersect_key($place->toMap(), array_flip(['ref_id', 'name', 'address', 'kind', 'lat', 'lng'])),
                'list' => $place->list?->name,
                'color' => $place->list?->color,
                'icon' => $place->list?->icon,
            ]),
        ]);
    }

    /**
     * The owner's notes a few typed letters could mean, for a place to link to.
     */
    public function notes(Request $request): JsonResponse
    {
        $validated = $request->validate(['q' => ['nullable', 'string', 'max:255']]);

        return response()->json([
            'notes' => PageLinks::search($this->owner($request), (string) ($validated['q'] ?? ''), kinds: ['note']),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'list' => ['required', 'string', self::ownList($owner)],
            ...self::fields(required: true),
        ], ['photo.regex' => Place::PHOTO_MESSAGE, 'photos.*.regex' => Place::PHOTO_MESSAGE, 'videos.*.regex' => Place::VIDEO_MESSAGE]);

        $list = PlaceList::query()->where('ref_id', $validated['list'])->firstOrFail();
        $place = (new Place)->ownedBy($owner, $request->user());
        $place->list_id = $list->id;
        $place->fill(self::values($validated))->save();

        if (array_key_exists('notes', $validated)) {
            $place->linkNotes(array_values($validated['notes'] ?? []), $place->owner());
        }

        return response()->json(['place' => $place->load(['list:id,ref_id', Place::NOTES_SHOWN])->toMap()], 201);
    }

    public function update(Request $request, Place $place): JsonResponse
    {
        Gate::authorize('update', $place);

        $validated = $request->validate([
            'list' => ['sometimes', 'string', self::ownList($place->owner())],
            ...self::fields(required: false),
        ], ['photo.regex' => Place::PHOTO_MESSAGE, 'photos.*.regex' => Place::PHOTO_MESSAGE, 'videos.*.regex' => Place::VIDEO_MESSAGE]);

        if (isset($validated['list'])) {
            $place->list_id = PlaceList::query()->where('ref_id', $validated['list'])->value('id');
        }

        $place->fill(self::values($validated))->save();

        if (array_key_exists('notes', $validated)) {
            $place->linkNotes(array_values($validated['notes'] ?? []), $place->owner());
        }

        return response()->json(['place' => $place->load(['list:id,ref_id', Place::NOTES_SHOWN])->toMap()]);
    }

    public function destroy(Place $place): JsonResponse
    {
        Gate::authorize('delete', $place);

        $place->delete();

        return response()->json(['deleted' => true]);
    }

    /**
     * @return array<string, list<mixed>>
     */
    private static function fields(bool $required): array
    {
        $must = $required ? 'required' : 'sometimes';

        return [
            'name' => [$must, 'string', 'max:200'],
            'address' => ['sometimes', 'nullable', 'string', 'max:300'],
            'kind' => ['sometimes', 'nullable', 'string', 'max:120'],
            'note' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'notes' => ['sometimes', 'nullable', 'array', 'max:'.Place::MOST_NOTES],
            'notes.*' => ['string', 'max:32'],
            'lat' => [$must, 'numeric', 'between:-90,90'],
            'lng' => [$must, 'numeric', 'between:-180,180'],
            'details' => ['sometimes', 'nullable', 'array'],
            'photo' => ['sometimes', 'nullable', 'string', 'max:2048', 'regex:'.Place::PHOTO],
            'photos' => ['sometimes', 'nullable', 'array', 'max:'.Place::MOST_PHOTOS],
            'photos.*' => ['string', 'max:2048', 'regex:'.Place::PHOTO],
            'videos' => ['sometimes', 'nullable', 'array', 'max:'.Place::MOST_VIDEOS],
            'videos.*' => ['string', 'max:2048', 'regex:'.Place::PHOTO],
        ];
    }

    /**
     * What may be written to a place: blank text stays blank, not null; a
     * blank photo is no photo, and photos given replace the cover too;
     * videos given replace them all.
     *
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     */
    private static function values(array $validated): array
    {
        $values = array_intersect_key($validated, array_flip(['name', 'address', 'kind', 'note', 'lat', 'lng', 'details', 'photo', 'photos', 'videos']));

        foreach (['address', 'kind'] as $text) {
            if (array_key_exists($text, $values)) {
                $values[$text] = (string) $values[$text];
            }
        }

        if (array_key_exists('photo', $values)) {
            $values['photo'] = $values['photo'] ?: null;
        }

        if (array_key_exists('photos', $values)) {
            $values['photos'] = $values['photos'] ?? [];
            unset($values['photo']);
        }

        if (array_key_exists('videos', $values)) {
            $values['videos'] = $values['videos'] ?? [];
        }

        return $values;
    }

    /**
     * A list ref_id that belongs to the owner.
     */
    private static function ownList(Owner $owner): Exists
    {
        return Rule::exists('place_lists', 'ref_id')->where($owner->ownerColumn(), $owner->getKey());
    }
}
