<?php

namespace App\Support\Dashboard;

use App\Models\AuditEvent;
use App\Models\Board\Board;
use App\Models\Browser\BrowserRun;
use App\Models\Browser\BrowserSuite;
use App\Models\Note\Note;
use App\Models\Product\ProductElement;
use App\Models\Product\ProductRequest;
use App\Models\Project;
use App\Models\Table\Table;
use App\Models\Ticket\Ticket;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Workflow\RunStatus;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * A project at a glance: its tickets by how far along they are, what is
 * being built, whether its workflows and browser checks are running well,
 * and what happened in it lately -- as a card on someone's own dashboard,
 * or in full on the project's.
 */
final class Glance
{
    /** Product parts still being made, as the tree says. */
    private const BUILDING = ['building', 'partial', 'verifying'];

    /** Workflow audit lines too frequent to be news. */
    private const QUIET = ['workflow.run'];

    /**
     * A card for each of the user's projects, the busiest first; the page
     * shows the first few as cards and the rest by name.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function projects(User $user): array
    {
        $projects = $user->projects()->get();
        $ids = array_values($projects->map(fn (Project $project) => $project->id)->all());

        // Each part read once for all of them, not once a project (13
        // statements a project before)
        $tickets = self::ticketCounts($ids);
        $building = self::buildingOf($ids, 3);
        $running = self::runningOf($ids);
        $activity = self::activityOf($projects, 1);

        return $projects
            ->map(fn (Project $project) => [
                'ref_id' => $project->ref_id,
                'name' => $project->name,
                'role' => $project->getRelationValue('pivot')?->getAttribute('role'),
                'tickets' => $tickets[$project->id],
                'building' => $building[$project->id],
                'running' => $running[$project->id],
                'last' => $activity[$project->id][0] ?? null,
            ])
            ->sortByDesc(fn (array $card) => $card['last']['at'] ?? '')
            ->values()
            ->all();
    }

    /**
     * A project's own dashboard, in full.
     *
     * @return array<string, mixed>
     */
    public static function project(Project $project): array
    {
        return [
            'tickets' => self::tickets($project),
            'building' => self::buildingOf([$project->id], 6)[$project->id],
            'running' => self::runningOf([$project->id])[$project->id],
            'activity' => self::activity($project, 8),
        ];
    }

    /**
     * How many tickets stand where, who has those in progress and what those
     * on hold wait on.
     *
     * @return array{counts: array{open: int, in_progress: int, on_hold: int}, in_progress: array<int, array<string, mixed>>, on_hold: array<int, array<string, mixed>>}
     */
    private static function tickets(Project $project): array
    {
        $line = fn (Ticket $ticket) => [
            'number' => $ticket->number,
            'title' => $ticket->title,
            'assignee' => $ticket->assignee?->name,
            'reason' => $ticket->reason,
            'href' => route('projects.tickets.index', [$project, 'ticket' => $ticket->number]),
        ];

        return [
            'counts' => self::ticketCounts([$project->id])[$project->id],
            'in_progress' => $project->tickets()->where('status', Ticket::IN_PROGRESS)->with('assignee:id,name')
                ->latest('updated_at')->limit(4)->get()->map($line)->values()->all(),
            'on_hold' => $project->tickets()->where('status', Ticket::ON_HOLD)->with('assignee:id,name')
                ->latest('updated_at')->limit(2)->get()->map($line)->values()->all(),
        ];
    }

    /**
     * How many of each project's tickets stand where, by project id.
     *
     * @param  list<int>  $ids
     * @return array<int, array{open: int, in_progress: int, on_hold: int}>
     */
    private static function ticketCounts(array $ids): array
    {
        $counts = Ticket::query()->whereIn('project_id', $ids)
            ->whereIn('status', Ticket::UNSETTLED)
            ->groupBy('project_id', 'status')->selectRaw('project_id, status, count(*) as n')->get()
            ->groupBy('project_id');

        return collect($ids)->mapWithKeys(function (int $id) use ($counts) {
            $of = $counts->get($id, collect())->pluck('n', 'status');

            return [$id => [
                'open' => (int) ($of[Ticket::OPEN] ?? 0),
                'in_progress' => (int) ($of[Ticket::IN_PROGRESS] ?? 0),
                'on_hold' => (int) ($of[Ticket::ON_HOLD] ?? 0),
            ]];
        })->all();
    }

    /**
     * What the product tree says is being made in each project, the first
     * $most of each, by project id.
     *
     * @param  list<int>  $ids
     * @return array<int, array<int, array{code: string, name: string, status: string}>>
     */
    private static function buildingOf(array $ids, int $most): array
    {
        $ranked = ProductElement::query()->whereIn('project_id', $ids)
            ->where('kind', 'capability')->whereIn('status', self::BUILDING)
            ->select(['project_id', 'code', 'name', 'status'])
            ->selectRaw("row_number() over (partition by project_id order by case status when 'building' then 0 when 'verifying' then 1 else 2 end, updated_at desc) as place");

        $parts = DB::query()->fromSub($ranked->toBase(), 'ranked')->where('place', '<=', $most)
            ->orderBy('place')->get()->groupBy('project_id');

        return collect($ids)->mapWithKeys(fn (int $id) => [$id => $parts->get($id, collect())
            ->map(fn (\stdClass $part) => ['code' => (string) $part->code, 'name' => (string) $part->name, 'status' => (string) $part->status])
            ->values()
            ->all()])->all();
    }

    /**
     * Whether each project's workflows and checks run well, and new
     * requests, by project id.
     *
     * @param  list<int>  $ids
     * @return array<int, array{workflows_on: int, runs_failed: int, suites: int, suites_failing: int, requests_new: int}>
     */
    private static function runningOf(array $ids): array
    {
        $workflows = Workflow::query()->whereIn('project_id', $ids)->get(['id', 'project_id', 'enabled']);
        $suites = BrowserSuite::query()->whereIn('project_id', $ids)->pluck('project_id', 'id');

        $failed = WorkflowRun::query()
            ->whereIn('workflow_id', $workflows->pluck('id'))
            ->whereHas('version', fn (Builder $v) => $v->where('kind', '!=', WorkflowVersion::TEST))
            ->where('status', RunStatus::Failed->value)
            ->where('finished_at', '>=', Carbon::now()->subDay())
            ->groupBy('workflow_id')->selectRaw('workflow_id, count(*) as n')->pluck('n', 'workflow_id');

        // Each suite's last run that ended, failed
        $latestRuns = BrowserRun::query()->whereIn('suite_id', $suites->keys())
            ->where('trial', false)->whereIn('state', [BrowserRun::PASSED, BrowserRun::FAILED])
            ->groupBy('suite_id')->selectRaw('max(id)');
        $failing = BrowserRun::query()->whereIn('id', $latestRuns)->where('state', BrowserRun::FAILED)->pluck('suite_id')
            ->map(fn ($suite) => $suites[$suite])->countBy();

        $requests = ProductRequest::query()->whereIn('project_id', $ids)->where('status', 'new')
            ->groupBy('project_id')->selectRaw('project_id, count(*) as n')->pluck('n', 'project_id');

        return collect($ids)->mapWithKeys(function (int $id) use ($workflows, $suites, $failed, $failing, $requests) {
            $own = $workflows->where('project_id', $id);

            return [$id => [
                'workflows_on' => $own->where('enabled', true)->count(),
                'runs_failed' => (int) $own->sum(fn (Workflow $workflow) => (int) ($failed[$workflow->id] ?? 0)),
                'suites' => $suites->filter(fn ($project) => (int) $project === $id)->count(),
                'suites_failing' => (int) ($failing[$id] ?? 0),
                'requests_new' => (int) ($requests[$id] ?? 0),
            ]];
        })->all();
    }

    /**
     * What happened in it lately, by whom: notes, boards and tables changed,
     * tickets filed and moved on, workflows and connections set up.
     *
     * @return array<int, array{who: string|null, text: string, at: string, href: string|null}>
     */
    public static function activity(Project $project, int $most): array
    {
        return self::activityOf(collect([$project]), $most)[$project->id];
    }

    /**
     * What happened in each project lately, the newest $most of each, by
     * project id: read once for all of them.
     *
     * @param  Collection<int, Project>|\Illuminate\Database\Eloquent\Collection<int, Project>  $projects
     * @return array<int, array<int, array{who: string|null, text: string, at: string, href: string|null}>>
     */
    private static function activityOf(Collection $projects, int $most): array
    {
        $since = Carbon::now()->subDays(30);
        $ids = array_values($projects->map(fn (Project $project) => $project->id)->all());
        $byId = $projects->keyBy('id');

        /** @var array<int, list<array{who: string|null, text: string, at: mixed, href: string|null}>> $lines */
        $lines = array_fill_keys($ids, []);
        $add = function (Collection $found) use (&$lines) {
            foreach ($found as [$project, $line]) {
                $lines[$project][] = $line;
            }
        };

        foreach ([[Note::class, 'note', 'notes.show'], [Board::class, 'board', 'boards.show'], [Table::class, 'table', 'tables.show']] as [$class, $word, $page]) {
            /** @var Builder<Model> $edited */
            $edited = $class::query()->where('updated_at', '>=', $since)
                // A synced block is no note of its own to open
                ->when($class === Note::class, fn (Builder $notes) => $notes->where('synced', false));
            $add(self::newestOf($edited, $ids, 'updated_at', $most)
                ->with('editor:id,name')->get()
                ->map(fn (Model $thing) => [$thing->getAttribute('project_id'), [
                    'who' => $thing->getRelationValue('editor')?->getAttribute('name'),
                    'text' => "edited the {$word} “".($thing->getAttribute('title') ?: 'Untitled').'”',
                    'at' => $thing->getAttribute('updated_at'),
                    'href' => route($page, $thing),
                ]]));
        }

        $add(self::newestOf(Ticket::query()->where('updated_at', '>=', $since), $ids, 'updated_at', $most)
            ->with(['creator:id,name', 'assignee:id,name'])->get()
            ->map(fn (Ticket $ticket) => [$ticket->project_id, [
                // Filed, by whoever filed it; moved on, by whoever has it
                'who' => $ticket->status === Ticket::OPEN || $ticket->assignee === null
                    ? $ticket->creator?->name
                    : $ticket->assignee->name,
                'text' => match ($ticket->status) {
                    Ticket::DONE => "closed #{$ticket->number} {$ticket->title}",
                    Ticket::DROPPED => "turned down #{$ticket->number} {$ticket->title}",
                    Ticket::ON_HOLD => "put #{$ticket->number} {$ticket->title} on hold",
                    Ticket::IN_PROGRESS => "is on #{$ticket->number} {$ticket->title}",
                    default => "filed #{$ticket->number} {$ticket->title}",
                },
                'at' => $ticket->updated_at,
                'href' => route('projects.tickets.index', [$byId[$ticket->project_id], 'ticket' => $ticket->number]),
            ]]));

        $add(self::newestOf(AuditEvent::query()->where('created_at', '>=', $since)->whereNotIn('action', self::QUIET), $ids, 'id', $most)
            ->with('actor:id,name')->get()
            ->map(fn (AuditEvent $event) => [$event->project_id, [
                'who' => $event->actor?->name,
                'text' => self::said($event),
                'at' => $event->created_at,
                'href' => null,
            ]]));

        return array_map(function (array $all) use ($most) {
            /** @var Collection<int, array{who: string|null, text: string, at: mixed, href: string|null}> $found */
            $found = collect($all);

            return $found
                ->filter(fn (array $line) => $line['at'] !== null)
                ->sortByDesc(fn (array $line) => Carbon::parse($line['at'])->getTimestamp())
                ->take($most)
                ->map(fn (array $line) => [...$line, 'at' => Carbon::parse($line['at'])->toIso8601String()])
                ->values()
                ->all();
        }, $lines);
    }

    /**
     * Of what $query finds, the newest $most of each project by $by, newest
     * first: one statement for every project.
     *
     * @template TModel of Model
     *
     * @param  Builder<TModel>  $query
     * @param  list<int>  $ids
     * @param  'updated_at'|'id'  $by
     * @return Builder<TModel>
     */
    private static function newestOf(Builder $query, array $ids, string $by, int $most): Builder
    {
        $ranked = (clone $query)->whereIn('project_id', $ids)->select('id')
            ->selectRaw("row_number() over (partition by project_id order by {$by} desc) as place");

        return $query->getModel()->newQuery()
            ->whereIn('id', DB::query()->fromSub($ranked->toBase(), 'ranked')->where('place', '<=', $most)->select('id'))
            ->latest($by);
    }

    private static function said(AuditEvent $event): string
    {
        $name = '“'.($event->subject_name ?: 'one').'”';

        return match ($event->action) {
            'workflow.published' => "published the workflow {$name}",
            'workflow.version_restored' => "went back to an earlier version of {$name}",
            'workflow.version_to_draft' => "brought an earlier version of {$name} into its draft",
            'workflow.enabled' => "switched on {$name}",
            'workflow.disabled' => "switched off {$name}",
            'workflow.approved' => "approved a step of {$name}",
            'workflow.rejected' => "rejected a step of {$name}",
            'workflow.created' => "made the workflow {$name}",
            'workflow.deleted' => "deleted the workflow {$name}",
            'workflow.stopped' => "stopped a run of {$name}",
            'connection.added' => "added the connection {$name}",
            'connection.changed' => "changed the connection {$name}",
            'connection.removed' => "removed the connection {$name}",
            default => str_replace('.', ' ', $event->action)." {$name}",
        };
    }
}
