<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * GitHub's steps: issues, pull requests, files, Actions and releases.
 * Run by Steps\GithubCall and Steps\GithubRepoRead.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Github
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $as = ['name' => 'connection', 'label' => 'GitHub', 'type' => 'connection', 'required' => true, 'services' => ['github']];
        $repo = ['name' => 'repo', 'label' => 'Repository', 'type' => 'template', 'required' => false, 'placeholder' => 'owner/name', 'help' => 'Empty, the connection\'s usual one.'];
        $number = ['name' => 'number', 'label' => 'Number', 'type' => 'template', 'required' => true, 'placeholder' => '{{ trigger.issue.number }}'];
        $title = ['name' => 'title', 'label' => 'Title', 'type' => 'template', 'required' => true];
        $body = ['name' => 'body', 'label' => 'Words', 'type' => 'template', 'required' => false, 'help' => 'Markdown, as GitHub writes it.'];
        $labels = ['name' => 'labels', 'label' => 'Labels', 'type' => 'template', 'required' => false, 'placeholder' => 'bug, from-zyrenn', 'help' => 'Split by commas or lines.'];
        $people = ['name' => 'assignees', 'label' => 'Given to', 'type' => 'template', 'required' => false, 'placeholder' => 'octocat', 'help' => 'GitHub logins, split by commas.'];
        $state = ['name' => 'state', 'label' => 'Which', 'type' => 'choice', 'required' => true, 'default' => 'open', 'options' => ['open' => 'Open', 'closed' => 'Closed', 'all' => 'Either']];
        $count = ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 30, 'help' => 'At most 100.'];
        $since = ['name' => 'since', 'label' => 'Changed since', 'type' => 'template', 'required' => false, 'placeholder' => '7 days ago', 'help' => 'A date, or a time like "7 days ago". Empty, any time.'];
        $yes = fn (string $name, string $label, ?string $help = null) => ['name' => $name, 'label' => $label, 'type' => 'choice', 'required' => true, 'default' => 'no', 'options' => ['no' => 'No', 'yes' => 'Yes'], 'help' => $help];
        $kind = fn (string $type, string $label, string $icon, string $description, array $settings, bool $sends = false) => Kind::of($type, Steps\GithubCall::class, $label, $icon, $description, [$as, ...array_values($settings)], $sends);

        return [
            // Issues
            $kind('github.issue_create', 'GitHub: open an issue', 'circle-dot', 'Opens an issue. Gives out its number, url, title and state.', [$repo, $title, $body, $labels, $people], sends: true),
            $kind('github.issue_update', 'GitHub: change an issue', 'pencil', 'Changes an issue or pull request: only what is given changes. Labels or people named replace the ones it had. Gives out the issue as it is now.', [
                $repo,
                $number,
                [...$title, 'required' => false, 'help' => 'Empty, as it was.'],
                [...$body, 'help' => 'Empty, as it was.'],
                ['name' => 'state', 'label' => 'Open or closed', 'type' => 'choice', 'required' => true, 'default' => 'keep', 'options' => ['keep' => 'As it is', 'open' => 'Open', 'closed' => 'Closed']],
                ['name' => 'reason', 'label' => 'Closed as', 'type' => 'choice', 'required' => true, 'default' => 'completed', 'options' => ['completed' => 'Done', 'not_planned' => 'Not planned'], 'when' => ['state' => 'closed']],
                [...$labels, 'help' => 'Replace its labels. Empty, as they were.'],
                [...$people, 'help' => 'Replace who has it. Empty, as it was.'],
            ]),
            $kind('github.issue', 'GitHub: read an issue', 'file-text', 'Reads an issue or pull request by its number: its title, words, state, labels, who has it, and pull, true for a pull request.', [$repo, $number]),
            $kind('github.issues', 'GitHub: find issues', 'list', 'Lists a repository\'s issues, the last changed first. Gives out issues -- each with its number, title, state, labels, who has it and url -- and count.', [
                $repo,
                $state,
                ['name' => 'kind', 'label' => 'Of', 'type' => 'choice', 'required' => true, 'default' => 'issues', 'options' => ['issues' => 'Issues', 'pulls' => 'Pull requests', 'both' => 'Both']],
                [...$labels, 'help' => 'Only those with all of these.'],
                ['name' => 'assignee', 'label' => 'Given to', 'type' => 'template', 'required' => false, 'placeholder' => 'octocat', 'help' => 'A login; none for those nobody has.'],
                $since,
                $count,
            ]),
            $kind('github.comment', 'GitHub: comment', 'message-square', 'Writes a comment on an issue or pull request. Gives out its id and url.', [$repo, $number, [...$body, 'required' => true]], sends: true),
            $kind('github.comments', 'GitHub: read comments', 'messages-square', 'Reads the comments on an issue or pull request, the first first. Gives out comments -- each with its id, words, author and url -- and count.', [$repo, $number, $count]),
            $kind('github.labels_add', 'GitHub: add labels', 'tag', 'Puts labels on an issue or pull request, beside the ones it has; a label the repository lacks is made. Gives out all its labels now.', [$repo, $number, [...$labels, 'required' => true, 'help' => 'Split by commas or lines.']]),

            // Pull requests
            $kind('github.pull_create', 'GitHub: open a pull request', 'git-pull-request', 'Asks to bring a branch into another. Gives out its number, url and state.', [
                $repo,
                $title,
                ['name' => 'head', 'label' => 'Bring in', 'type' => 'template', 'required' => true, 'placeholder' => 'feature/new-step', 'help' => 'The branch with the changes.'],
                ['name' => 'base', 'label' => 'Into', 'type' => 'template', 'required' => true, 'placeholder' => 'main'],
                $body,
                $yes('draft', 'As a draft'),
            ], sends: true),
            $kind('github.pull', 'GitHub: read a pull request', 'git-pull-request', 'Reads a pull request by its number: title, words, state, whether it is merged or can be, its branches, and how much it changes.', [$repo, $number]),
            $kind('github.pulls', 'GitHub: find pull requests', 'list', 'Lists a repository\'s pull requests, the last changed first. Gives out pulls and count.', [
                $repo,
                $state,
                ['name' => 'base', 'label' => 'Into', 'type' => 'template', 'required' => false, 'placeholder' => 'main', 'help' => 'Only those into this branch.'],
                $count,
            ]),
            $kind('github.merge', 'GitHub: merge a pull request', 'git-merge', 'Merges a pull request. Gives out merged and the commit it made.', [
                $repo,
                $number,
                ['name' => 'method', 'label' => 'How', 'type' => 'choice', 'required' => true, 'default' => 'merge', 'options' => ['merge' => 'A merge commit', 'squash' => 'Squashed into one', 'rebase' => 'Rebased']],
                ['name' => 'title', 'label' => 'Commit title', 'type' => 'template', 'required' => false, 'help' => 'Empty, GitHub\'s own.'],
            ], sends: true),

            // Code
            $kind('github.file', 'GitHub: read a file', 'file-code', 'Reads a file of a repository: text (cut at 200 KB, and cut says so), sha, size, url. A folder gives out items instead: what is in it.', [
                $repo,
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => 'docs/CHANGELOG.md'],
                ['name' => 'ref', 'label' => 'On', 'type' => 'template', 'required' => false, 'placeholder' => 'main', 'help' => 'A branch, tag or commit. Empty, the usual branch.'],
            ]),
            $kind('github.file_save', 'GitHub: write a file', 'file-pen', 'Writes a file as a commit: made, or changed from what it was. Gives out the commit and its url, and made, true for a new file.', [
                $repo,
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => 'data/today.json'],
                ['name' => 'content', 'label' => 'What it holds', 'type' => 'template', 'required' => true],
                ['name' => 'message', 'label' => 'Commit message', 'type' => 'template', 'required' => false, 'placeholder' => 'Update today.json'],
                ['name' => 'branch', 'label' => 'On', 'type' => 'template', 'required' => false, 'placeholder' => 'main', 'help' => 'Empty, the usual branch.'],
            ], sends: true),
            $kind('github.commits', 'GitHub: list commits', 'git-commit-horizontal', 'Lists commits, the newest first: each with its sha, message, author, time and url.', [
                $repo,
                ['name' => 'branch', 'label' => 'On', 'type' => 'template', 'required' => false, 'placeholder' => 'main'],
                ['name' => 'path', 'label' => 'Touching', 'type' => 'template', 'required' => false, 'placeholder' => 'src/', 'help' => 'Only those that change this file or folder.'],
                ['name' => 'author', 'label' => 'By', 'type' => 'template', 'required' => false, 'placeholder' => 'octocat'],
                [...$since, 'label' => 'Since'],
                $count,
            ]),
            $kind('github.branch_create', 'GitHub: make a branch', 'git-branch', 'Makes a branch where another is now. Gives out its name and the commit it starts at.', [
                $repo,
                ['name' => 'name', 'label' => 'Name', 'type' => 'template', 'required' => true, 'placeholder' => 'fix/{{ trigger.issue.number }}'],
                ['name' => 'from', 'label' => 'From', 'type' => 'template', 'required' => false, 'placeholder' => 'main', 'help' => 'Empty, the usual branch.'],
            ]),

            // Actions and releases
            $kind('github.dispatch', 'GitHub: run an Action', 'play', 'Starts an Action that can be run by hand (on: workflow_dispatch). GitHub says only that it was taken: "GitHub: Actions runs" finds how it went.', [
                $repo,
                ['name' => 'workflow', 'label' => 'Action', 'type' => 'template', 'required' => true, 'placeholder' => 'deploy.yml', 'help' => 'Its file name in .github/workflows, or its id.'],
                ['name' => 'ref', 'label' => 'On', 'type' => 'template', 'required' => false, 'placeholder' => 'main', 'help' => 'Empty, the usual branch.'],
                ['name' => 'inputs', 'label' => 'Inputs', 'type' => 'fields', 'required' => false, 'default' => [], 'help' => 'As the Action names them under workflow_dispatch.inputs.'],
            ], sends: true),
            $kind('github.runs', 'GitHub: Actions runs', 'activity', 'Lists Actions runs, the newest first: each with its status, conclusion (success, failure...), branch and url.', [
                $repo,
                ['name' => 'workflow', 'label' => 'Of the Action', 'type' => 'template', 'required' => false, 'placeholder' => 'deploy.yml', 'help' => 'Empty, every Action\'s.'],
                ['name' => 'branch', 'label' => 'On', 'type' => 'template', 'required' => false, 'placeholder' => 'main'],
                ['name' => 'status', 'label' => 'Only', 'type' => 'choice', 'required' => true, 'default' => 'any', 'options' => ['any' => 'Any', 'in_progress' => 'Running', 'queued' => 'Waiting', 'completed' => 'Finished', 'success' => 'Succeeded', 'failure' => 'Failed', 'cancelled' => 'Cancelled']],
                [...$count, 'default' => 10],
            ]),
            $kind('github.release_create', 'GitHub: publish a release', 'package', 'Publishes a release at a tag, made if it is not there yet. Gives out its url.', [
                $repo,
                ['name' => 'tag', 'label' => 'Tag', 'type' => 'template', 'required' => true, 'placeholder' => 'v1.2.0'],
                ['name' => 'name', 'label' => 'Name', 'type' => 'template', 'required' => false, 'help' => 'Empty, the tag.'],
                $body,
                ['name' => 'target', 'label' => 'From', 'type' => 'template', 'required' => false, 'placeholder' => 'main', 'help' => 'Where a new tag is made: a branch or commit. Empty, the usual branch.'],
                $yes('notes', 'Write its notes', 'GitHub writes what changed since the last release.'),
                $yes('draft', 'As a draft'),
                $yes('prerelease', 'As a pre-release'),
            ], sends: true),
            $kind('github.release_latest', 'GitHub: latest release', 'package', 'Reads the newest release that is not a draft or pre-release: its tag, name, notes and url.', [$repo]),

            // Anything else
            Kind::of('github.repo_read', Steps\GithubRepoRead::class, 'GitHub: read a repository', 'folder-git-2', 'Downloads a repository\'s files at a branch, tag or commit -- in one go, not a call a file -- and keeps them in the Drive as a zip, for the Code steps to read: its copy from before written over. Gives out file, repo, ref, files, lines and languages: the lines of each.', [
                $as,
                $repo,
                ['name' => 'ref', 'label' => 'Branch, tag or commit', 'type' => 'template', 'required' => false, 'placeholder' => 'main', 'help' => 'Empty, the repository\'s usual branch.'],
                ['name' => 'folder', 'label' => 'Kept in', 'type' => 'template', 'required' => false, 'default' => 'Code', 'help' => 'A Drive folder; made when it is not there.'],
                ['name' => 'name', 'label' => 'Called', 'type' => 'template', 'required' => false, 'help' => 'Empty, owner-name.zip.'],
            ]),
            $kind('github.request', 'GitHub: any call', 'globe', 'Any call of GitHub\'s REST API, as docs.github.com writes it, with the connection\'s token. Gives out answer: what GitHub answered.', [
                ['name' => 'method', 'label' => 'Method', 'type' => 'choice', 'required' => true, 'default' => 'GET', 'options' => ['GET' => 'GET', 'POST' => 'POST', 'PATCH' => 'PATCH', 'PUT' => 'PUT', 'DELETE' => 'DELETE']],
                ['name' => 'path', 'label' => 'Path', 'type' => 'template', 'required' => true, 'placeholder' => '/repos/owner/name/topics'],
                ['name' => 'query', 'label' => 'Query', 'type' => 'fields', 'required' => false, 'default' => []],
                ['name' => 'body', 'label' => 'Body', 'type' => 'template', 'required' => false, 'placeholder' => '{"names": ["zyrenn"]}', 'help' => 'JSON. Not for GET.', 'when' => ['method' => ['POST', 'PATCH', 'PUT', 'DELETE']]],
            ], sends: true),
            $kind('github.me', 'GitHub: who the token is', 'user', 'Who the connection acts as: login, name, url.', []),
        ];
    }
}
