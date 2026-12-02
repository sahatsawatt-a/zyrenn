<?php

namespace App\Http\Controllers\Planner;

use App\Http\Controllers\Controller;
use App\Models\Agent\Agent;
use App\Models\Planner\Post;
use App\Models\Project;
use App\Support\Ai\AiFailed;
use App\Support\Planner\PlannerWorkflow;
use App\Support\Planner\PostEdits;
use App\Support\Planner\Publishing;
use App\Support\Planner\Writer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * A project's content planner (#198): its posts on a calendar, each written
 * once and in a version for every platform it goes to, approved, then
 * scheduled for a workflow to publish. The page edits a post as it is typed
 * in, so everything past the page itself answers in JSON.
 */
class PostController extends Controller
{
    /** Every post of the project: the page lays them on a month or in a list. */
    public function index(Request $request, Project $project): Response
    {
        Gate::authorize('view', $project);

        // Its posts go out through a workflow of its own: made the first time someone who can opens it
        if (Gate::allows('contribute', $project) && $request->user() !== null) {
            PlannerWorkflow::ensure($project, $request->user());
        }

        return Inertia::render('planner/Index', [
            'publishing' => PlannerWorkflow::described($project),
            'posts' => $project->posts()->orderBy('at')->get()->map(fn (Post $post) => $post->card())->values(),
            // Who can write a post over for each platform
            'agents' => Agent::query()->of($project)->orderBy('name')->get(['ref_id', 'name'])->map(fn (Agent $agent) => ['ref_id' => $agent->ref_id, 'name' => $agent->name])->values(),
        ]);
    }

    /** A new draft, on the day it was asked for. */
    public function store(Request $request, Project $project): JsonResponse
    {
        Gate::authorize('contribute', $project);

        $validated = $request->validate([
            'at' => ['nullable', 'date'],
            'title' => ['nullable', 'string', 'max:200'],
        ]);

        $post = PostEdits::make($project, $request->user(), $validated['at'] ?? null, $validated['title'] ?? '');

        return response()->json(['post' => $post->card()], 201);
    }

    /** What was changed: its words, pictures, versions or when (PostEdits). */
    public function update(Request $request, Project $project, Post $post): JsonResponse
    {
        Gate::authorize('contribute', $project);

        PostEdits::apply($post, $request->validate(PostEdits::rules()), $request->user());

        return response()->json(['post' => $post->card()]);
    }

    /** Moved along: approved, scheduled, or back to a draft (PostEdits). */
    public function status(Request $request, Project $project, Post $post): JsonResponse
    {
        Gate::authorize('contribute', $project);

        $to = $request->validate(['status' => ['required', Rule::in(PostEdits::MOVES)]])['status'];
        PostEdits::move($post, $to, $request->user());

        return response()->json(['post' => $post->card()]);
    }

    /**
     * Published now, rather than at its time -- or, having failed on a
     * platform, tried again there; never again where it went out already.
     */
    public function publish(Request $request, Project $project, Post $post): JsonResponse
    {
        Gate::authorize('contribute', $project);

        if (! in_array($post->status, [Post::APPROVED, Post::SCHEDULED, Post::FAILED], true)) {
            throw ValidationException::withMessages(['status' => match ($post->status) {
                Post::POSTED => 'It has gone out already.',
                Post::PUBLISHING => 'It is going out now.',
                default => 'Approve it first.',
            }]);
        }

        if (! $post->ready()) {
            throw ValidationException::withMessages(['status' => 'Mend what each platform\'s tab says first.']);
        }

        $post->updated_by = $request->user()?->id;
        PlannerWorkflow::ensure($project, $request->user());
        Publishing::start($post, $post->status === Post::FAILED ? Publishing::AGAIN : Publishing::NOW);

        return response()->json(['post' => $post->refresh()->card()]);
    }

    /**
     * Each platform's version, written by one of the project's agents from
     * what the post says -- for the page to put in, to read and change:
     * nothing is kept here.
     */
    public function write(Request $request, Project $project, Post $post, Writer $writer): JsonResponse
    {
        Gate::authorize('contribute', $project);

        $ref = (string) $request->validate(['agent' => ['required', 'string', 'max:16']])['agent'];
        $agent = Agent::query()->of($project)->where('ref_id', $ref)->first()
            ?? throw ValidationException::withMessages(['agent' => 'Choose one of the project\'s agents.']);

        if (in_array($post->status, Post::OUT, true)) {
            throw ValidationException::withMessages(['post' => 'It is out already.']);
        }

        if (trim($post->text) === '' || $post->goingTo() === []) {
            throw ValidationException::withMessages(['post' => trim($post->text) === ''
                ? 'Write what it says first: each platform\'s version is written from it.'
                : 'Turn on a platform for it to go to first.']);
        }

        try {
            return response()->json($writer->write($agent, $post, $request->user()));
        } catch (AiFailed $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    public function destroy(Project $project, Post $post): JsonResponse
    {
        Gate::authorize('contribute', $project);

        $post->delete();

        return response()->json(['deleted' => true]);
    }
}
