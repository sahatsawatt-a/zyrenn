<?php

namespace App\Support\Projects;

use App\Models\Project;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Support\Audit\Audit;

/**
 * A workflow to start from for sending a project's invitations (#72):
 * "When someone is invited", then an email -- an invitation with its link
 * for someone without an account, a word that they were added for someone
 * with one. Its mail server is left to choose, then it is published.
 */
final class InvitationWorkflow
{
    public const TITLE = 'Send project invitations';

    public static function make(Project $project, User $by, ?string $connection = null): Workflow
    {
        $node = fn (string $key, string $type, int $x, int $y, array $config = []) => [
            'id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => $x, 'y' => $y], 'config' => $config,
        ];
        $edge = fn (string $from, string $to, string $handle = 'out') => [
            'id' => "{$from}.{$handle}.{$to}", 'source' => $from, 'sourceHandle' => $handle, 'target' => $to,
        ];
        $mail = fn (string $subject, string $body) => [
            'connection' => $connection ?? '',
            'to' => '{{ trigger.email }}',
            'subject' => $subject,
            'body' => $body,
            'format' => 'text',
        ];

        $workflow = (new Workflow)->ownedBy($project, $by);
        $workflow->title = self::TITLE;
        $workflow->definition = [
            'nodes' => [
                $node('invited', 'trigger.invited', 0, 0),
                $node('new', 'logic.if', 320, 0, ['condition' => 'trigger.kind = "invitation"']),
                $node('invite', 'mail.send', 640, -120, $mail(
                    "You're invited to {{ trigger.project }}",
                    "Hello,\n\n{{ trigger.invited_by }} invited you to {{ trigger.project }} on Zyrenn, as {{ trigger.role }}.\n\nMake your account with this address to join:\n{{ trigger.link }}\n\nThe link works once, until {{ trigger.expires_at }}.",
                )),
                $node('added', 'mail.send', 640, 120, $mail(
                    'You were added to {{ trigger.project }}',
                    "Hello {{ trigger.name }},\n\n{{ trigger.invited_by }} added you to {{ trigger.project }} on Zyrenn, as {{ trigger.role }}.\n\nOpen it here:\n{{ trigger.link }}",
                )),
            ],
            'edges' => [
                $edge('invited', 'new'),
                $edge('new', 'invite', 'true'),
                $edge('new', 'added', 'false'),
            ],
        ];
        $workflow->save();
        Audit::record($workflow, 'workflow.created', $by, ['by' => 'invitations']);

        return $workflow;
    }
}
