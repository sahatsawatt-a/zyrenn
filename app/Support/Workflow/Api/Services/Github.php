<?php

namespace App\Support\Workflow\Api\Services;

use App\Models\Connection;
use App\Support\Workflow\Api\Fields;
use App\Support\Workflow\Api\Plain;
use App\Support\Workflow\Steps\GithubCall;
use Illuminate\Http\Client\PendingRequest;

/**
 * GitHub's REST API, one call to a step: repositories, issues and their
 * comments and labels, pull requests, files, commits and branches, Actions,
 * releases, search -- signed in as GithubCall signs in, with the token.
 */
final class Github extends Plain
{
    private const DOCS = 'https://docs.github.com/en/rest';

    public function name(): string
    {
        return 'github';
    }

    public function label(): string
    {
        return 'GitHub';
    }

    public function base(Connection $connection): string
    {
        return GithubCall::API;
    }

    public function request(Connection $connection, array $endpoint): PendingRequest
    {
        return GithubCall::http($connection)->asJson();
    }

    public function endpoints(): array
    {
        $path = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'path', ['required' => true, ...$more]);
        $query = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'query', $more);
        $body = fn (string $name, string $label, array $more = []) => Fields::field($name, $label, 'body', $more);
        $repo = [$path('owner', 'Owner', ['placeholder' => 'octocat']), $path('repo', 'Repository', ['placeholder' => 'hello-world'])];
        $issue = $path('issue_number', 'Issue', ['cast' => 'number']);
        $pull = $path('pull_number', 'Pull request', ['cast' => 'number']);
        $page = [$query('per_page', 'At most', ['cast' => 'number', 'help' => 'Up to 100.']), $query('page', 'Page', ['cast' => 'number'])];
        $state = $query('state', 'State', ['options' => ['open' => 'Open', 'closed' => 'Closed', 'all' => 'All']]);
        $op = fn (string $op, string $label, string $method, string $at, string $docs, array $fields = []) => Fields::endpoint($op, "GitHub API: {$label}", $method, $at, self::DOCS.$docs, $fields);
        $r = '/repos/{owner}/{repo}';

        return [
            $op('repo_get', 'get a repository', 'GET', $r, '/repos/repos#get-a-repository', $repo),
            $op('repos_mine', 'list your repositories', 'GET', '/user/repos', '/repos/repos#list-repositories-for-the-authenticated-user', [$query('sort', 'Sort', ['options' => ['updated' => 'Updated', 'created' => 'Created', 'pushed' => 'Pushed', 'full_name' => 'Name']]), ...$page]),
            // Issues
            $op('issues_list', 'list issues', 'GET', "{$r}/issues", '/issues/issues#list-repository-issues', [...$repo, $state, $query('labels', 'Labels'), $query('assignee', 'Assignee'), $query('since', 'Since'), ...$page]),
            $op('issue_get', 'get an issue', 'GET', "{$r}/issues/{issue_number}", '/issues/issues#get-an-issue', [...$repo, $issue]),
            $op('issue_create', 'create an issue', 'POST', "{$r}/issues", '/issues/issues#create-an-issue', [...$repo, $body('title', 'Title', ['required' => true]), $body('body', 'Body'), $body('labels', 'Labels', ['cast' => 'list']), $body('assignees', 'Assignees', ['cast' => 'list']), $body('milestone', 'Milestone', ['cast' => 'number'])]),
            $op('issue_update', 'update an issue', 'PATCH', "{$r}/issues/{issue_number}", '/issues/issues#update-an-issue', [...$repo, $issue, $body('title', 'Title'), $body('body', 'Body'), $body('state', 'State', ['options' => ['open' => 'Open', 'closed' => 'Closed']]), $body('state_reason', 'Why', ['options' => ['completed' => 'Done', 'not_planned' => 'Not planned', 'reopened' => 'Reopened']]), $body('labels', 'Labels', ['cast' => 'list']), $body('assignees', 'Assignees', ['cast' => 'list'])]),
            $op('issue_comments', 'list an issue\'s comments', 'GET', "{$r}/issues/{issue_number}/comments", '/issues/comments#list-issue-comments', [...$repo, $issue, ...$page]),
            $op('issue_comment_create', 'comment on an issue', 'POST', "{$r}/issues/{issue_number}/comments", '/issues/comments#create-an-issue-comment', [...$repo, $issue, $body('body', 'Comment', ['required' => true])]),
            $op('issue_labels_add', 'add labels to an issue', 'POST', "{$r}/issues/{issue_number}/labels", '/issues/labels#add-labels-to-an-issue', [...$repo, $issue, $body('labels', 'Labels', ['required' => true, 'cast' => 'list'])]),
            $op('labels_list', 'list labels', 'GET', "{$r}/labels", '/issues/labels#list-labels-for-a-repository', [...$repo, ...$page]),
            // Pull requests
            $op('pulls_list', 'list pull requests', 'GET', "{$r}/pulls", '/pulls/pulls#list-pull-requests', [...$repo, $state, $query('head', 'Head'), $query('base', 'Base'), ...$page]),
            $op('pull_get', 'get a pull request', 'GET', "{$r}/pulls/{pull_number}", '/pulls/pulls#get-a-pull-request', [...$repo, $pull]),
            $op('pull_create', 'create a pull request', 'POST', "{$r}/pulls", '/pulls/pulls#create-a-pull-request', [...$repo, $body('title', 'Title', ['required' => true]), $body('head', 'From branch', ['required' => true]), $body('base', 'Into branch', ['required' => true]), $body('body', 'Body'), $body('draft', 'Draft', ['cast' => 'bool'])]),
            $op('pull_merge', 'merge a pull request', 'PUT', "{$r}/pulls/{pull_number}/merge", '/pulls/pulls#merge-a-pull-request', [...$repo, $pull, $body('merge_method', 'How', ['options' => ['merge' => 'Merge', 'squash' => 'Squash', 'rebase' => 'Rebase']]), $body('commit_title', 'Commit title')]),
            $op('pull_files', 'list a pull request\'s files', 'GET', "{$r}/pulls/{pull_number}/files", '/pulls/pulls#list-pull-requests-files', [...$repo, $pull, ...$page]),
            $op('pull_review_create', 'review a pull request', 'POST', "{$r}/pulls/{pull_number}/reviews", '/pulls/reviews#create-a-review-for-a-pull-request', [...$repo, $pull, $body('event', 'Review', ['required' => true, 'options' => ['COMMENT' => 'Comment', 'APPROVE' => 'Approve', 'REQUEST_CHANGES' => 'Ask for changes']]), $body('body', 'Body')]),
            // Code
            $op('file_get', 'get a file', 'GET', "{$r}/contents/{path}", '/repos/contents#get-repository-content', [...$repo, $path('path', 'Path', ['placeholder' => 'docs/README.md', 'slashes' => true]), $query('ref', 'Branch or commit')]),
            $op('file_put', 'create or update a file', 'PUT', "{$r}/contents/{path}", '/repos/contents#create-or-update-file-contents', [...$repo, $path('path', 'Path', ['slashes' => true]), $body('message', 'Commit message', ['required' => true]), $body('content', 'Content, base64', ['required' => true]), $body('sha', 'Its sha (to update)'), $body('branch', 'Branch')]),
            $op('file_delete', 'delete a file', 'DELETE', "{$r}/contents/{path}", '/repos/contents#delete-a-file', [...$repo, $path('path', 'Path', ['slashes' => true]), $body('message', 'Commit message', ['required' => true]), $body('sha', 'Its sha', ['required' => true]), $body('branch', 'Branch')]),
            $op('commits_list', 'list commits', 'GET', "{$r}/commits", '/commits/commits#list-commits', [...$repo, $query('sha', 'Branch'), $query('path', 'Path'), $query('since', 'Since'), ...$page]),
            $op('commit_get', 'get a commit', 'GET', "{$r}/commits/{ref}", '/commits/commits#get-a-commit', [...$repo, $path('ref', 'Commit', ['placeholder' => 'main, feature/x or a sha', 'slashes' => true])]),
            $op('branches_list', 'list branches', 'GET', "{$r}/branches", '/branches/branches#list-branches', [...$repo, ...$page]),
            $op('ref_create', 'create a branch or tag', 'POST', "{$r}/git/refs", '/git/refs#create-a-reference', [...$repo, $body('ref', 'Name', ['required' => true, 'placeholder' => 'refs/heads/new-branch']), $body('sha', 'At commit', ['required' => true])]),
            // Actions
            $op('workflow_dispatch', 'run a workflow', 'POST', "{$r}/actions/workflows/{workflow_id}/dispatches", '/actions/workflows#create-a-workflow-dispatch-event', [...$repo, $path('workflow_id', 'Workflow', ['placeholder' => 'deploy.yml']), $body('ref', 'Branch', ['required' => true, 'default' => 'main']), $body('inputs', 'Inputs', ['cast' => 'json'])]),
            $op('runs_list', 'list workflow runs', 'GET', "{$r}/actions/runs", '/actions/workflow-runs#list-workflow-runs-for-a-repository', [...$repo, $query('branch', 'Branch'), $query('status', 'Status'), $query('event', 'Event'), ...$page]),
            $op('run_get', 'get a workflow run', 'GET', "{$r}/actions/runs/{run_id}", '/actions/workflow-runs#get-a-workflow-run', [...$repo, $path('run_id', 'Run', ['cast' => 'number'])]),
            $op('run_rerun', 're-run a workflow run', 'POST', "{$r}/actions/runs/{run_id}/rerun", '/actions/workflow-runs#re-run-a-workflow', [...$repo, $path('run_id', 'Run', ['cast' => 'number'])]),
            $op('run_cancel', 'cancel a workflow run', 'POST', "{$r}/actions/runs/{run_id}/cancel", '/actions/workflow-runs#cancel-a-workflow-run', [...$repo, $path('run_id', 'Run', ['cast' => 'number'])]),
            // Releases
            $op('releases_list', 'list releases', 'GET', "{$r}/releases", '/releases/releases#list-releases', [...$repo, ...$page]),
            $op('release_latest', 'get the latest release', 'GET', "{$r}/releases/latest", '/releases/releases#get-the-latest-release', $repo),
            $op('release_create', 'create a release', 'POST', "{$r}/releases", '/releases/releases#create-a-release', [...$repo, $body('tag_name', 'Tag', ['required' => true]), $body('name', 'Name'), $body('body', 'Notes'), $body('target_commitish', 'From'), $body('draft', 'Draft', ['cast' => 'bool']), $body('prerelease', 'Pre-release', ['cast' => 'bool']), $body('generate_release_notes', 'Write notes', ['cast' => 'bool'])]),
            // Search and you
            $op('search_issues', 'search issues and pull requests', 'GET', '/search/issues', '/search/search#search-issues-and-pull-requests', [$query('q', 'Search', ['required' => true, 'placeholder' => 'repo:octocat/hello-world is:open label:bug']), ...$page]),
            $op('search_code', 'search code', 'GET', '/search/code', '/search/search#search-code', [$query('q', 'Search', ['required' => true]), ...$page]),
            $op('search_repos', 'search repositories', 'GET', '/search/repositories', '/search/search#search-repositories', [$query('q', 'Search', ['required' => true]), ...$page]),
            $op('user', 'get you', 'GET', '/user', '/users/users#get-the-authenticated-user'),
        ];
    }
}
