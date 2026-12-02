<?php

namespace App\Mcp\Tools;

use App\Models\Owner;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowFolder;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Support\Workflow\Again;
use App\Support\Workflow\Definition;
use App\Support\Workflow\DefinitionInvalid;
use App\Support\Workflow\DraftEdits;
use App\Support\Workflow\Engine;
use App\Support\Workflow\Layout;
use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\References;
use App\Support\Workflow\RunLimits;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\JsonSchema\Types\Type;
use InvalidArgumentException;

/**
 * Base for the workflow tools shared by both MCP servers: finding, listing
 * and folders are FiledTool's; workflows add their runs -- how each went,
 * step by step.
 *
 * @extends FiledTool<WorkflowFolder, Workflow>
 */
abstract class WorkflowTool extends FiledTool
{
    /** The most of one step's output shown in a run, unless that step is asked for. */
    protected const OUTPUT_BYTES = 2000;

    protected function noun(): string
    {
        return 'workflow';
    }

    /**
     * @return HasMany<WorkflowFolder, covariant Model&Owner>
     */
    protected function folders(Owner $owner): HasMany
    {
        return $owner->workflowFolders();
    }

    /**
     * @return HasMany<Workflow, covariant Model&Owner>
     */
    protected function things(Owner $owner): HasMany
    {
        return $owner->workflows();
    }

    protected function searchIn(): array
    {
        return ['title' => 'title'];
    }

    /**
     * @param  Workflow  $thing
     */
    protected function details(Model $thing): array
    {
        return [
            'steps' => count($thing->definition['nodes'] ?? []),
            'published' => $thing->publishedVersion?->number,
            'enabled' => (bool) $thing->enabled,
        ];
    }

    /**
     * One of the owner's runs, by ref_id.
     */
    protected function findRun(Owner $owner, string $refId): ?WorkflowRun
    {
        return WorkflowRun::where('ref_id', $refId)
            ->whereIn('workflow_id', $owner->workflows()->select('id'))
            ->first();
    }

    /**
     * A run as a client reads it: where it and each step stand, what each
     * gave out (cut short unless $full names that step), and its log.
     *
     * @return array<string, mixed>
     */
    protected function report(WorkflowRun $run, ?string $full = null): array
    {
        return [
            'ref_id' => $run->ref_id,
            'workflow' => $run->workflow->ref_id,
            'status' => $run->status->value,
            // Queued, waiting its turn: behind another of its chat, or for room
            ...Engine::isHeld($run) ? ['waiting_its_turn' => true] : [],
            'trigger' => $run->trigger,
            'reason' => $run->reason,
            'error' => $run->error,
            'version' => $run->version->kind === 'test' ? 'draft' : $run->version->number,
            'started_at' => $run->started_at?->toIso8601String(),
            'finished_at' => $run->finished_at?->toIso8601String(),
            ...array_filter(['again_of' => Again::from($run), 'tried_again' => Again::tries($run)]),
            'steps' => $run->steps()->orderBy('id')->get()->map(fn (WorkflowNodeRun $step) => array_filter([
                'key' => $step->node_key,
                'type' => $step->node_type,
                'status' => $step->status->value,
                'way' => $step->handle,
                'waiting_for' => $step->waiting_for,
                // Done in the run before, and not done again in this one
                'kept' => Again::kept($run, $step) ?: null,
                'output' => $step->node_key === $full ? $step->output : self::cut($step->output),
                'error' => $step->error['message'] ?? null,
            ], fn ($value) => $value !== null))->values()->all(),
            'log' => $run->logs()->orderBy('id')->limit(50)->pluck('message')->all(),
        ];
    }

    /**
     * A run just started, reported once it has ended or the seconds are up.
     *
     * @return array<string, mixed>
     */
    protected function reportAfter(WorkflowRun $run, int $seconds): array
    {
        $until = microtime(true) + $seconds;

        while (microtime(true) < $until && ! $run->refresh()->status->isFinal()) {
            usleep(250_000);
        }

        return $this->report($run->fresh() ?? $run);
    }

    /**
     * Output short enough to read at a glance; long, it says how to get it all.
     */
    private static function cut(mixed $output): mixed
    {
        $json = json_encode($output);

        return $json !== false && strlen($json) > self::OUTPUT_BYTES
            ? ['cut_short' => mb_strcut($json, 0, self::OUTPUT_BYTES).'…', 'note' => 'Pass "step" with this step\'s key for all of it.']
            : $output;
    }

    /**
     * A workflow as a client reads it: its steps by key with their settings,
     * how they are joined, what stands in the way, its latest runs, and the
     * revision a change may name so it is never made over someone else's.
     *
     * @return array<string, mixed>
     */
    protected function described(Workflow $workflow): array
    {
        $draft = $workflow->draft();
        $keys = array_column($draft['nodes'], 'key', 'id');

        return $this->answer($workflow, [
            'revision' => $workflow->revision,
            'steps' => array_map(fn (array $node) => [
                'key' => $node['key'],
                'type' => $node['type'],
                'label' => $node['label'],
                'settings' => $node['config'],
                'on_error' => $node['onError'],
                ...array_filter(['retries' => $node['retries'] ?? null, 'retry_wait' => $node['retryWait'] ?? null], fn (?int $set) => $set !== null),
                ...isset($node['errorAlert']) ? ['error_alert' => true] : [],
                ...isset($node['atOnce']) ? ['at_once' => $node['atOnce']] : [],
            ], $draft['nodes']),
            'env' => $draft['settings']['env'] ?? [],
            // What it sets for its runs; what they are given in all, within an admin's most
            'limits' => (object) ($draft['settings']['limits'] ?? []),
            'runs_given' => RunLimits::of($draft),
            'joins' => array_map(fn (array $edge) => [
                'from' => $keys[$edge['source']] ?? $edge['source'],
                'way' => $edge['sourceHandle'],
                'to' => $keys[$edge['target']] ?? $edge['target'],
            ], $draft['edges']),
            'problems' => array_map(
                fn (array $problem) => isset($problem['node']) && isset($keys[$problem['node']])
                    ? "{$keys[$problem['node']]}: {$problem['message']}"
                    : $problem['message'],
                References::allProblems($workflow),
            ),
            'unpublished_changes' => $workflow->published_version_id !== null && $workflow->hasUnpublishedChanges(),
            'runs' => $workflow->runs()->latest('id')->limit(5)->get()->map(fn (WorkflowRun $run) => [
                'ref_id' => $run->ref_id,
                'status' => $run->status->value,
                'trigger' => $run->trigger,
                'error' => $run->error,
                'at' => $run->created_at?->toIso8601String(),
            ])->all(),
        ]);
    }

    /**
     * A trigger's most runs at once, as add and change take it.
     */
    private static function atOnceArgument(JsonSchema $schema): Type
    {
        return $schema->integer()->min(1)->max(Definition::MOST_AT_ONCE)->nullable()->description('Triggers only: at most this many runs going at once (a run waiting on a delay or a person counts). One more waits, queued, and starts in the order it came when one ends. Runs a "For each" starts are not counted. Null or left out: every run goes at once.');
    }

    /**
     * The changes create-workflow and update-workflow take, by step key.
     *
     * @return array<string, Type>
     */
    protected function editArguments(JsonSchema $schema): array
    {
        $settings = $schema->object()->description('Settings by name, as list-workflow-steps describes the step\'s kind. Templates write {{ formulas }}: {{ trigger.text }}, {{ node("key").field }}; a formula setting is written without them. Connections, rooms, tables and workflows are given by ref_id (list-workflow-steps "choices").');

        return [
            'add' => $schema->array()->max(100)->items($schema->object([
                'type' => $schema->string()->description('The kind of step, e.g. "trigger.telegram", "ai.chat" (list-workflow-steps).')->required(),
                'key' => $schema->string()->max(40)->description('What formulas call it, node("key"): lowercase letters, digits and _. Made from its name when left out.'),
                'label' => $schema->string()->max(80)->description('Its name on the canvas.'),
                'settings' => $settings,
                'after' => $schema->string()->max(40)->description('The key of the step it follows: it is placed beside it and joined from it.'),
                'way' => $schema->string()->max(40)->description('Which way out of "after" leads to it, for a step with several (If: true/false; Switch: a way\'s name or otherwise; Approval: approved/rejected; any step with on_error "branch": on-error).'),
                'on_error' => $schema->string()->enum(['stop', 'continue', 'branch'])->description('When it fails, after its tries: stop the run (the default), carry on down its usual way, passing what went wrong, or "branch": take its error path, the way "on-error" (join a step to it), whose steps read input.message, input.step, input.key and input.attempt.'),
                'error_alert' => $schema->boolean()->description('With on_error "branch": also tell the owner when the path is taken, as for a failed run -- in their "Workflow alerts" chat, naming the step and what went wrong (runs started by hand aren\'t told of). Off when left out; dropped on any other on_error.'),
                'at_once' => self::atOnceArgument($schema),
            ]))->description('Steps to add, set up with their kind\'s defaults and these settings.'),
            'change' => $schema->array()->max(100)->items($schema->object([
                'key' => $schema->string()->max(40)->required(),
                'new_key' => $schema->string()->max(40)->description('A new key; node("old") in other steps\' settings follows it.'),
                'label' => $schema->string()->max(80),
                'settings' => $settings->description('Only the settings to change; null takes one away.'),
                'on_error' => $schema->string()->enum(['stop', 'continue', 'branch'])->description('As for "add". Away from "branch", what was joined to "on-error" is let go, and error_alert with it.'),
                'error_alert' => $schema->boolean()->description('As for "add": true tells the owner when its error path is taken, false stops it.'),
                'retries' => $schema->integer()->min(0)->max(Definition::MOST_RETRIES)->nullable()->description('How many more times to try when trouble is only for the moment (a service busy or unreachable). 0: not again. Null: the usual two.'),
                'retry_wait' => $schema->integer()->min(1)->max(Definition::LONGEST_RETRY_WAIT)->nullable()->description('Seconds between those tries; a service saying how long comes first. Null: longer each time.'),
                'at_once' => self::atOnceArgument($schema),
            ]))->description('Steps to change, by key.'),
            'remove' => $schema->array()->max(100)->items($schema->string()->max(40))->description('Keys of steps to take away, with their joins.'),
            'join' => $schema->array()->max(200)->items($schema->object([
                'from' => $schema->string()->max(40)->required(),
                'way' => $schema->string()->max(40)->description('Which way out, for a step with several; "on-error" for the error path of a step with on_error "branch".'),
                'to' => $schema->string()->max(40)->required(),
            ]))->description('Joins to make: "to" runs after "from" goes that way.'),
            'unjoin' => $schema->array()->max(200)->items($schema->object([
                'from' => $schema->string()->max(40)->required(),
                'way' => $schema->string()->max(40),
                'to' => $schema->string()->max(40)->required(),
            ]))->description('Joins to undo.'),
            'env' => $schema->array()->max(Definition::MOST_ENV)->nullable()->items($schema->object([
                'name' => $schema->string()->max(40)->description('What formulas call it: env.name. Lowercase letters, digits and _.')->required(),
                'test' => $schema->string()->max(Definition::LONGEST_ENV)->description('What a run of the draft reads (run-workflow, Run by hand). Left empty, it reads the live one.'),
                'live' => $schema->string()->max(Definition::LONGEST_ENV)->description('What a published run reads.'),
            ]))->description('The workflow\'s values, given whole in place of those it had (null or [] for none): the same workflow reaching a test address or account while it is tried, and the real one once published. Not for secrets: those belong in connections.'),
            'limits' => $schema->object([
                'steps' => $schema->integer()->min(RunLimits::FLOOR['steps'])->max(RunLimits::CEILING['steps'])->description('The most steps a run may begin. Given when not set: '.RunLimits::DEFAULT['steps'].'.'),
                'minutes' => $schema->integer()->min(RunLimits::FLOOR['minutes'])->max(RunLimits::CEILING['minutes'])->description('The most minutes a run may go on, from when it begins, waits included. Not set: no limit.'),
                'kb' => $schema->integer()->min(RunLimits::FLOOR['kb'])->max(RunLimits::CEILING['kb'])->description('The most KB a step may give out. Given when not set: '.RunLimits::DEFAULT['kb'].'.'),
                'depth' => $schema->integer()->min(RunLimits::FLOOR['depth'])->max(RunLimits::CEILING['depth'])->description('How deep runs it sets off (by a message, a For each) may go; 0 starts none. Given when not set: '.RunLimits::DEFAULT['depth'].'.'),
                'tokens' => $schema->integer()->min(RunLimits::FLOOR['tokens'])->max(RunLimits::CEILING['tokens'])->description('The most tokens its AI steps (Ask AI, Ask an agent) may use in a run, read and written together, as their hosts tell it; once reached, no more steps begin. Not set: no limit.'),
                'at_once' => $schema->integer()->min(RunLimits::FLOOR['at_once'])->max(RunLimits::CEILING['at_once'])->description('The most of a run\'s steps queued or running at once; one more that is ready waits its turn, and goes when one of them is done. Not set: no limit.'),
            ])->nullable()->description('The limits its runs stop at, given whole in place of those it had (null or {} for none, so runs get what every run is). Above the most an admin allows, runs get that most: get-workflow says what runs are given ("runs_given"). A run that reaches one fails, saying which.'),
            'arrange' => $schema->boolean()->description('Lay every step out anew, left to right: the trigger first, a column per step along the way, the steps a step leads to stacked in the order of its ways out. Done anyway when steps are added, taken away or joined and they sat as the app laid them out -- not when someone placed them by hand.'),
        ];
    }

    /**
     * @return array<string, list<string>>
     */
    protected function editRules(): array
    {
        return [
            'add' => ['nullable', 'array', 'max:100'],
            'add.*' => ['array'],
            'change' => ['nullable', 'array', 'max:100'],
            'change.*' => ['array'],
            'remove' => ['nullable', 'array', 'max:100'],
            'remove.*' => ['string', 'max:40'],
            'join' => ['nullable', 'array', 'max:200'],
            'join.*' => ['array'],
            'unjoin' => ['nullable', 'array', 'max:200'],
            'unjoin.*' => ['array'],
            'arrange' => ['nullable', 'boolean'],
            'env' => ['sometimes', 'nullable', 'array', 'max:'.Definition::MOST_ENV],
            'env.*' => ['array'],
            'limits' => ['sometimes', 'nullable', 'array'],
            'limits.*' => ['nullable', 'integer'],
        ];
    }

    /**
     * A real trigger added takes the place of the untouched "Run by hand" a new
     * workflow starts with, unless these edits build on it.
     *
     * @param  array<string, mixed>  $draft
     * @param  array<string, mixed>  $edits
     * @return array<string, mixed>
     */
    private function withoutIdleStart(array $draft, array $edits): array
    {
        $start = Definition::idleStart($draft);
        /** @var list<array<string, mixed>> $added */
        $added = array_values(array_filter((array) ($edits['add'] ?? []), 'is_array'));
        /** @var list<array<string, mixed>> $changed */
        $changed = array_values(array_filter((array) ($edits['change'] ?? []), 'is_array'));
        $joined = [];

        foreach ((array) ($edits['join'] ?? []) as $join) {
            $joined = [...$joined, ...array_values((array) $join)];
        }

        $trigger = array_any($added, fn (array $step) => (NodeTypes::get((string) ($step['type'] ?? ''))['trigger'] ?? false) === true);

        if ($start === null
            || ! $trigger
            || in_array($start, (array) ($edits['remove'] ?? []), true)
            || in_array($start, $joined, true)
            || in_array($start, array_column($added, 'after'), true)
            || in_array($start, array_column($changed, 'key'), true)) {
            return $edits;
        }

        return [...$edits, 'remove' => [...(array) ($edits['remove'] ?? []), $start]];
    }

    /**
     * The draft with the changes asked for, checked as any save is -- laid
     * out anew when asked, or when its shape changed and the app had laid
     * it out (Layout).
     *
     * @param  array<string, mixed>  $validated
     * @return array<string, mixed>
     *
     * @throws InvalidArgumentException saying what can't be done
     */
    protected function editedDraft(Workflow $workflow, array $validated): array
    {
        /** @var array{remove?: list<string>, add?: list<array<string, mixed>>, change?: list<array<string, mixed>>, unjoin?: list<array<string, mixed>>, join?: list<array<string, mixed>>, env?: list<array<string, mixed>>|null, limits?: array<string, int|null>|null} $edits */
        $edits = array_intersect_key($validated, array_flip(['remove', 'add', 'change', 'unjoin', 'join', 'env', 'limits']));

        $draft = $workflow->draft();
        $edits = $this->withoutIdleStart($draft, $edits);
        $reshaped = array_filter(array_intersect_key($edits, array_flip(['remove', 'add', 'unjoin', 'join']))) !== [];

        try {
            $edited = Definition::normalize(DraftEdits::apply($draft, $edits));

            if (($gone = Definition::keptGone($draft, $edited)) !== null) {
                throw new InvalidArgumentException($gone);
            }

            return ($validated['arrange'] ?? false) || ($reshaped && Layout::isArranged($draft)) ? Layout::arrange($edited) : $edited;
        } catch (DefinitionInvalid $e) {
            throw new InvalidArgumentException(implode(' ', $e->errors));
        }
    }
}
