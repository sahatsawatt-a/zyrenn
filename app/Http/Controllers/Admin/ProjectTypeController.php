<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Apps\ProjectType;
use App\Models\Project;
use App\Support\Apps;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Project types, as app admins keep them: each a template of groups and the
 * apps a new project of it starts with; and the layout of a person's own
 * space beside them. Changing a type changes what the projects of it show,
 * but never their own switches.
 */
class ProjectTypeController extends Controller
{
    public function index(): Response
    {
        Gate::authorize('admin');

        $used = Project::query()->selectRaw('type, count(*) as count')->groupBy('type')->pluck('count', 'type');
        $personal = Apps::personal();

        return Inertia::render('admin/ProjectTypes', [
            'types' => ProjectType::query()->types()->get()
                ->map(fn (ProjectType $type) => [...$type->shown(), 'projects' => (int) ($used[$type->key] ?? 0)])
                ->values(),
            'personal' => ['groups' => $personal->groups, 'on' => $personal->on],
            'apps' => Apps::registry(),
        ]);
    }

    /** A new type: as given, or, with no groups said, a copy of General. */
    public function store(Request $request): RedirectResponse
    {
        Gate::authorize('admin');

        $valid = $request->validate([
            'name' => ['required', 'string', 'max:60'],
            'description' => ['nullable', 'string', 'max:500'],
            'icon' => ['nullable', 'string', 'max:64'],
            ...Apps::layoutRules(personal: false, required: false),
        ]);

        $from = ProjectType::query()->types()->where('key', ProjectType::GENERAL)->first();
        $groups = isset($valid['groups']) ? Apps::cleanGroups($valid['groups']) : ($from->groups ?? Apps::personalTemplate()['groups']);
        $on = $valid['on'] ?? ($from->on ?? []);
        $this->placedOrFail($groups, $on);

        $type = new ProjectType([
            'key' => $this->keyFor($valid['name']),
            'name' => trim($valid['name']),
            'description' => trim((string) ($valid['description'] ?? '')),
            'icon' => $valid['icon'] ?? ($from->icon ?? 'layout-grid'),
            'groups' => $groups,
            'on' => array_values(array_unique($on)),
            'sort_order' => (int) ProjectType::query()->types()->max('sort_order') + 1,
        ]);
        $type->save();

        return back();
    }

    public function update(Request $request, ProjectType $type): RedirectResponse
    {
        Gate::authorize('admin');
        abort_if($type->personal, 404);

        $valid = $request->validate([
            'name' => ['sometimes', 'string', 'max:60'],
            'description' => ['sometimes', 'nullable', 'string', 'max:500'],
            'icon' => ['sometimes', 'string', 'max:64'],
            ...Apps::layoutRules(personal: false, required: false),
        ]);

        $groups = isset($valid['groups']) ? Apps::cleanGroups($valid['groups']) : $type->groups;
        $on = $valid['on'] ?? $type->on;
        $this->placedOrFail($groups, $on);

        $type->fill([
            ...(isset($valid['name']) ? ['name' => trim($valid['name'])] : []),
            ...(array_key_exists('description', $valid) ? ['description' => trim((string) $valid['description'])] : []),
            ...(isset($valid['icon']) ? ['icon' => $valid['icon']] : []),
            'groups' => $groups,
            'on' => array_values(array_unique($on)),
        ])->save();

        return back();
    }

    /**
     * A type gone: the projects of it become another first -- refused when
     * none is named while some are, and for the last type there is.
     */
    public function destroy(Request $request, ProjectType $type): RedirectResponse
    {
        Gate::authorize('admin');
        abort_if($type->personal, 404);

        $valid = $request->validate([
            'move_to' => ['nullable', 'string', Rule::in(ProjectType::keys()), Rule::notIn([$type->key])],
        ]);

        if (ProjectType::query()->types()->count() <= 1) {
            throw ValidationException::withMessages(['type' => __('There has to be at least one project type.')]);
        }

        $using = Project::query()->where('type', $type->key)->count();

        if ($using > 0 && empty($valid['move_to'])) {
            throw ValidationException::withMessages(['move_to' => __('Say what its :count projects become.', ['count' => $using])]);
        }

        DB::transaction(function () use ($type, $valid) {
            if (! empty($valid['move_to'])) {
                Project::query()->where('type', $type->key)->update(['type' => $valid['move_to']]);
            }

            $type->delete();
        });

        return back();
    }

    /** The types in a new order, by key. */
    public function order(Request $request): RedirectResponse
    {
        Gate::authorize('admin');

        $valid = $request->validate([
            'keys' => ['required', 'array'],
            'keys.*' => ['string', 'distinct'],
        ]);

        // Those named first, in that order; the rest after them, as they were
        $named = array_values($valid['keys']);
        $order = [...$named, ...array_values(array_diff(ProjectType::keys(), $named))];

        DB::transaction(function () use ($order) {
            foreach ($order as $at => $key) {
                ProjectType::query()->types()->where('key', $key)->update(['sort_order' => $at]);
            }
        });

        return back();
    }

    /** The layout of a person's own space: its groups, and what starts on. */
    public function personal(Request $request): RedirectResponse
    {
        Gate::authorize('admin');

        $valid = $request->validate(Apps::layoutRules(personal: true));
        $groups = Apps::cleanGroups($valid['groups']);
        $this->placedOrFail($groups, $valid['on']);

        $layout = ProjectType::query()->where('personal', true)->first()
            ?? tap(new ProjectType(['key' => ProjectType::PERSONAL, 'name' => 'Personal', 'icon' => 'user']), function (ProjectType $layout) {
                $layout->personal = true;
            });
        $layout->groups = $groups;
        $layout->on = array_values(array_unique($valid['on']));
        $layout->save();

        return back();
    }

    /**
     * @param  list<array{title: string|null, apps: list<string>}>  $groups
     * @param  array<array-key, mixed>  $on
     */
    private function placedOrFail(array $groups, array $on): void
    {
        $problem = Apps::unplaced($groups, $on);

        if ($problem !== null) {
            throw ValidationException::withMessages(['on' => $problem]);
        }
    }

    /** A key for a new type, from its name, that no other type has. */
    private function keyFor(string $name): string
    {
        $base = Str::slug($name) ?: 'type';
        $key = $base;

        for ($n = 2; ProjectType::query()->where('key', $key)->exists(); $n++) {
            $key = "{$base}-{$n}";
        }

        return $key;
    }
}
