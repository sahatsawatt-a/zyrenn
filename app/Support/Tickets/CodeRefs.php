<?php

namespace App\Support\Tickets;

use App\Models\Connection;
use App\Models\Project;
use App\Models\Ticket\Ticket;
use App\Support\Connections\Services;
use Illuminate\Validation\ValidationException;

/**
 * The code a ticket is about, on GitHub: the commits, pull requests,
 * branches or tags a problem was found in and fixed in. Each is written as
 * a person has it to hand -- the page's address, owner/repo@sha,
 * owner/repo#12, or a commit's id alone, which is of the project's own
 * repository (its GitHub connection's) -- and kept as what it is.
 *
 * @phpstan-type Ref array{role: 'found'|'fixed', kind: 'commit'|'pull'|'branch'|'tag', repo: string|null, value: string}
 */
final class CodeRefs
{
    public const ROLES = ['found', 'fixed'];

    /** The most of one role a ticket keeps. */
    public const MOST = 10;

    private const REPO = '[A-Za-z0-9-]+/[A-Za-z0-9._-]+';

    /**
     * What was written for each role said, as the ticket keeps it: a role
     * not said keeps what it had, and an empty list clears it.
     *
     * @param  array{found?: list<string|null>|null, fixed?: list<string|null>|null}  $written
     * @param  list<Ref>|null  $had
     * @return list<Ref>|null
     *
     * @throws ValidationException naming the field of one that isn't code
     */
    public static function set(array $written, ?array $had, Project $project): ?array
    {
        $repo = null;
        $kept = [];

        foreach (self::ROLES as $role) {
            if (! array_key_exists($role, $written)) {
                $kept = [...$kept, ...array_values(array_filter($had ?? [], fn (array $ref) => $ref['role'] === $role))];

                continue;
            }

            foreach (array_slice($written[$role] ?? [], 0, self::MOST) as $one) {
                $one = trim((string) $one);

                if ($one === '') {
                    continue;
                }

                $repo ??= self::repoOf($project);
                $ref = self::read($one, $repo)
                    ?? throw ValidationException::withMessages([
                        "{$role}_in" => "\"{$one}\" is not a commit, pull request, branch or tag: give its GitHub address, owner/repo@sha, or a commit's id.",
                    ]);

                // The same one once
                if (! in_array([...$ref, 'role' => $role], $kept, true)) {
                    $kept[] = ['role' => $role, ...$ref];
                }
            }
        }

        return $kept === [] ? null : $kept;
    }

    /**
     * One written as it may be, as what it is; null when it is none of them.
     * A commit's id alone is of $repo.
     *
     * @return array{kind: 'commit'|'pull'|'branch'|'tag', repo: string|null, value: string}|null
     */
    public static function read(string $written, ?string $repo): ?array
    {
        $written = trim($written);
        $on = '#^(?:https?://)?(?:www\.)?github\.com/('.self::REPO.')/';

        return match (true) {
            // A commit, and a commit of a pull request: the commit
            (bool) preg_match($on.'(?:pull/\d+/)?commits?/([0-9a-f]{7,40})\b#i', $written, $m) => ['kind' => 'commit', 'repo' => $m[1], 'value' => strtolower($m[2])],
            (bool) preg_match($on.'pull/(\d+)#i', $written, $m) => ['kind' => 'pull', 'repo' => $m[1], 'value' => $m[2]],
            (bool) preg_match($on.'releases/tag/([^?\#\s]+)#i', $written, $m) => ['kind' => 'tag', 'repo' => $m[1], 'value' => rawurldecode($m[2])],
            (bool) preg_match($on.'tree/([^?\#\s]+)#i', $written, $m) => ['kind' => 'branch', 'repo' => $m[1], 'value' => rawurldecode($m[2])],
            (bool) preg_match('#^('.self::REPO.')@([0-9a-f]{7,40})$#i', $written, $m) => ['kind' => 'commit', 'repo' => $m[1], 'value' => strtolower($m[2])],
            (bool) preg_match('#^('.self::REPO.')\#(\d+)$#', $written, $m) => ['kind' => 'pull', 'repo' => $m[1], 'value' => $m[2]],
            (bool) preg_match('#^[0-9a-f]{7,40}$#i', $written) => ['kind' => 'commit', 'repo' => $repo, 'value' => strtolower($written)],
            default => null,
        };
    }

    /**
     * The ticket's code as it is shown: each with its page on GitHub, when
     * its repository is known, and a short name -- a commit's first seven.
     *
     * @return list<array{role: string, kind: string, repo: string|null, value: string, short: string, url: string|null}>
     */
    public static function of(Ticket $ticket): array
    {
        return array_map(fn (array $ref) => [
            ...$ref,
            'short' => match ($ref['kind']) {
                'commit' => substr($ref['value'], 0, 7),
                'pull' => "#{$ref['value']}",
                default => $ref['value'],
            },
            'url' => $ref['repo'] === null ? null : 'https://github.com/'.$ref['repo'].match ($ref['kind']) {
                'commit' => "/commit/{$ref['value']}",
                'pull' => "/pull/{$ref['value']}",
                'tag' => '/releases/tag/'.rawurlencode($ref['value']),
                default => '/tree/'.str_replace('%2F', '/', rawurlencode($ref['value'])),
            },
        ], $ticket->code ?? []);
    }

    /**
     * Each as it would be written back: what a form or a tool is given to
     * change, by role.
     *
     * @return array{found: list<string>, fixed: list<string>}
     */
    public static function written(Ticket $ticket): array
    {
        $as = fn (string $role) => array_values(array_map(
            fn (array $ref) => $ref['url'] ?? $ref['value'],
            array_filter(self::of($ticket), fn (array $ref) => $ref['role'] === $role),
        ));

        return ['found' => $as('found'), 'fixed' => $as('fixed')];
    }

    /** Whether the ticket is about this commit (a commit's id, or its start). */
    public static function hasCommit(Ticket $ticket, string $sha): bool
    {
        $sha = strtolower(trim($sha));

        return strlen($sha) >= 7 && array_filter(
            $ticket->code ?? [],
            fn (array $ref) => $ref['kind'] === 'commit' && (str_starts_with($ref['value'], $sha) || str_starts_with($sha, $ref['value'])),
        ) !== [];
    }

    /** The project's own repository: the first its GitHub connections name. */
    private static function repoOf(Project $project): ?string
    {
        foreach ($project->connections()->where('service', Services::GITHUB)->orderBy('id')->get() as $github) {
            /** @var Connection $github */
            $repo = trim((string) preg_replace('#^(https?://)?(www\.)?github\.com/|\.git$#i', '', trim((string) $github->setting('repo'))), '/');

            if (preg_match('#^'.self::REPO.'$#', $repo) === 1) {
                return $repo;
            }
        }

        return null;
    }
}
