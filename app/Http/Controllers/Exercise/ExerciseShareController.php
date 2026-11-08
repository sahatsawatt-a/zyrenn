<?php

namespace App\Http\Controllers\Exercise;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Drive\DriveFileController;
use App\Models\Drive\DriveFile;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseAttempt;
use App\Models\Exercise\ExerciseFolder;
use App\Models\User;
use App\Support\Exercise\Attempts;
use App\Support\Exercise\Doing;
use App\Support\Exercise\ExerciseProblem;
use App\Support\Exercise\Guest;
use App\Support\Exercise\QuestionChanged;
use App\Support\Exercise\Settings;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\Response;

/**
 * An exercise shared with anyone who has its link, to do, as a note is
 * shared to read: switched on and off by whoever may change it -- off, the
 * link stops working, and on again it is a new one. Whoever opens it says
 * who they are first: signed in, they are themselves; otherwise a guest by
 * the name they give, kept on their browser (Guest). Either way each try is
 * kept, its settings hold as on its own page, and its owners see it among
 * the results. A try is found by the link and by who is asking, never by
 * its number alone. The same goes for an exercise reached through a shared
 * folder (ExerciseFolderShareController), whose token is the folder's secret
 * and its ref_id: nothing here depends on which kind of link it is.
 */
class ExerciseShareController extends Controller
{
    /** Its link: made the first time, the same while it stays shared. */
    public function store(Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        if ($exercise->share_token === null) {
            $exercise->forceFill(['share_token' => Str::random(40), 'shared_at' => now()])->saveQuietly();
        }

        return response()->json(['url' => $exercise->shareUrl()]);
    }

    /** No longer shared: its link stops working. Tries made through it stay. */
    public function destroy(Exercise $exercise): JsonResponse
    {
        Gate::authorize('update', $exercise);

        $exercise->forceFill(['share_token' => null, 'shared_at' => null])->saveQuietly();

        return response()->json(['url' => null]);
    }

    /** The exercise, to do, for anyone with its link. */
    public function show(Request $request, string $token): Response
    {
        $exercise = self::shared($token);
        $who = self::who($request);

        $page = Inertia::render('exercises/Shared', [
            'token' => $token,
            'title' => $exercise->title,
            'doing' => $exercise->sharedPayload(Doing::of($exercise, $who, false)),
            'who' => self::said($who),
            'folder' => self::folderOf($token),
        ])->toResponse($request);

        // Not for search engines: a link someone was given, not a page to find
        $page->headers->set('X-Robots-Tag', 'noindex, nofollow');

        return $page;
    }

    /** Sent again: another try, or once they have said who they are. */
    public function doing(Request $request, string $token): JsonResponse
    {
        $exercise = self::shared($token);

        return response()->json($exercise->sharedPayload([...Doing::of($exercise, self::who($request), false), 'editable' => false]));
    }

    /** A guest's name, kept on their browser; given again, it changes it. */
    public function guest(Request $request, string $token): JsonResponse
    {
        $exercise = self::shared($token);
        $request->validate(['name' => ['required', 'string', 'max:'.Guest::MAX_NAME]]);

        if ($request->user() !== null) {
            return response()->json(['message' => 'You are signed in: your tries are kept as yours.'], 422);
        }

        $guest = Guest::named((string) $request->input('name'), Guest::of($request));

        if ($guest->name === '') {
            return response()->json(['message' => 'Give a name.'], 422);
        }

        return response()->json($exercise->sharedPayload([
            'who' => self::said($guest),
            'doing' => [...Doing::of($exercise, $guest, false), 'editable' => false],
        ]))->withCookie($guest->cookie());
    }

    /** Signing in, and back here after. */
    public function signIn(string $token): RedirectResponse
    {
        self::shared($token);

        redirect()->setIntendedUrl(route('exercises.public', $token));

        return to_route('login');
    }

    /** Their try: the one still going, or a new one if they have tries left. */
    public function start(Request $request, string $token): JsonResponse
    {
        $exercise = self::shared($token);
        $who = self::whoOrFail($request);
        $request->validate(['reveal' => ['sometimes', 'nullable', Rule::in(Settings::CHOICES)], 'only' => ['sometimes', 'nullable', 'array', 'max:200'], 'only.*' => ['string', 'max:32']]);

        try {
            $attempt = Attempts::start($exercise, $who, $request->input('reveal'), $request->input('only'));
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }

        return response()->json($exercise->sharedPayload([
            'attempt' => Attempts::going($attempt, $exercise),
            'doing' => [...Doing::of($exercise, $who, false), 'editable' => false],
        ]));
    }

    /** An answer to one question, kept; marked at once when the exercise says so. */
    public function answer(Request $request, string $token, int $attempt, string $question): JsonResponse
    {
        $exercise = self::shared($token);
        $try = self::theirTry($request, $exercise, $attempt);
        $request->validate(['answer' => ['present'], 'asked' => ['sometimes', 'string', 'max:32']]);

        try {
            return response()->json($exercise->sharedPayload(Attempts::answer($try, $exercise, $question, $request->input('answer'), $request->input('asked'))));
        } catch (QuestionChanged $changed) {
            return response()->json(['message' => $changed->getMessage(), 'changed' => true], 409);
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }
    }

    /** A robot question's programs in this try, as the server has judged them so far. */
    public function tries(Request $request, string $token, int $attempt, string $question): JsonResponse
    {
        $exercise = self::shared($token);
        $try = self::theirTry($request, $exercise, $attempt);

        try {
            return response()->json(Attempts::tries($try, $exercise, $question));
        } catch (ExerciseProblem $problem) {
            return response()->json(['message' => $problem->getMessage()], 422);
        }
    }

    /** The try handed in: marked, scored and kept. */
    public function finish(Request $request, string $token, int $attempt): JsonResponse
    {
        $exercise = self::shared($token);
        $try = self::theirTry($request, $exercise, $attempt);

        return response()->json($exercise->sharedPayload([
            ...Attempts::finish($try, $exercise),
            'mine' => Doing::mine($exercise, self::whoOrFail($request)),
        ]));
    }

    /** A Drive file the shared exercise shows -- and only one it shows, of its own space. */
    public function file(DriveFileController $files, string $token, DriveFile $file): BinaryFileResponse
    {
        $exercise = self::shared($token);
        abort_unless($exercise->shows($file->ref_id) && $file->user_id === $exercise->user_id && $file->project_id === $exercise->project_id, 404);

        $sent = $files->sendShared(request(), $file);
        $sent->headers->set('X-Robots-Tag', 'noindex, nofollow');

        return $sent;
    }

    private static function shared(string $token): Exercise
    {
        abort_if(strlen($token) < 32, 404);

        if (str_contains($token, '-')) {
            [$secret, $ref] = explode('-', $token, 2);
            $folder = ExerciseFolder::query()->where('share_token', $secret)->firstOrFail();

            return $folder->sharedExercises()->where('ref_id', $ref)->firstOrFail()->reachedThrough($token);
        }

        return Exercise::query()->where('share_token', $token)->firstOrFail()->reachedThrough($token);
    }

    /**
     * The folder an exercise was reached through, to go back to.
     *
     * @return array{title: string, url: string}|null
     */
    private static function folderOf(string $token): ?array
    {
        if (! str_contains($token, '-')) {
            return null;
        }

        $secret = explode('-', $token, 2)[0];
        $name = (string) ExerciseFolder::query()->where('share_token', $secret)->value('name');

        return ['title' => $name, 'url' => route('exercise-folders.public', $secret, false)];
    }

    /** Who is doing it: signed in, or the guest this browser is; nobody yet. */
    private static function who(Request $request): User|Guest|null
    {
        return $request->user() ?? Guest::of($request);
    }

    private static function whoOrFail(Request $request): User|Guest
    {
        return self::who($request) ?? abort(response()->json(['message' => 'Say who you are first.'], 401));
    }

    /** One of their own tries at this exercise, by its number. */
    private static function theirTry(Request $request, Exercise $exercise, int $attempt): ExerciseAttempt
    {
        return Attempts::theirs($exercise, self::whoOrFail($request))->whereKey($attempt)->firstOrFail();
    }

    /**
     * Who they are, as the page says it.
     *
     * @return array{name: string, guest: bool}|null
     */
    private static function said(User|Guest|null $who): ?array
    {
        return match (true) {
            $who instanceof User => ['name' => $who->name, 'guest' => false],
            $who instanceof Guest => ['name' => $who->name, 'guest' => true],
            default => null,
        };
    }
}
