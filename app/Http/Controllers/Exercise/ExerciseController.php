<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Concerns\BrowsesFolders;
use App\Http\Controllers\Concerns\SavesRevisions;
use App\Http\Controllers\Controller;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Owner;
use App\Support\Exercise\Doing;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Questions;
use App\Support\Exercise\Results;
use App\Support\Exercise\Settings;
use App\Support\Exercise\Values;
use App\Support\Folders;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\HeaderUtils;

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
        $owner = $this->owner($request);
        $folder = $request->filled('folder') ? Folders::open(ExerciseFolder::class, $owner, (string) $request->input('folder')) : null;

        return $this->browse(
            $request,
            'exercises/Index',
            'exercises',
            $owner->exercises(),
            ['title', 'intro'],
            fn (Exercise $exercise) => ['questions' => count($exercise->live())],
        )->with('folderShare', $folder && $request->user()->can('update', $folder)
            ? ['ref_id' => $folder->ref_id, 'url' => $folder->shareUrl(), 'later' => $folder->share_later]
            : null);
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
        return $this->picker($request, 'exercises', fn (Owner $owner) => $owner->exercises(), ['id', 'questions'],
            fn (Exercise $exercise) => ['questions' => count($exercise->questions ?? [])]);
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
     * The same as a spreadsheet to download.
     */
    public function resultsCsv(Exercise $exercise): HttpResponse
    {
        Gate::authorize('update', $exercise);

        $name = str_replace(['/', '\\'], '-', trim($exercise->title) ?: 'Exercise').' results.csv';

        // A byte-order mark, so a spreadsheet opens Thai names correctly
        return response("\u{FEFF}".Results::csv($exercise), 200, [
            'Content-Type' => 'text/csv; charset=utf-8',
            'Content-Disposition' => HeaderUtils::makeDisposition(
                HeaderUtils::DISPOSITION_ATTACHMENT,
                $name,
                (Str::slug($exercise->title) ?: 'exercise').'-results.csv',
            ),
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /**
     * One question as it would come out, not yet saved, with new values each
     * time asked: for its writer to look at. Refused saying what is wrong.
     */
    public function preview(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        $validated = $request->validate(['question' => ['required', 'array']]);

        try {
            $question = Questions::one($validated['question']);
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => (string) preg_replace('/^Question \d+: /', '', $problem->getMessage())], 422);
        }

        $seed = random_int(1, 2_000_000_000);
        $values = Values::drawnFor([$question], $seed)[$question['id']] ?? [];
        $asked = Values::asked($question, $seed);

        return response()->json([
            'values' => $values !== [] ? Values::said($values) : null,
            'question' => Questions::shown($asked, $seed, $exercise->rules()['shuffle_options']),
            'solution' => Questions::solution($asked),
        ]);
    }

    /**
     * Words as they are being written, drawn as they will be and with each
     * changing value showing its name: for the preview under what its writer
     * types. As many as one look at the page shows, in the order given.
     */
    public function words(Request $request, Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        $validated = $request->validate([
            'items' => ['required', 'array', 'max:'.(Questions::MAX + 50)],
            'items.*.words' => ['nullable', 'string', 'max:'.self::MAX_INTRO],
            'items.*.names' => ['sometimes', 'array', 'max:'.Values::MAX_VARS],
            'items.*.names.*' => ['string', 'max:64'],
        ]);

        return response()->json([
            'docs' => array_map(
                fn (array $item) => Values::drawnByName((string) ($item['words'] ?? ''), array_values($item['names'] ?? [])),
                array_values($validated['items']),
            ),
        ]);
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

        return self::deleted($exercise, 'exercises.index', __('Exercise deleted.'));
    }

    protected static function folderModel(): string
    {
        return ExerciseFolder::class;
    }
}
