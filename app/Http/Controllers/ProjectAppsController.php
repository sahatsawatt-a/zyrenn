<?php

namespace App\Http\Controllers;

use App\Models\Apps\ProjectType;
use App\Models\Project;
use App\Support\Apps;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

/**
 * Which apps a project shows: its type, and its own switches on top of it --
 * for its owners and editors. A new type only ever switches apps on, never
 * off; switching one off only hides it.
 */
class ProjectAppsController extends Controller
{
    /** The project types, for choosing one: a new project's, or a change. */
    public function types(): JsonResponse
    {
        return response()->json([
            'types' => ProjectType::query()->types()->get()->map(fn (ProjectType $type) => $type->shown())->values(),
        ]);
    }

    public function update(Request $request, Project $project): RedirectResponse
    {
        Gate::authorize('contribute', $project);

        $valid = $request->validate([
            'type' => ['sometimes', 'string', Rule::in(ProjectType::keys())],
            'apps' => ['sometimes', 'array'],
            'apps.*' => ['boolean'],
            'switch_on' => ['sometimes', 'boolean'],
        ]);

        $switched = (array) ($project->apps ?? []);

        foreach (array_keys($valid['apps'] ?? []) as $app) {
            abort_unless(in_array($app, Apps::keys(), true), 422, __('There is no app ":app".', ['app' => $app]));
        }

        if (isset($valid['type']) && $valid['type'] !== $project->type) {
            $was = Apps::of($project)['on'];
            $project->type = $valid['type'];

            // The same apps stay on as were: the new type's own "off" never
            // hides one, and its "on" brings none in unasked
            $now = Apps::of($project->forceFill(['apps' => $switched]))['on'];

            foreach (array_diff($was, $now) as $app) {
                $switched[$app] = true;
            }

            foreach (array_diff($now, $was) as $app) {
                $switched[$app] = false;
            }

            // ...and, asked to, what the new type has on comes on too
            if ($valid['switch_on'] ?? false) {
                foreach (ProjectType::query()->where('key', $valid['type'])->value('on') ?? [] as $app) {
                    $switched[$app] = true;
                }
            }
        }

        foreach ($valid['apps'] ?? [] as $app => $on) {
            $switched[$app] = (bool) $on;
        }

        $project->apps = $switched;
        $project->save();

        return back();
    }
}
