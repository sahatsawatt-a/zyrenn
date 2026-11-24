<?php

namespace App\Support\Workflow\Inbound\Envelope;

/**
 * Envelope: what a GitHub repository's webhook says happened, in the
 * common shape.
 */
trait ReadsGitHub
{
    /**
     * Something that happened in a GitHub repository, as its webhook tells
     * it: the event (issues, pull_request, push, ...) and its action
     * (opened, closed, ...), the repository and who did it, a line saying
     * what it was -- and, by the event, the issue, pull request, comment,
     * push, release or Actions run it was about. The whole of what GitHub
     * sent is in body, unless it is too big to keep.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public static function github(string $event, array $payload, string $delivery): array
    {
        $at = fn (string $path) => data_get($payload, $path);
        $repo = (string) ($at('repository.full_name') ?? '');
        $action = is_string($at('action')) ? $at('action') : null;
        $issue = is_array($at('issue')) ? $at('issue') : null;
        $pull = is_array($at('pull_request')) ? $at('pull_request') : null;
        $labels = fn (mixed $of) => array_values(array_filter(array_map(fn ($label) => is_array($label) ? ($label['name'] ?? null) : null, (array) $of), is_string(...)));

        $about = array_filter([
            'issue' => $issue === null ? null : [
                'number' => $issue['number'] ?? null,
                'title' => $issue['title'] ?? null,
                'body' => $issue['body'] ?? '',
                'state' => $issue['state'] ?? null,
                'labels' => $labels($issue['labels'] ?? []),
                'author' => $issue['user']['login'] ?? null,
                'pull' => isset($issue['pull_request']),
                'url' => $issue['html_url'] ?? null,
            ],
            'pull' => $pull === null ? null : [
                'number' => $pull['number'] ?? null,
                'title' => $pull['title'] ?? null,
                'body' => $pull['body'] ?? '',
                'state' => $pull['state'] ?? null,
                'draft' => (bool) ($pull['draft'] ?? false),
                'merged' => (bool) ($pull['merged'] ?? false),
                'head' => $pull['head']['ref'] ?? null,
                'base' => $pull['base']['ref'] ?? null,
                'author' => $pull['user']['login'] ?? null,
                'url' => $pull['html_url'] ?? null,
            ],
            'comment' => is_array($at('comment')) ? [
                'id' => $at('comment.id'),
                'body' => $at('comment.body') ?? '',
                'author' => $at('comment.user.login'),
                'url' => $at('comment.html_url'),
            ] : null,
            'push' => $event === 'push' ? [
                'ref' => $at('ref'),
                'branch' => is_string($at('ref')) && str_starts_with($at('ref'), 'refs/heads/') ? substr($at('ref'), 11) : null,
                'tag' => is_string($at('ref')) && str_starts_with($at('ref'), 'refs/tags/') ? substr($at('ref'), 10) : null,
                'before' => $at('before'),
                'after' => $at('after'),
                'commits' => array_map(fn ($commit) => [
                    'sha' => $commit['id'] ?? null,
                    'message' => $commit['message'] ?? null,
                    'author' => $commit['author']['username'] ?? $commit['author']['name'] ?? null,
                    'url' => $commit['url'] ?? null,
                ], array_values(array_filter((array) $at('commits'), is_array(...)))),
                'compare' => $at('compare'),
            ] : null,
            'release' => is_array($at('release')) ? [
                'tag' => $at('release.tag_name'),
                'name' => $at('release.name'),
                'body' => $at('release.body') ?? '',
                'prerelease' => (bool) $at('release.prerelease'),
                'url' => $at('release.html_url'),
            ] : null,
            'run' => is_array($at('workflow_run')) ? [
                'id' => $at('workflow_run.id'),
                'name' => $at('workflow_run.name'),
                'status' => $at('workflow_run.status'),
                'conclusion' => $at('workflow_run.conclusion'),
                'branch' => $at('workflow_run.head_branch'),
                'sha' => $at('workflow_run.head_sha'),
                'url' => $at('workflow_run.html_url'),
            ] : null,
        ], fn ($part) => $part !== null);

        $who = (string) ($at('sender.login') ?? 'Someone');
        $subject = match (true) {
            isset($about['comment'], $issue) => "a comment on #{$issue['number']} {$issue['title']}",
            isset($about['pull']) => "pull request #{$about['pull']['number']} {$about['pull']['title']}",
            isset($about['issue']) => "issue #{$about['issue']['number']} {$about['issue']['title']}",
            isset($about['release']) => "release {$about['release']['tag']}",
            isset($about['run']) => "the run of {$about['run']['name']}",
            default => null,
        };
        $text = match (true) {
            isset($about['push']) => "{$who} pushed ".count($about['push']['commits']).' commit'.(count($about['push']['commits']) === 1 ? '' : 's').' to '.($about['push']['branch'] ?? $about['push']['tag'] ?? $at('ref')),
            $subject !== null => trim("{$who} ".($action ?? $event)." {$subject}"),
            default => trim("{$who} {$event} ".($action ?? '')),
        }.($repo === '' ? '' : " in {$repo}");

        // What GitHub sent, whole, while it is small enough to keep with the run
        $whole = json_encode($payload) ?: '';

        return [
            'service' => 'github',
            'type' => $event,
            'id' => $delivery,
            'action' => $action,
            'repo' => $repo,
            'sender' => ['login' => $at('sender.login'), 'url' => $at('sender.html_url')],
            'text' => $text,
            'url' => $about['comment']['url'] ?? $about['pull']['url'] ?? $about['issue']['url'] ?? $about['release']['url'] ?? $about['run']['url'] ?? $about['push']['compare'] ?? $at('repository.html_url'),
            ...$about,
            'body' => strlen($whole) <= 64 * 1024 ? $payload : null,
        ];
    }
}
