<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\PromptxApi;
use Illuminate\Http\Client\PendingRequest;

/**
 * PromptX's flows API, one call to a step, in the account's usual project
 * (its token and its id, asked for once a call): flows and their versions,
 * runs, folders, tables and their records, connections, and a flow's
 * webhook. The friendlier PromptX steps choose another project and build
 * flows step by step; these are the calls as they are.
 */
final class Promptx extends Plain
{
    private const DOCS = 'https://www.activepieces.com/docs/endpoints/overview';

    /** The calls the project goes with: in the query to ask, in the body to make. */
    private const IN_PROJECT = ['flows_list', 'flow_create', 'runs_list', 'run_retry', 'runs_cancel', 'folders_list', 'folder_create', 'tables_list', 'connections_list'];

    /** @var array<int, array{token: string, project: string}> */
    private array $usual = [];

    public function name(): string
    {
        return 'promptx';
    }

    public function label(): string
    {
        return 'PromptX';
    }

    public function base(Connection $connection): string
    {
        return PromptxApi::FLOWS;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        $usual = $this->usual($connection);
        $request = PromptxApi::as($usual['token']);

        return $endpoint['method'] === 'GET' && in_array($endpoint['op'], self::IN_PROJECT, true)
            ? $request->withQueryParameters(['projectId' => $usual['project']])
            : $request;
    }

    public function fills(Connection $connection, array $endpoint): array
    {
        return $endpoint['method'] !== 'GET' && in_array($endpoint['op'], self::IN_PROJECT, true)
            ? ['body' => ['projectId' => $this->usual($connection)['project']]]
            : [];
    }

    /**
     * @return array{token: string, project: string}
     */
    private function usual(Connection $connection): array
    {
        return $this->usual[$connection->id] ??= PromptxApi::usual($connection);
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label) => ['name' => $name, 'label' => $label, 'in' => 'path', 'required' => true];
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $flow = $path('flow_id', 'Flow');
        $page = [$query('limit', 'At most', ['cast' => 'number']), $query('cursor', 'From (cursor)')];
        $op = fn (string $op, string $label, string $method, string $path, array $fields = [], ?string $description = null) => Fields::endpoint($op, "PromptX API: {$label}", $method, $path, self::DOCS, $fields, $description);

        return [
            // Flows
            $op('flows_list', 'list flows', 'GET', '/flows', [...$page, $query('folderId', 'Folder'), $query('name', 'Name'), $query('status', 'Status', ['options' => ['ENABLED' => 'On', 'DISABLED' => 'Off']])]),
            $op('flow_get', 'get a flow', 'GET', '/flows/{flow_id}', [$flow]),
            $op('flow_create', 'create a flow', 'POST', '/flows', [$body('displayName', 'Name', ['required' => true]), $body('folderId', 'Folder')]),
            $op('flow_operation', 'change a flow', 'POST', '/flows/{flow_id}', [
                $flow,
                $body('type', 'Operation', ['required' => true, 'placeholder' => 'CHANGE_STATUS', 'help' => 'CHANGE_STATUS, LOCK_AND_PUBLISH, USE_AS_DRAFT, CHANGE_NAME, MOVE_TO_FOLDER, UPDATE_TRIGGER, ADD_ACTION, UPDATE_ACTION, DELETE_ACTION, IMPORT_FLOW…']),
                $body('request', 'Its request', ['required' => true, 'cast' => 'json', 'placeholder' => '{"status": "ENABLED"}']),
            ], 'One operation on a flow: CHANGE_STATUS {"status": "ENABLED"}, LOCK_AND_PUBLISH {}, USE_AS_DRAFT {"versionId": "…"}.'),
            $op('flow_delete', 'delete a flow', 'DELETE', '/flows/{flow_id}', [$flow]),
            $op('flow_versions', 'list a flow\'s versions', 'GET', '/flows/{flow_id}/versions', [$flow, ...$page]),
            // Runs
            $op('runs_list', 'list runs', 'GET', '/flow-runs', [...$page, $query('flowId', 'Flow'), $query('status', 'Status', ['placeholder' => 'FAILED'])]),
            $op('run_get', 'get a run', 'GET', '/flow-runs/{run_id}', [$path('run_id', 'Run')]),
            $op('run_retry', 'retry a run', 'POST', '/flow-runs/{run_id}/retry', [$path('run_id', 'Run'), $body('strategy', 'From', ['required' => true, 'default' => 'FROM_FAILED_STEP', 'options' => ['FROM_FAILED_STEP' => 'The failed step', 'ON_LATEST_VERSION' => 'The start, on the latest version']])]),
            $op('runs_cancel', 'cancel runs', 'POST', '/flow-runs/cancel', [$body('flowRunIds', 'Runs', ['required' => true, 'cast' => 'list'])]),
            $op('run_resume', 'answer a waiting run', 'POST', '/flow-runs/{run_id}/requests/{request_id}', [$path('run_id', 'Run'), $path('request_id', 'Request')]),
            // Folders, tables, connections, projects
            $op('folders_list', 'list folders', 'GET', '/folders', $page),
            $op('folder_create', 'create a folder', 'POST', '/folders', [$body('displayName', 'Name', ['required' => true])]),
            $op('tables_list', 'list tables', 'GET', '/tables', $page),
            $op('records_list', 'list a table\'s records', 'GET', '/records', [$query('tableId', 'Table', ['required' => true]), ...$page]),
            $op('records_create', 'add records to a table', 'POST', '/records', [
                $body('tableId', 'Table', ['required' => true]),
                $body('records', 'Records', ['required' => true, 'cast' => 'json', 'placeholder' => '[[{"fieldId": "…", "value": "…"}]]']),
            ]),
            $op('fields_list', 'list a table\'s fields', 'GET', '/fields', [$query('tableId', 'Table', ['required' => true])]),
            $op('connections_list', 'list connections', 'GET', '/app-connections', $page),
            $op('projects_list', 'list projects', 'GET', '/users/projects', $page),
            // A flow's webhook
            $op('webhook', 'call a flow\'s webhook', 'POST', '/webhooks/{flow_id}', [$flow], 'Starts the flow and comes back at once. What the flow is sent goes in "More", as JSON.'),
            $op('webhook_sync', 'call a flow\'s webhook and wait', 'POST', '/webhooks/{flow_id}/sync', [$flow], 'Waits for the flow\'s answer. What the flow is sent goes in "More", as JSON.'),
        ];
    }
}
