<?php

namespace App\Http\Controllers\Music;

use App\Http\Controllers\Concerns\ActsForOwner;
use App\Http\Controllers\Controller;
use App\Models\Music\SongPattern;
use App\Models\Project;
use App\Support\Music\Strums;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

/**
 * "My patterns": ways to strum, pick or play a bass saved by name, a
 * person's own or a project's, offered beside the presets.
 */
class SongPatternController extends Controller
{
    use ActsForOwner;

    public function index(Request $request): JsonResponse
    {
        $owner = $this->owner($request);

        return response()->json([
            'patterns' => SongPattern::query()->of($owner)->orderBy('name')->get()->map->card(),
        ]);
    }

    /** Saved by name: one of the same kind and name is written over. */
    public function store(Request $request): JsonResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'kind' => ['required', Rule::in(Strums::KINDS)],
            'name' => ['required', 'string', 'max:60'],
            'text' => ['required', 'string', 'max:200'],
            'speed' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:200'],
            'strings' => ['sometimes', 'nullable', Rule::in(['all', 'low', 'high'])],
            'ring' => ['sometimes', 'nullable', Rule::in(['ring', 'next', 'short'])],
            'intensity' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:1'],
        ]);

        $pattern = SongPattern::query()->of($owner)->where('kind', $validated['kind'])->where('name', trim($validated['name']))->first()
            ?? (new SongPattern)->ownedBy($owner, $request->user());
        $pattern->fill([
            'kind' => $validated['kind'],
            'name' => trim($validated['name']),
            'text' => trim($validated['text']),
            'options' => array_filter(array_intersect_key($validated, array_flip(['speed', 'strings', 'ring', 'intensity'])), fn ($value) => $value !== null),
        ])->save();

        return response()->json(['pattern' => $pattern->card()], 201);
    }

    public function destroy(SongPattern $pattern): JsonResponse
    {
        $owner = $pattern->owner();
        abort_unless($owner instanceof Project ? Gate::allows('contribute', $owner) : $owner->getKey() === request()->user()?->getKey(), 403);

        $pattern->delete();

        return response()->json(['deleted' => true]);
    }
}
