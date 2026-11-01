<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;
use App\Support\Workflow\Steps\PromptxRun;

/**
 * PromptX's steps: its flows made, changed, published and run, their
 * runs read, and a project's own things. Run by the Steps\Promptx*
 * classes.
 *
 * @phpstan-import-type Setting from NodeTypes
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Promptx
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        return [...self::flows(), ...self::project()];
    }

    /**
     * PromptX's kinds on flows: listed, made, read, changed, run.
     *
     * @return list<NodeType>
     */
    private static function flows(): array
    {
        $as = ['name' => 'connection', 'label' => 'Account', 'type' => 'connection', 'required' => true, 'services' => ['promptx']];
        $project = ['name' => 'project', 'label' => 'Project', 'type' => 'template', 'required' => false, 'placeholder' => 'Ab3dEf6hIj9kLm2nOp5qR', 'help' => 'Its id: in the address of a PromptX page, after /projects/. Left empty, the account\'s usual project.'];
        $flow = ['name' => 'flow', 'label' => 'Flow', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("new_flow").id }}', 'help' => 'Its id: in the address of the flow\'s page, after /flows/.'];
        $gives = ' Gives out the flow: id, name, status (ENABLED or DISABLED), version, valid, published and draft.';

        return [
            Kind::of('promptx.flows', Steps\PromptxCall::class, 'PromptX: list flows', 'list', 'Lists the project\'s flows, or those of one folder. Gives out flows -- each with its id, name, status, folder, version, valid, published, draft and updated -- and count.', [
                $as,
                $project,
                ['name' => 'folder', 'label' => 'In the folder', 'type' => 'template', 'required' => false, 'help' => 'Its id, as "PromptX: list folders" gives it. Left empty, every flow.'],
                ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 100, 'help' => 'At most 100.'],
            ]),
            Kind::of('promptx.flow_create', Steps\PromptxCall::class, 'PromptX: new flow', 'pencil', 'Makes an empty flow in the project, switched off, for "PromptX: import a flow" to fill.'.$gives, [
                $as,
                $project,
                ['name' => 'name', 'label' => 'Name', 'type' => 'template', 'required' => true, 'placeholder' => 'Daily report'],
            ], sends: true),
            Kind::of('promptx.flow', Steps\PromptxCall::class, 'PromptX: read a flow', 'split', 'Reads a flow as its draft is now, or one of its versions.'.$gives.' With them, steps -- each with its name, label, type, piece and action -- and definition, which "PromptX: import a flow" takes back once changed. definition_json is the same written just as PromptX keeps it, every empty {} and [] the one it is: what to keep as a backup, and what an import takes back exactly.', [
                $as,
                $project,
                $flow,
                ['name' => 'version', 'label' => 'Version', 'type' => 'template', 'required' => false, 'help' => 'Its id, as "PromptX: list versions" gives it. Left empty, the draft.'],
            ]),
            Kind::of('promptx.flow_import', Steps\PromptxCall::class, 'PromptX: import a flow', 'file-up', 'Puts a definition in a flow\'s draft, in place of all of its steps. What runs stays the published version until "PromptX: publish a flow".'.$gives, [
                $as,
                $project,
                $flow,
                ['name' => 'definition', 'label' => 'Definition', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("read_flow").definition }}', 'help' => 'A trigger with the steps after it, as "PromptX: read a flow" gives out its definition: changed by a step before this one, or JSON exported from PromptX.'],
                ['name' => 'name', 'label' => 'Rename it to', 'type' => 'template', 'required' => false, 'help' => 'Left empty, the definition\'s own name.'],
            ]),
            Kind::of('promptx.flow_publish', Steps\PromptxCall::class, 'PromptX: publish a flow', 'megaphone', 'Publishes a flow\'s draft, which then runs in place of the version before. A flow published for the first time is switched on by PromptX: "Afterwards" can switch it off again.'.$gives, [
                $as,
                $project,
                $flow,
                ['name' => 'then', 'label' => 'Afterwards', 'type' => 'choice', 'required' => true, 'default' => 'on', 'options' => ['on' => 'On, as PromptX leaves it', 'off' => 'Switched off', 'as_was' => 'On or off, as it was before']],
            ]),
            Kind::of('promptx.flow_status', Steps\PromptxCall::class, 'PromptX: switch a flow on or off', 'check-check', 'Switches a flow on, so it starts when its trigger fires, or off, keeping its steps and runs. One never published cannot be switched on: publish it first.'.$gives, [
                $as,
                $project,
                $flow,
                ['name' => 'status', 'label' => 'Switch it', 'type' => 'choice', 'required' => true, 'default' => 'DISABLED', 'options' => ['DISABLED' => 'Off', 'ENABLED' => 'On']],
            ]),
            Kind::of('promptx.flow_versions', Steps\PromptxCall::class, 'PromptX: list versions', 'list-tree', 'Lists a flow\'s versions, newest first: the draft, and each published one, locked. Gives out versions -- each with its id, name, state (DRAFT or LOCKED), valid, created and updated -- and count. "PromptX: read a flow" reads one, and "PromptX: put a version back" makes one the draft again.', [
                $as,
                $project,
                $flow,
                ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 25, 'help' => 'At most 100.'],
            ]),
            Kind::of('promptx.flow_restore', Steps\PromptxCall::class, 'PromptX: put a version back', 'reply', 'Makes one of a flow\'s versions its draft again, in place of the draft there is. What runs stays the published version until "PromptX: publish a flow".'.$gives, [
                $as,
                $project,
                $flow,
                ['name' => 'version', 'label' => 'Version', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("versions").versions, 2).id }}'],
            ]),
            Kind::of('promptx.flow_delete', Steps\PromptxCall::class, 'PromptX: delete a flow', 'trash-2', 'Deletes a flow, with its versions and runs: it cannot be had back. Gives out id, deleted, and was_there -- false when it was gone already.', [$as, $project, $flow]),
            ...self::steps($as, $project, $flow),
            ...self::running($as, $project, $flow),
            Kind::of('promptx.runs', Steps\PromptxCall::class, 'PromptX: list runs', 'list', 'Lists the newest runs of a flow, or of the whole project. Gives out runs -- each with its id, flow, flow_name, status, started, finished, seconds and failed_step -- and count.', [
                $as,
                $project,
                [...$flow, 'required' => false, 'placeholder' => '', 'help' => 'Left empty, every flow\'s runs.'],
                ['name' => 'status', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'Any', 'FAILED' => 'Failed', 'SUCCEEDED' => 'Succeeded', 'RUNNING' => 'Running', 'PAUSED' => 'Paused', 'TIMEOUT' => 'Timed out', 'INTERNAL_ERROR' => 'Went wrong inside PromptX', 'QUOTA_EXCEEDED' => 'Out of allowance']],
                ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 10, 'help' => 'At most 100.'],
            ]),
            Kind::of('promptx.run', Steps\PromptxCall::class, 'PromptX: read a run', 'text-search', 'Reads one run: how it went, failed_step and its error, and steps -- each with its name, type, status, ms, error, input and output, those in a loop with loop and round -- each input and output cut short where long. kept is false for a run so old that PromptX keeps only how it went.', [
                $as,
                $project,
                ['name' => 'run', 'label' => 'Run', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("list_runs").runs, 1).id }}'],
            ]),
        ];
    }

    /**
     * PromptX's kinds that change a flow's steps.
     *
     * @param  Setting  $as
     * @param  Setting  $project
     * @param  Setting  $flow
     * @return list<NodeType>
     */
    private static function steps(array $as, array $project, array $flow): array
    {
        $step = ['name' => 'step', 'label' => 'Step', 'type' => 'template', 'required' => true, 'placeholder' => 'step_2', 'help' => 'Its name, as "PromptX: read a flow" lists its steps.'];
        $after = ['name' => 'after', 'label' => 'After', 'type' => 'template', 'required' => false, 'placeholder' => 'trigger', 'help' => 'The step it goes after, or the loop or branch it goes in. Left empty, the trigger.'];
        $where = ['name' => 'where', 'label' => 'Where', 'type' => 'choice', 'required' => true, 'default' => 'AFTER', 'options' => ['AFTER' => 'After it', 'INSIDE_LOOP' => 'First inside its loop', 'INSIDE_TRUE' => 'First if its branch is true', 'INSIDE_FALSE' => 'First if its branch is false']];
        $gives = ' Gives out flow, and step as PromptX kept it -- its name, label, type, piece, action, valid, input, and settings_json: all its settings, each empty the one it is.';

        return [
            Kind::of('promptx.step_update', Steps\PromptxEdit::class, 'PromptX: change a step', 'pencil', 'Changes one step of a flow\'s draft without importing the whole flow: the input values given, each in place of the one of that name, anything else in its settings, and what it is called. Values go just as written -- a new line as a new line, a {{step_1.body}} as PromptX\'s own -- and the step is read back.'.$gives, [
                $as,
                $project,
                $flow,
                $step,
                ['name' => 'input', 'label' => 'Input values', 'type' => 'json', 'required' => false, 'default' => '{
}', 'help' => 'A JSON object of the step\'s input values to set, named as PromptX names them: {"prompt": "Sum up {{trigger.body.text}}"}. The rest stay as they are.'],
                ['name' => 'settings', 'label' => 'Other settings', 'type' => 'json', 'required' => false, 'default' => '{
}', 'help' => 'Settings besides its input, e.g. a loop\'s {"items": "{{step_1.rows}}"} or a code step\'s sourceCode.'],
                ['name' => 'label', 'label' => 'Rename it to', 'type' => 'template', 'required' => false],
            ]),
            Kind::of('promptx.step_add', Steps\PromptxEdit::class, 'PromptX: add a step', 'braces', 'Adds a step to a flow\'s draft, after another or inside a loop or branch. Written as PromptX writes one, or as its piece and action alone: {"displayName": "Ask AI", "pieceName": "@activepieces/piece-openai", "pieceVersion": "0.5.4", "actionName": "ask_chatgpt", "input": {"prompt": "{{trigger.body.text}}"}}. Left nameless, it is given the next free name. A Return Response step answers a waiting caller only with "respond": "stop" in its input.'.$gives, [
                $as,
                $project,
                $flow,
                $after,
                $where,
                ['name' => 'step', 'label' => 'The step', 'type' => 'json', 'required' => true, 'default' => '{
}'],
            ], sends: true),
            Kind::of('promptx.step_delete', Steps\PromptxEdit::class, 'PromptX: delete steps', 'trash-2', 'Deletes steps from a flow\'s draft, by name. Gives out flow, deleted, and missing: those it did not have.', [
                $as,
                $project,
                $flow,
                ['name' => 'steps', 'label' => 'Steps', 'type' => 'template', 'required' => true, 'placeholder' => 'step_3, step_4'],
            ]),
            Kind::of('promptx.step_move', Steps\PromptxEdit::class, 'PromptX: move a step', 'corner-down-right', 'Moves a step of a flow\'s draft after another, or into or out of a loop or branch. Gives out flow and steps: each in its new order.', [$as, $project, $flow, $step, $after, $where]),
            Kind::of('promptx.trigger_update', Steps\PromptxEdit::class, 'PromptX: set the trigger', 'webhook', 'Sets what starts a flow -- a call to its webhook, a timetable, or a trigger written out -- keeping every step after it, in the draft. Gives out flow, trigger as PromptX kept it, kept_steps, and for a webhook its addresses: webhook, and webhook_sync, which waits for the flow\'s answer.', [
                $as,
                $project,
                $flow,
                ['name' => 'kind', 'label' => 'Started by', 'type' => 'choice', 'required' => true, 'default' => 'webhook', 'options' => ['webhook' => 'A call to its webhook', 'schedule' => 'A timetable', 'custom' => 'A trigger written out']],
                ['name' => 'cron', 'label' => 'When', 'type' => 'cron', 'required' => false, 'default' => '0 9 * * 1-5', 'help' => 'A cron line: minute, hour, day, month, weekday.', 'when' => ['kind' => 'schedule']],
                ['name' => 'timezone', 'label' => 'Time zone', 'type' => 'timezone', 'required' => false, 'when' => ['kind' => 'schedule']],
                ['name' => 'trigger', 'label' => 'The trigger', 'type' => 'json', 'required' => false, 'default' => '{
}', 'help' => 'Its pieceName, pieceVersion, triggerName and input, as "PromptX: read a flow" shows a trigger.', 'when' => ['kind' => 'custom']],
            ]),
        ];
    }

    /**
     * PromptX's kinds that run flows.
     *
     * @param  Setting  $as
     * @param  Setting  $project
     * @param  Setting  $flow
     * @return list<NodeType>
     */
    private static function running(array $as, array $project, array $flow): array
    {
        $body = ['name' => 'body', 'label' => 'Body', 'type' => 'template', 'required' => false, 'placeholder' => '{"text": "{{ trigger.text }}"}', 'help' => 'JSON, or a value worked out here: what the flow reads as {{trigger.body}}.'];
        $seconds = ['name' => 'seconds', 'label' => 'Wait at most', 'type' => 'number', 'required' => false, 'default' => 30, 'help' => 'Seconds, at most '.PromptxRun::MOST_WAIT.'.'];
        $run = ['name' => 'run', 'label' => 'Run', 'type' => 'template', 'required' => true, 'placeholder' => '{{ item(node("list_runs").runs, 1).id }}'];
        $answer = ' Gives out status, ok, answer -- what the flow\'s Return Response step returned -- and timed_out.';

        return [
            Kind::of('promptx.flow_run', PromptxRun::class, 'PromptX: run a flow', 'play', 'Calls a flow\'s webhook with a body: its published version, switched on, with a webhook trigger. Either leaves it to run, or waits for what it answers -- which takes a Return Response step whose input has "respond": "stop"; without it the flow runs and nothing comes back.'.$answer, [
                $flow,
                $body,
                ['name' => 'wait', 'label' => 'Wait for its answer', 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'No: leave it running', 'yes' => 'Yes: until it answers']],
                [...$seconds, 'when' => ['wait' => 'yes']],
            ], sends: true),
            Kind::of('promptx.flow_test', PromptxRun::class, 'PromptX: try a flow\'s draft', 'terminal', 'Runs a flow\'s draft through its webhook and waits for what it answers, to try a change before publishing it. PromptX keeps no run of it.'.$answer, [$flow, $body, $seconds], sends: true),
            Kind::of('promptx.run_retry', PromptxRun::class, 'PromptX: try a run again', 'repeat', 'Tries a run again: from the step it failed at, as the same run, or from the top as a new run of the flow as it is now. Gives out the run.', [
                $as,
                $project,
                $run,
                ['name' => 'from', 'label' => 'From', 'type' => 'choice', 'required' => true, 'default' => 'failed', 'options' => ['failed' => 'The step it failed at', 'top' => 'The top, on the flow as it is now']],
            ], sends: true),
            Kind::of('promptx.runs_cancel', PromptxRun::class, 'PromptX: stop runs', 'ban', 'Stops runs waiting to start or waiting part way. Gives out cancelled: their ids.', [
                $as,
                $project,
                ['name' => 'runs', 'label' => 'Runs', 'type' => 'template', 'required' => true, 'placeholder' => '{{ node("list_runs").runs }}', 'help' => 'Their ids, with commas between, or a list of runs as "PromptX: list runs" gives them.'],
            ], sends: true),
            Kind::of('promptx.run_resume', PromptxRun::class, 'PromptX: answer a waiting run', 'user-check', 'Answers a run waiting for an approval or for what a person fills in, so it goes on. Gives out status and answer.', [
                $as,
                $project,
                $run,
                ['name' => 'request', 'label' => 'Request', 'type' => 'template', 'required' => true, 'help' => 'The id of what the run waits on, as PromptX gave it when the run paused.'],
                [...$body, 'help' => 'What the step waiting asked for, as JSON.'],
            ], sends: true),
        ];
    }

    /**
     * PromptX's kinds about a project's own things.
     *
     * @return list<NodeType>
     */
    private static function project(): array
    {
        $as = ['name' => 'connection', 'label' => 'Account', 'type' => 'connection', 'required' => true, 'services' => ['promptx']];
        $project = ['name' => 'project', 'label' => 'Project', 'type' => 'template', 'required' => false, 'placeholder' => 'Ab3dEf6hIj9kLm2nOp5qR', 'help' => 'Its id. Left empty, the account\'s usual project.'];
        $table = ['name' => 'table', 'label' => 'Table', 'type' => 'template', 'required' => true, 'help' => 'Its id, as "PromptX: list tables" gives it.'];

        return [
            Kind::of('promptx.projects', Steps\PromptxProject::class, 'PromptX: list projects', 'network', 'Lists the account\'s projects. Gives out projects -- each with its id and name -- and count.', [$as]),
            Kind::of('promptx.connections', Steps\PromptxProject::class, 'PromptX: list connections', 'link', 'Lists a project\'s connections by name -- never what they hold. Gives out connections -- each with its id, name, external_id (what a step names it by), piece and status -- and count.', [$as, $project]),
            Kind::of('promptx.folders', Steps\PromptxProject::class, 'PromptX: list folders', 'folder-search', 'Lists a project\'s folders of flows. Gives out folders -- each with its id, name and flows, how many -- and count.', [$as, $project]),
            Kind::of('promptx.folder_create', Steps\PromptxProject::class, 'PromptX: new folder', 'pencil', 'Makes a folder for flows in a project. Gives out its id and name.', [
                $as,
                $project,
                ['name' => 'name', 'label' => 'Name', 'type' => 'template', 'required' => true],
            ], sends: true),
            Kind::of('promptx.tables', Steps\PromptxProject::class, 'PromptX: list tables', 'table-2', 'Lists a project\'s tables. Gives out tables -- each with its id, name and created -- and count.', [$as, $project]),
            Kind::of('promptx.table_records', Steps\PromptxProject::class, 'PromptX: read a table', 'table-2', 'Reads a table\'s records. Gives out fields -- each with its id, name and type -- records, each with its id and its values by field name, and count.', [
                $as,
                $project,
                $table,
                ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 100, 'help' => 'At most 500.'],
            ]),
            Kind::of('promptx.table_add', Steps\PromptxProject::class, 'PromptX: add records', 'table-2', 'Adds records to a table. Gives out added, how many, and ids.', [
                $as,
                $project,
                $table,
                ['name' => 'records', 'label' => 'Records', 'type' => 'template', 'required' => true, 'placeholder' => '[{"Name": "Ada", "Email": "ada@example.com"}]', 'help' => 'One record or a list, each with its values by field name -- as JSON, or a value worked out here.'],
            ], sends: true),
        ];
    }
}
