<?php

namespace App\Mcp\Tools\Places;

use App\Mcp\Tools\PlaceTool;
use App\Models\Map\Place;
use App\Support\OwnerUrl;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;

#[Description(<<<'TEXT'
Save a place on the map, in a list -- or, given a saved place's "ref_id" (from list-places), change it:
only the fields passed change, and a "list" moves it there. A new place needs a "name", "lat" and
"lng"; search-places finds where something is. A list named that doesn't exist yet is made; with no
list named, a new place goes in the first list. A "photo" is shown on its card, in its list and on
the map: a picture in the same Drive (upload it with upload-file or request-upload, with the same
"project", and pass the "url" it answers), or an https link; "" takes it off. "photos" gives it
several, in order, swiped through on its card; the first is the one shown in its list and on the map.
"videos" gives it videos, played on its card after the photos: each a video in the same Drive, an
https link to a video file, or a YouTube link; [] for none. Its "note" is a short description: what it
is, in a sentence or two. What there is more to say goes in a note (create-note, with the same
"project"), which "notes" links it to.
TEXT)]
class SavePlace extends PlaceTool
{
    protected function arguments(JsonSchema $schema): array
    {
        return [
            'ref_id' => $schema->string()->max(16)->description('A saved place to change, instead of saving a new one.'),
            'name' => $schema->string()->max(200),
            'lat' => $schema->number()->min(-90)->max(90),
            'lng' => $schema->number()->min(-180)->max(180),
            'address' => $schema->string()->max(300),
            'kind' => $schema->string()->max(120)->description('What sort of place, e.g. "restaurant".'),
            'note' => $schema->string()->max(5000)->description('What it is, in a sentence or two.'),
            'notes' => $schema->array()->max(Place::MOST_NOTES)->items($schema->string()->max(255))->description('The notes that say more, in order, each by its ref_id or title; replaces those it has, [] for none.'),
            'list' => $schema->string()->max(80)->description('The list to keep it in, by name or ref_id.'),
            'photo' => $schema->string()->max(2048)->description('Its photo: "/drive/files/<ref_id>" from the same Drive, or an https link; "" for none.'),
            'photos' => $schema->array()->items($schema->string()->max(2048))->description('All its photos, in order, each as "photo" is written (the first shows on the map); [] for none. Replaces "photo".'),
            'videos' => $schema->array()->items($schema->string()->max(2048))->description('All its videos, in order: "/drive/files/<ref_id>" from the same Drive, an https link to a video file, or a YouTube link; [] for none.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $user = $this->targetUser($request);
        $owner = $this->targetOwner($request, changes: true);
        $creating = ! $request->filled('ref_id');
        $must = $creating ? 'required' : 'sometimes';

        $validated = $request->validate([
            'ref_id' => ['nullable', 'string', 'max:16'],
            'name' => [$must, 'string', 'max:200'],
            'lat' => [$must, 'numeric', 'between:-90,90'],
            'lng' => [$must, 'numeric', 'between:-180,180'],
            'address' => ['sometimes', 'nullable', 'string', 'max:300'],
            'kind' => ['sometimes', 'nullable', 'string', 'max:120'],
            'note' => ['sometimes', 'nullable', 'string', 'max:5000'],
            'notes' => ['sometimes', 'nullable', 'array', 'max:'.Place::MOST_NOTES],
            'notes.*' => ['string', 'max:255'],
            'list' => ['sometimes', 'nullable', 'string', 'max:80'],
            'photo' => ['sometimes', 'nullable', 'string', 'max:2048', 'regex:'.Place::PHOTO],
            'photos' => ['sometimes', 'nullable', 'array', 'max:'.Place::MOST_PHOTOS],
            'photos.*' => ['string', 'max:2048', 'regex:'.Place::PHOTO],
            'videos' => ['sometimes', 'nullable', 'array', 'max:'.Place::MOST_VIDEOS],
            'videos.*' => ['string', 'max:2048', 'regex:'.Place::PHOTO],
        ], ['photo.regex' => Place::PHOTO_MESSAGE, 'photos.*.regex' => Place::PHOTO_MESSAGE, 'videos.*.regex' => Place::VIDEO_MESSAGE]);

        if ($creating) {
            $place = (new Place)->ownedBy($owner, $user);
        } else {
            $place = $owner->places()->getQuery()->where('ref_id', $validated['ref_id'])->first();

            if (! $place) {
                return Response::error("Saved place {$validated['ref_id']} was not found.");
            }
        }

        if ($creating || array_key_exists('list', $validated)) {
            $place->list_id = $this->listFor($owner, $validated['list'] ?? null, $user)->id;
        }

        $values = array_intersect_key($validated, array_flip(['name', 'lat', 'lng', 'address', 'kind', 'note']));

        foreach (['address', 'kind'] as $text) {
            if (array_key_exists($text, $values)) {
                $values[$text] = (string) $values[$text];
            }
        }

        if (array_key_exists('photos', $validated)) {
            $values['photos'] = $validated['photos'] ?? [];
        } elseif (array_key_exists('photo', $validated)) {
            $values['photo'] = $validated['photo'] ?: null;
        }

        if (array_key_exists('videos', $validated)) {
            $values['videos'] = $validated['videos'] ?? [];
        }

        $place->fill($values)->save();
        $missing = array_key_exists('notes', $validated) ? $place->linkNotes(array_values($validated['notes'] ?? []), $owner) : [];

        return Response::structured([
            ...$this->described($place->load(['list:id,name', Place::NOTES_SHOWN])),
            ...($missing === [] ? [] : ['notes_not_found' => $missing]),
            'url' => OwnerUrl::to($owner, 'maps.index'),
        ]);
    }
}
