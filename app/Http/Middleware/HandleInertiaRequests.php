<?php

namespace App\Http\Middleware;

use App\Models\Chat\ChatRoom;
use App\Models\Project;
use App\Support\Apps;
use App\Support\Copyright;
use App\Support\Cutout\Cutout;
use App\Support\Design\SystemParts;
use App\Support\Live\Collab;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Inertia\Middleware;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that's loaded on the first page visit.
     *
     * @see https://inertiajs.com/server-side-setup#root-template
     *
     * @var string
     */
    protected $rootView = 'app';

    /**
     * Determines the current asset version.
     *
     * @see https://inertiajs.com/asset-versioning
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default.
     *
     * @see https://inertiajs.com/shared-data
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'name' => config('app.name'),
            // Whose the app is, for the foot of the pages anyone may read
            'copyright' => Copyright::line(),
            'auth' => [
                'user' => $request->user(),
            ],
            // Resolved as the page renders, after route binding
            'project' => fn () => $this->currentProject($request),
            // Messages from others not yet read, in every room the user shares
            'unreadChats' => fn () => $request->user() ? ChatRoom::unreadTotal($request->user()) : 0,
            'projects' => fn () => $request->user()?->projects()->orderBy('name')->get()
                ->map(fn (Project $project) => $project->only(['ref_id', 'name'])),
            // Whether notes and boards are edited live, through the collaboration server
            'collab' => Collab::enabled(),
            // Whether the photo editor can remove a photo's background: this machine has the model for it
            'cutOut' => Cutout::on(),
            'sidebarOpen' => ! $request->hasCookie('sidebar_state') || $request->cookie('sidebar_state') === 'true',
            // What the sidebar shows here: the space's apps that are on, grouped its way
            'sidebar' => fn () => $request->user() ? Apps::sidebar($request->user(), $this->projectOf($request)) : null,
            // Which of the system's parts, as its admins changed them, the
            // page should draw with: fetched again when this moves on
            'systemParts' => fn () => SystemParts::version(),
        ];
    }

    /**
     * The project the page is in, with the user's role there: the one in the
     * URL, or the one the note, board, table or file being shown belongs to.
     * Null on the user's own things.
     *
     * @return array{ref_id: string, name: string, role: string|null, inbox: int}|null
     */
    private function currentProject(Request $request): ?array
    {
        $user = $request->user();
        $project = $this->projectOf($request);

        if (! $project instanceof Project || ! $user) {
            return null;
        }

        return [
            ...$project->only(['ref_id', 'name']),
            'role' => $project->roleOf($user),
            // Its chats with customers still to be answered, for the sidebar
            'inbox' => ChatRoom::query()->customers($project)->where('status', ChatRoom::OPEN)->count(),
        ];
    }

    /**
     * The project the page is in: the one in the URL, or the one the note,
     * board, table or file being shown belongs to.
     */
    private function projectOf(Request $request): ?Project
    {
        $project = $request->route('project');

        if (! $project instanceof Project) {
            $project = collect($request->route()?->parameters() ?? [])
                ->first(fn ($bound) => $bound instanceof Model && $bound->getAttribute('project_id') !== null)
                ?->getRelationValue('project');
        }

        return $project instanceof Project ? $project : null;
    }
}
