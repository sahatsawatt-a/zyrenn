<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Controller;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseFolder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

/**
 * A folder of exercises shared by one link: a page of what it holds, each
 * done as a shared exercise is (ExerciseShareController, under an address
 * made of the folder's secret and the exercise's ref_id), tries kept for its
 * owners. It has nothing to do with an exercise's own link: switching either
 * on or off leaves the other as it was.
 */
class ExerciseFolderShareController extends Controller
{
    /** Its link: made the first time, following the folder until told otherwise, the same while it stays shared. */
    public function store(ExerciseFolder $folder): JsonResponse
    {
        Gate::authorize('update', $folder);

        if ($folder->share_token === null) {
            $folder->forceFill(['share_token' => Str::random(40), 'shared_at' => now(), 'share_later' => true, 'share_exercises' => null])->saveQuietly();
        }

        return response()->json(['url' => $folder->shareUrl()]);
    }

    /** Whether its link takes in what is added later; switched off, it holds what is there now, and no more. */
    public function update(Request $request, ExerciseFolder $folder): JsonResponse
    {
        Gate::authorize('update', $folder);
        $later = $request->validate(['later' => ['required', 'boolean']])['later'];
        abort_if($folder->share_token === null, 404);

        if (! $later) {
            $folder->holdWhatItHas();
        }

        $folder->forceFill(['share_later' => $later])->saveQuietly();

        return response()->json(['later' => $folder->share_later]);
    }

    /** No longer shared: its link stops working. Tries made through it stay. */
    public function destroy(ExerciseFolder $folder): JsonResponse
    {
        Gate::authorize('update', $folder);

        $folder->forceFill(['share_token' => null, 'shared_at' => null, 'share_later' => false, 'share_exercises' => null])->saveQuietly();

        return response()->json(['url' => null]);
    }

    /** The page of what it holds, for anyone with its link. */
    public function show(Request $request, string $token): Response
    {
        abort_if(strlen($token) < 32, 404);
        $folder = ExerciseFolder::query()->where('share_token', $token)->firstOrFail();
        $paths = ExerciseFolder::pathsById(ExerciseFolder::query()->whereKey($folder->subtreeIds())->get());
        // Below the folder they were given, not the folders above it
        $below = fn (int $id) => $id === $folder->id ? null : Str::after($paths[$id] ?? '', $folder->name.' / ');

        $page = Inertia::render('exercises/SharedFolder', [
            'title' => $folder->name,
            'exercises' => $folder->sharedExercises()
                ->orderBy('id')
                ->get()
                ->map(fn (Exercise $exercise) => [
                    'title' => $exercise->title,
                    'questions' => count($exercise->live()),
                    'path' => $below((int) $exercise->folder_id),
                    'url' => route('exercises.public', $folder->tokenFor($exercise), false),
                ])
                ->sortBy(fn (array $one) => $one['path'] ?? '', SORT_NATURAL)
                ->values(),
        ])->toResponse($request);

        $page->headers->set('X-Robots-Tag', 'noindex, nofollow');

        return $page;
    }
}
