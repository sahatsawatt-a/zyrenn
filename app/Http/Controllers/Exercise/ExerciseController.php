<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Concerns\BrowsesFolders;
use App\Http\Controllers\Concerns\SavesRevisions;
use App\Http\Controllers\Controller;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseFolder;
use App\Support\Exercise\Doing;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Results;
use App\Support\Exercise\Settings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

class ExerciseController extends Controller
{
    use BrowsesFolders, SavesRevisions;

    /** The longest an intro may be written. */
    public const MAX_INTRO = 20000;

    /**
     * Browse a folder of the user's or the project's exercises (the top
     * level when none is given), or search every folder when there is a query.
     */
    public function index(Request $request): Response
    {
        return $this->browse(
            $request,
            'exercises/Index',
            'exercises',
            $this->owner($request)->exercises(),
            ['title', 'intro'],
            fn (Exercise $exercise) => ['questions' => count($exercise->live())],
        );
    }

    /**
     * Start an exercise -- empty, or with a title brought along (a note's
     * "/exercise" names it) -- in a folder when one is given. Opened on its
     * page, or answered with where it is when asked for JSON.
     */
    public function store(Request $request): RedirectResponse|JsonResponse
    {
        $owner = $this->owner($request, 'contribute');

        $validated = $request->validate([
            'folder' => ['nullable', 'string', self::ownFolder($owner)],
            'title' => ['nullable', 'string', 'max:255'],
        ]);

        $exercise = (new Exercise)->ownedBy($owner, $request->user());
        $exercise->folder_id = self::folderId($validated['folder'] ?? null);
        $exercise->title = trim((string) ($validated['title'] ?? '')) ?: __('New exercise');
        $exercise->save();

        if ($request->expectsJson()) {
            return response()->json(['ref_id' => $exercise->ref_id, 'title' => $exercise->title], 201);
        }

        return to_route('exercises.show', ['exercise' => $exercise, 'tab' => 'edit']);
    }

    /**
     * The exercise, to do -- and for its owners and editors, to change and
     * to see how everyone did.
     */
    public function show(Request $request, Exercise $exercise): Response
    {
        Gate::authorize('view', $exercise);

        $editable = $request->user()->can('update', $exercise);

        return Inertia::render('exercises/Show', [
            'exercise' => [
                ...$exercise->only(['ref_id', 'title', 'revision', 'updated_at']),
                'settings' => $exercise->rules(),
                // The questions as written, answers and all, and its public link, only for those who write them
                ...($editable ? ['intro' => $exercise->intro, 'questions' => $exercise->questions ?? [], 'share_url' => $exercise->shareUrl()] : []),
            ],
            'doing' => fn () => Doing::of($exercise, $request->user(), $editable),
            'editable' => $editable,
            'breadcrumbs' => self::crumbs($exercise->folder),
        ]);
    }

    /**
     * The exercise as a note's block does it: like its page, without the page.
     */
    public function doing(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('view', $exercise);

        return response()->json([
            ...Doing::of($exercise, $request->user(), $request->user()->can('update', $exercise)),
            'editable' => $request->user()->can('update', $exercise),
        ]);
    }

    /**
     * The user's or the project's exercises, newest first, for choosing one
     * to show in a note.
     */
    public function pick(Request $request): JsonResponse
    {
        $request->validate(['q' => ['nullable', 'string', 'max:255']]);

        $exercises = $this->owner($request)->exercises()
            ->when($request->filled('q'), fn ($query) => $query
                ->whereLike('title', '%'.$request->string('q').'%'))
            ->latest('updated_at')
            ->limit(100)
            ->get(['id', 'ref_id', 'title', 'questions', 'updated_at']);

        return response()->json([
            'exercises' => $exercises->map(fn (Exercise $exercise) => [
                'ref_id' => $exercise->ref_id,
                'title' => $exercise->title,
                'questions' => count($exercise->questions ?? []),
                'updated_at' => $exercise->updated_at?->toIso8601String(),
            ]),
        ]);
    }

    /**
     * Everyone's best and tries, and how each question went: the Results tab.
     */
    public function results(Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        return response()->json(Results::of($exercise));
    }

    /**
     * Autosave the exercise's title, intro, questions and settings, or move
     * it to another folder. Made from an older copy than the one kept, the
     * save is refused (409) with what is there now.
     */
    public function update(Request $request, Exercise $exercise): JsonResponse|RedirectResponse
    {
        Gate::authorize('update', $exercise);

        $validated = $request->validate([
            'title' => ['sometimes', 'nullable', 'string', 'max:255'],
            'intro' => ['sometimes', 'nullable', 'string', 'max:'.self::MAX_INTRO],
            'questions' => ['sometimes', 'array', 'max:'.Questions::MAX],
            ...Settings::rules(),
            'folder' => ['sometimes', 'nullable', 'string', self::ownFolder($exercise->owner())],
            'revision' => ['sometimes', 'integer', 'min:0'],
        ]);

        if ($stale = $this->staleSave($exercise, $validated['revision'] ?? null, 'exercise', ['title', 'intro', 'questions', 'settings'], __('Someone else changed this exercise since you opened it.'))) {
            return $stale;
        }

        if (array_key_exists('questions', $validated)) {
            try {
                $exercise->questions = Questions::clean($validated['questions'], drafts: true);
            } catch (ExerciseProblem $problem) {
                throw ValidationException::withMessages(['questions' => $problem->getMessage()]);
            }
        }

        if (array_key_exists('title', $validated)) {
            $exercise->title = (string) $validated['title'];
        }

        if (array_key_exists('intro', $validated)) {
            $exercise->intro = (string) $validated['intro'];
        }

        if (array_key_exists('settings', $validated)) {
            $exercise->settings = Settings::of([...$exercise->rules(), ...$validated['settings']]);
        }

        if (array_key_exists('folder', $validated)) {
            $exercise->folder_id = self::folderId($validated['folder']);
        }

        $exercise->save();

        // The editor saves with fetch; the list moves exercises through Inertia
        if (! $request->expectsJson()) {
            return back();
        }

        return response()->json([...$exercise->only(['revision', 'updated_at']), 'questions' => $exercise->questions]);
    }

    /**
     * Delete the exercise, and everyone's tries at it.
     */
    public function destroy(Exercise $exercise): RedirectResponse
    {
        Gate::authorize('delete', $exercise);

        $owner = $exercise->owner();
        $folder = $exercise->folder;
        $exercise->delete();

        Inertia::flash('toast', ['type' => 'success', 'message' => __('Exercise deleted.')]);

        return redirect(self::ownerRoute($owner, 'exercises.index', $folder ? ['folder' => $folder->ref_id] : []));
    }

    protected static function folderModel(): string
    {
        return ExerciseFolder::class;
    }
}
