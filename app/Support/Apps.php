<?php

namespace App\Support;

use App\Models\Apps\ProjectType;
use App\Models\Project;
use App\Models\User;
use Closure;

/**
 * The apps a space shows, and how its sidebar groups them
 * (resources/js/types/apps.ts). A project shows its type's groups with the
 * apps that are on -- its type's, changed by its own switches; a person's own
 * space, the layout an app admin keeps, changed by their switches. Switching
 * an app off only hides it: its pages still open by link, and MCP still
 * reaches it.
 */
final class Apps
{
    /**
     * Every app, and whether it belongs to projects only (a customer inbox,
     * a product, tickets and prototypes have no place in one's own space).
     */
    public const REGISTRY = [
        'chat' => false,
        'inbox' => true,
        'planner' => true,
        'notes' => false,
        'boards' => false,
        'tables' => false,
        'sheets' => false,
        'exercises' => false,
        'drive' => false,
        'maps' => false,
        'trips' => false,
        'designs' => false,
        'cad' => false,
        'circuits' => false,
        'things' => false,
        'parts' => false,
        'media' => false,
        'music' => false,
        'workflows' => false,
        'agents' => false,
        'knowledge' => false,
        'product' => true,
        'tickets' => true,
        'prototypes' => true,
        'browser_checks' => false,
        'lab' => false,
        'downloads' => false,
    ];

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::REGISTRY);
    }

    /** @return list<array{key: string, project_only: bool}> */
    public static function registry(): array
    {
        return array_map(fn (string $key) => ['key' => $key, 'project_only' => self::REGISTRY[$key]], self::keys());
    }

    // ------------------------------------------------------------ Templates

    /**
     * The types a new install starts with, and the personal layout -- an app
     * admin changes them from there. Every app sits in a group of each, the
     * ones that are off as well, so switching one on puts it in its place.
     *
     * @return list<array{key: string, name: string, description: string, icon: string, groups: list<array{title: string|null, apps: list<string>}>, on: list<string>}>
     */
    public static function templates(): array
    {
        $group = fn (string $title, string ...$apps) => ['title' => $title, 'apps' => array_values($apps)];
        $talk = $group('Talk', 'inbox', 'planner', 'chat');
        $work = $group('Work', 'notes', 'boards', 'tables', 'sheets', 'exercises', 'designs', 'cad', 'circuits', 'things', 'parts', 'drive', 'media', 'music');
        $places = $group('Places', 'maps', 'trips');
        $automate = $group('Automate', 'workflows', 'agents', 'knowledge', 'lab', 'downloads');
        $build = $group('Build', 'product', 'tickets', 'prototypes', 'browser_checks');
        $general = [$talk, $work, $places, $automate, $build];

        return [
            [
                'key' => 'software', 'name' => 'Software', 'icon' => 'code',
                'description' => 'From gathering what is wanted to shipping it: requests, designs and prototypes, tickets, and checks in a real browser.',
                'groups' => [
                    $group('Gather', 'inbox', 'planner', 'chat', 'product'),
                    $group('Design', 'notes', 'boards', 'prototypes', 'designs', 'cad', 'circuits', 'things', 'parts', 'media', 'music'),
                    $group('Build', 'tickets', 'workflows', 'tables', 'sheets', 'exercises', 'drive'),
                    $group('Check', 'browser_checks'),
                    $places,
                    $group('Automate', 'agents', 'knowledge', 'lab', 'downloads'),
                ],
                'on' => ['inbox', 'planner', 'chat', 'product', 'notes', 'boards', 'prototypes', 'tickets', 'workflows', 'tables', 'sheets', 'drive', 'browser_checks'],
            ],
            [
                'key' => 'customer-service', 'name' => 'Customer service', 'icon' => 'headset',
                'description' => 'Answering customers on every service, with agents and a knowledge base to help, and workflows to do the rest.',
                'groups' => [
                    $talk,
                    $automate,
                    $group('Work', 'notes', 'tables', 'sheets', 'exercises', 'drive', 'media', 'boards', 'designs', 'cad', 'circuits', 'things', 'parts', 'music'),
                    $places,
                    $build,
                ],
                'on' => ['inbox', 'planner', 'chat', 'agents', 'knowledge', 'workflows', 'notes', 'tables', 'sheets', 'drive'],
            ],
            [
                'key' => 'hardware', 'name' => 'Hardware / IoT', 'icon' => 'cpu',
                'description' => 'Circuits and parts on boards, notes and tables of what was tried, and the product and its tickets.',
                'groups' => [
                    $group('Talk', 'chat', 'inbox', 'planner'),
                    $work,
                    $group('Build', 'product', 'tickets', 'prototypes', 'browser_checks'),
                    $places,
                    $automate,
                ],
                'on' => ['chat', 'notes', 'boards', 'tables', 'sheets', 'designs', 'cad', 'circuits', 'things', 'parts', 'drive', 'product', 'tickets'],
            ],
            [
                'key' => 'travel', 'name' => 'Travel', 'icon' => 'plane',
                'description' => 'Planning a trip together: places on a map, the days of the trip, and the notes and bookings around it.',
                'groups' => [
                    $group('Talk', 'chat', 'inbox', 'planner'),
                    $group('Work', 'notes', 'tables', 'sheets', 'exercises', 'drive', 'media', 'boards', 'designs', 'cad', 'circuits', 'things', 'parts', 'music'),
                    $places,
                    $automate,
                    $build,
                ],
                'on' => ['chat', 'notes', 'tables', 'sheets', 'drive', 'maps', 'trips'],
            ],
            [
                'key' => 'study', 'name' => 'Study', 'icon' => 'graduation-cap',
                'description' => 'Learning together: notes and lessons, boards to work things out on, and tables to keep what was found.',
                'groups' => [$group('Talk', 'chat', 'inbox', 'planner'), $work, $places, $automate, $build],
                'on' => ['chat', 'notes', 'boards', 'tables', 'sheets', 'exercises', 'drive'],
            ],
            [
                'key' => ProjectType::GENERAL, 'name' => 'General', 'icon' => 'layout-grid',
                'description' => 'Every app, for a project that does a bit of everything.',
                'groups' => $general,
                'on' => self::keys(),
            ],
        ];
    }

    /**
     * The layout a person's own space starts with: General's, without the
     * apps that belong to projects only, everything on.
     *
     * @return array{groups: list<array{title: string|null, apps: list<string>}>, on: list<string>}
     */
    public static function personalTemplate(): array
    {
        $general = collect(self::templates())->firstWhere('key', ProjectType::GENERAL);
        $groups = self::withoutProjectOnly($general['groups']);

        return ['groups' => $groups, 'on' => self::placed($groups)];
    }

    // ---------------------------------------------------------------- Spaces

    /** The project's type: its own, else General, else the first there is. */
    public static function typeOf(Project $project): ?ProjectType
    {
        return ProjectType::query()->types()->where('key', $project->type ?? ProjectType::GENERAL)->first()
            ?? ProjectType::query()->types()->where('key', ProjectType::GENERAL)->first()
            ?? ProjectType::query()->types()->first();
    }

    /** The layout of a person's own space, as an app admin keeps it. */
    public static function personal(): ProjectType
    {
        return ProjectType::query()->where('personal', true)->first()
            ?? new ProjectType(['key' => ProjectType::PERSONAL, 'name' => 'Personal', ...self::personalTemplate()]);
    }

    /**
     * A space's groups, and the apps on in it: a project's type with its own
     * switches, or the personal layout with a person's.
     *
     * @return array{groups: list<array{title: string|null, apps: list<string>}>, on: list<string>}
     */
    public static function of(User|Project $owner): array
    {
        if ($owner instanceof Project) {
            $type = self::typeOf($owner);
            $groups = $type ? $type->groups : self::personalTemplate()['groups'];
            $on = $type ? $type->on : self::keys();
            $switched = (array) ($owner->apps ?? []);
        } else {
            $layout = self::personal();
            $groups = self::withoutProjectOnly($layout->groups);
            $on = $layout->on;
            $switched = (array) ($owner->apps ?? []);
        }

        $placed = self::placed($groups);
        $on = array_values(array_filter(
            $placed,
            fn (string $app) => (bool) ($switched[$app] ?? in_array($app, $on, true)),
        ));

        return ['groups' => $groups, 'on' => $on];
    }

    /** Whether an app is on in a space: for its New menu, its glance. */
    public static function enabled(User|Project $owner, string $app): bool
    {
        return in_array($app, self::of($owner)['on'], true);
    }

    /**
     * What the sidebar shows (Sidebar): the space's groups with only its
     * apps that are on, a group with none left out; whether this person may
     * switch more on; and, in a project, its type.
     *
     * @return array{groups: list<array{title: string|null, apps: list<string>}>, more: bool, type: array{key: string, name: string}|null}
     */
    public static function sidebar(User $user, ?Project $project): array
    {
        $space = self::of($project ?? $user);
        $groups = [];

        foreach ($space['groups'] as $group) {
            $apps = array_values(array_filter($group['apps'], fn (string $app) => in_array($app, $space['on'], true)));

            if ($apps !== []) {
                $groups[] = ['title' => $group['title'], 'apps' => $apps];
            }
        }

        $type = $project ? self::typeOf($project) : null;

        return [
            'groups' => $groups,
            'more' => $project ? $user->can('contribute', $project) : true,
            'type' => $type ? ['key' => $type->key, 'name' => $type->name] : null,
        ];
    }

    // ------------------------------------------------------------- Layouts

    /**
     * The rules a layout keeps, as validation rules: groups with a title (or
     * one without) and known apps, each app in one group at most, and only
     * apps placed in a group switched on -- in the personal layout, none of
     * the apps that belong to projects only.
     *
     * @return array<string, mixed>
     */
    public static function layoutRules(bool $personal, bool $required = true): array
    {
        $need = $required ? 'required' : 'sometimes';

        return [
            'groups' => [$need, 'array', 'max:20', self::groupsRule($personal)],
            'groups.*.title' => ['present', 'nullable', 'string', 'max:40'],
            'groups.*.apps' => ['present', 'array'],
            'groups.*.apps.*' => ['string', 'in:'.implode(',', self::keys())],
            'on' => [$need, 'array'],
            'on.*' => ['string', 'in:'.implode(',', self::keys())],
        ];
    }

    private static function groupsRule(bool $personal): Closure
    {
        return function (string $attribute, mixed $groups, Closure $fail) use ($personal) {
            if (! is_array($groups)) {
                return;
            }

            $seen = [];
            $titles = [];

            foreach ($groups as $group) {
                $title = is_array($group) ? ($group['title'] ?? null) : null;
                $key = $title === null ? null : mb_strtolower(trim((string) $title));

                if (in_array($key, $titles, true)) {
                    $fail($title === null ? 'Only one group may go without a title.' : "There are two groups called \"{$title}\".");

                    return;
                }

                $titles[] = $key;

                foreach ((array) ($group['apps'] ?? []) as $app) {
                    if (in_array($app, $seen, true)) {
                        $fail("\"{$app}\" is in two groups; an app goes in one.");

                        return;
                    }

                    if ($personal && (self::REGISTRY[$app] ?? false)) {
                        $fail("\"{$app}\" belongs to projects only, not to a person's own space.");

                        return;
                    }

                    $seen[] = $app;
                }
            }
        };
    }

    /**
     * Checks that what is on is placed in a group; answers the problem, or null.
     *
     * @param  array<array-key, mixed>  $groups
     * @param  array<array-key, mixed>  $on
     */
    public static function unplaced(array $groups, array $on): ?string
    {
        $placed = self::placed($groups);
        $loose = array_values(array_diff(array_map('strval', $on), $placed));

        return $loose === [] ? null : 'Only apps in a group can be on: '.implode(', ', $loose).'.';
    }

    /**
     * Groups as given, cleaned: titles trimmed (empty is none), apps known.
     *
     * @param  array<array-key, mixed>  $groups
     * @return list<array{title: string|null, apps: list<string>}>
     */
    public static function cleanGroups(array $groups): array
    {
        return array_values(array_map(fn (array $group) => [
            'title' => filled($group['title'] ?? null) ? trim((string) $group['title']) : null,
            'apps' => array_values(array_intersect(array_map('strval', (array) ($group['apps'] ?? [])), self::keys())),
        ], array_filter($groups, 'is_array')));
    }

    /**
     * The apps in the groups, in order.
     *
     * @param  array<array-key, mixed>  $groups
     * @return list<string>
     */
    public static function placed(array $groups): array
    {
        return array_values(array_unique(array_merge([], ...array_map(fn ($group) => array_map('strval', (array) ($group['apps'] ?? [])), array_values($groups)))));
    }

    /**
     * @param  list<array{title: string|null, apps: list<string>}>  $groups
     * @return list<array{title: string|null, apps: list<string>}>
     */
    private static function withoutProjectOnly(array $groups): array
    {
        $kept = [];

        foreach ($groups as $group) {
            $apps = array_values(array_filter($group['apps'], fn (string $app) => ! (self::REGISTRY[$app] ?? true)));

            if ($apps !== []) {
                $kept[] = ['title' => $group['title'], 'apps' => $apps];
            }
        }

        return $kept;
    }
}
