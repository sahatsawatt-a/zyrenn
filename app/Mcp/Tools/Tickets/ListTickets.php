<?php

namespace App\Mcp\Tools\Tickets;

use App\Mcp\Tools\TicketTool;
use App\Models\Ticket\Ticket;
use App\Support\Tickets\CodeRefs;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Builder;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description('List a project\'s tickets -- the bugs to fix and features to add it has been asked for -- newest first unless "order" says, each as a line: number, type, status, priority, title, unit. Those still to do unless "status" says otherwise; "assignee" and "priority" narrow them, as the tickets page does; "commit" finds the ones a commit found or fixed. get-ticket reads one in full.')]
class ListTickets extends TicketTool
{
    private const LEFT = 'left';

    private const ALL = 'all';

    /** The orders a list can come in, as the tickets page offers them. */
    private const ORDERS = ['newest', 'oldest', 'priority', 'changed'];

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'status' => $schema->string()->enum([self::LEFT, self::ALL, ...Ticket::STATUSES])
                ->description('"left" (the default) for what is still to be done -- open, in progress or on hold -- "all", or one status: "open", "in_progress", "on_hold" (waiting on something first: leave it until that is so), "done", "dropped" (looked at and turned down).'),
            'type' => $schema->string()->enum(Ticket::TYPES)->description('Only bugs, or only features.'),
            'unit' => $schema->string()->max(64)->description('Only those about this part of the product.'),
            'search' => $schema->string()->max(255)->description('Only those with this text in the title or the body.'),
            'commit' => $schema->string()->max(300)->description('Only those found or fixed in this commit: its id (seven characters or more) or its GitHub address.'),
            'assignee' => $schema->string()->max(255)->description('Only those given to this member, by email; "me" for whoever asks, "" for those given to nobody.'),
            'priority' => $schema->string()->enum(Ticket::PRIORITIES)->description('Only those of this priority.'),
            'order' => $schema->string()->enum(self::ORDERS)->description('"newest" (the default) or "oldest" by number, "priority" (high first, newest first among equals), or "changed" (most recently changed first).'),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $project = $this->targetProject($request);

        $validated = $request->validate([
            'status' => ['sometimes', 'in:'.implode(',', [self::LEFT, self::ALL, ...Ticket::STATUSES])],
            'type' => ['sometimes', 'in:'.implode(',', Ticket::TYPES)],
            'unit' => ['sometimes', 'string', 'max:64'],
            'search' => ['sometimes', 'string', 'max:255'],
            'commit' => ['sometimes', 'string', 'max:300'],
            'assignee' => ['sometimes', 'nullable', 'string', 'max:255'],
            'priority' => ['sometimes', 'in:'.implode(',', Ticket::PRIORITIES)],
            'order' => ['sometimes', 'in:'.implode(',', self::ORDERS)],
        ]);

        // Whose: one member by email (refused when nobody has it), the one asking, or nobody
        $who = array_key_exists('assignee', $validated) ? trim((string) $validated['assignee']) : null;
        $assignee = match (true) {
            $who === null, $who === '' => null,
            mb_strtolower($who) === 'me' => $request->user(),
            default => $this->memberWith($project, $who),
        };

        $status = $validated['status'] ?? self::LEFT;
        $search = mb_strtolower(trim($validated['search'] ?? ''));

        $tickets = $project->tickets()
            ->with('assignee:id,email')
            ->when($status === self::LEFT, fn (Builder $query) => $query->whereIn('status', Ticket::UNSETTLED))
            ->when(in_array($status, Ticket::STATUSES, true), fn (Builder $query) => $query->where('status', $status))
            ->when(isset($validated['type']), fn (Builder $query) => $query->where('type', $validated['type']))
            ->when(isset($validated['unit']), fn (Builder $query) => $query->whereRaw('lower(unit) = ?', [mb_strtolower(trim($validated['unit']))]))
            ->when($search !== '', fn (Builder $query) => $query->where(fn (Builder $either) => $either
                ->whereRaw('lower(title) like ?', ["%{$search}%"])
                ->orWhereRaw('lower(body) like ?', ["%{$search}%"])))
            ->when($who === '', fn (Builder $query) => $query->whereNull('assigned_to'))
            ->when($assignee !== null, fn (Builder $query) => $query->where('assigned_to', $assignee?->getAuthIdentifier()))
            ->when(isset($validated['priority']), fn (Builder $query) => $query->where('priority', $validated['priority']))
            ->when(($validated['order'] ?? 'newest') === 'oldest', fn (Builder $query) => $query->orderBy('number'))
            ->when(($validated['order'] ?? null) === 'priority', fn (Builder $query) => $query
                ->orderByRaw("case priority when 'high' then 0 when 'normal' then 1 else 2 end"))
            ->when(($validated['order'] ?? null) === 'changed', fn (Builder $query) => $query->orderByDesc('updated_at'))
            ->orderByDesc('number')
            ->get();

        if (isset($validated['commit'])) {
            $sha = CodeRefs::read($validated['commit'], null);
            $tickets = $tickets->filter(fn (Ticket $ticket) => $sha !== null && $sha['kind'] === 'commit' && CodeRefs::hasCommit($ticket, $sha['value']))->values();
        }

        return Response::structured([
            'project' => $project->only(['ref_id', 'name']),
            'tickets' => $tickets->map(fn (Ticket $ticket) => $this->described($ticket, full: false))->all(),
            // The parts tickets here are about, to file the next one under the same name
            'units' => $project->tickets()->where('unit', '!=', '')->distinct()->orderBy('unit')->pluck('unit')->all(),
            'url' => route('projects.tickets.index', $project),
        ]);
    }
}
