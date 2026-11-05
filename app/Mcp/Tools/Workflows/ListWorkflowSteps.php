<?php

namespace App\Mcp\Tools\Workflows;

use App\Mcp\Tools\WorkflowTool;
use App\Support\Workflow\Choices;
use App\Support\Workflow\NodeTypes;
use Illuminate\Contracts\JsonSchema\JsonSchema;
use Illuminate\Support\Str;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Attributes\Description;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[Description(<<<'TEXT'
The kinds of step a workflow can have, to build one with create-workflow and update-workflow. There are
hundreds, so ask for what you need. With nothing: the groups and how many steps each has. With "group" or
"search": those kinds -- type, name, whether it starts a run, its ways out, and what it does in a line.
With "type": that kind in full -- each setting's name, kind (text, template with {{ formulas }},
formula without them, code as JavaScript, choice with its options, connection of the services listed, room, table,
column, folder as a Drive path like "Receipts/2026", fields as a list of {name, value}, number, cron,
model, timezone, workflow), whether it is needed, its default, and when it applies ("when": another
setting's value, or any of a list of them). "labels" on a fields setting: its names are any words,
such as what a button says; "does" lists what such a button's value may do, and how each is written.

A "type" also answers with the "choices" its own settings may point at; "choices": true gives all of
them with no kinds: what settings may point at, by ref_id -- the owner's connections (name and service,
never a secret), chat rooms, tables with their columns, and the workflows a "For each" may run -- and
the Drive's folders by path. A file goes from step to step as its Drive ref_id: "Telegram: get the
file" (telegram.file) and "LINE: get the file" (line.file) fetch one sent to a bot or a channel into
the Drive, and the send, chat and AI steps take one by {{ node("save").ref_id }}.
A step reads what came before as trigger.…, input.… and node("key").… in its templates and formulas.
TEXT)]
class ListWorkflowSteps extends WorkflowTool
{
    /** The most kinds one answer lists: a search this wide should be narrowed. */
    private const MOST_LISTED = 60;

    protected function arguments(JsonSchema $schema): array
    {
        return [
            'type' => $schema->string()->max(60)->description('One kind, in full, e.g. "chat.send".'),
            'group' => $schema->string()->max(60)->description('The kinds of one group, e.g. "logic".'),
            'search' => $schema->string()->max(100)->description('The kinds whose type, name or description has these words, e.g. "pdf".'),
            'choices' => $schema->boolean()->description('true: only what settings may point at, for the whole owner.'),
        ];
    }

    public function handle(Request $request): Response|ResponseFactory
    {
        $owner = $this->targetOwner($request);
        $validated = $request->validate([
            'type' => ['nullable', 'string', 'max:60'],
            'group' => ['nullable', 'string', 'max:60'],
            'search' => ['nullable', 'string', 'max:100'],
            'choices' => ['nullable', 'boolean'],
        ]);
        $choices = fn () => collect(Choices::for($owner))->except(['hooks', 'timezone'])->all();

        if ($validated['choices'] ?? false) {
            return Response::structured(['choices' => $choices()]);
        }

        if (isset($validated['type'])) {
            $type = NodeTypes::get($validated['type']);

            if ($type === null) {
                return Response::error("There is no kind of step \"{$validated['type']}\". Try \"search\" with a word of what it does.");
            }

            return Response::structured([
                ...collect($type)->only(['type', 'label', 'group', 'description', 'trigger', 'outputs'])->all(),
                'ways_out' => $type['type'] === 'logic.switch' ? 'One for each way it names, then "otherwise".' : $type['outputs'],
                'settings' => array_map(fn (array $setting) => array_filter([
                    'name' => $setting['name'],
                    'label' => $setting['label'],
                    'kind' => $setting['type'],
                    'required' => $setting['required'],
                    'default' => $setting['default'] ?? null,
                    'options' => $setting['options'] ?? null,
                    'services' => $setting['services'] ?? null,
                    'when' => $setting['when'] ?? null,
                    'labels' => $setting['labels'] ?? null,
                    'does' => isset($setting['does']) ? array_map(fn (array $does) => array_filter([
                        'does' => $does['label'],
                        'written' => $does['written'],
                        'help' => $does['hint'] ?? null,
                    ]), $setting['does']) : null,
                    'help' => $setting['help'] ?? null,
                    'linked' => ($setting['linked'] ?? false) ? 'Also "*linked": the chat the run started from\'s own (room: "*linked:telegram" / "*linked:line").' : null,
                ], fn ($value) => $value !== null), $type['config']),
                'choices' => $this->choicesFor($type, $choices()),
            ]);
        }

        $all = collect(NodeTypes::all());
        $group = $validated['group'] ?? null;
        $search = mb_strtolower(trim((string) ($validated['search'] ?? '')));

        if ($group === null && $search === '') {
            return Response::structured([
                'steps' => $all->count(),
                'groups' => $all->groupBy('group')->map(fn ($kinds, $name) => [
                    'group' => $name,
                    'steps' => $kinds->count(),
                    'start_a_run' => $kinds->where('trigger', true)->count(),
                ])->values()->all(),
                'next' => 'Ask for a "group", a "search", or one "type" in full.',
            ]);
        }

        $found = $all->filter(function (array $type) use ($group, $search) {
            $words = mb_strtolower("{$type['type']} {$type['label']} {$type['description']}");

            return ($group === null || $type['group'] === $group)
                && ($search === '' || array_all(explode(' ', (string) preg_replace('/\s+/', ' ', $search)), fn (string $word) => str_contains($words, $word)));
        });

        return Response::structured([
            'found' => $found->count(),
            'kinds' => $found->take(self::MOST_LISTED)->map(fn (array $type) => array_filter([
                'type' => $type['type'],
                'label' => $type['label'],
                'group' => $type['group'],
                'starts_a_run' => $type['trigger'] ?: null,
                'ways_out' => $type['type'] === 'logic.switch' ? ['…its ways', 'otherwise'] : ($type['outputs'] === [NodeTypes::OUT] ? null : $type['outputs']),
                'description' => Str::limit((string) $type['description'], 140),
            ], fn ($value) => $value !== null))->values()->all(),
        ]);
    }

    /**
     * What this kind's own settings may point at: only those choices, and only
     * connections of the services it takes.
     *
     * @param  array<string, mixed>  $type
     * @param  array<string, mixed>  $choices
     * @return array<string, mixed>
     */
    private function choicesFor(array $type, array $choices): array
    {
        $kept = [];
        /** @var list<array{type: string, services?: list<string>}> $settings */
        $settings = $type['config'];
        $kinds = array_column($settings, 'type');

        foreach (['room' => 'rooms', 'table' => 'tables', 'column' => 'tables', 'workflow' => 'workflows', 'folder' => 'folders'] as $kind => $key) {
            if (in_array($kind, $kinds, true) && isset($choices[$key])) {
                $kept[$key] = $choices[$key];
            }
        }

        if (in_array('connection', $kinds, true)) {
            $services = [];

            foreach ($settings as $setting) {
                if ($setting['type'] === 'connection') {
                    $services = [...$services, ...($setting['services'] ?? [])];
                }
            }

            /** @var iterable<int, array{service: string}> $connections */
            $connections = $choices['connections'] ?? [];
            $kept['connections'] = [];

            foreach ($connections as $connection) {
                if ($services === [] || in_array($connection['service'], $services, true)) {
                    $kept['connections'][] = $connection;
                }
            }
        }

        return $kept;
    }
}
