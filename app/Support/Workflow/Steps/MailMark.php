<?php

namespace App\Support\Workflow\Steps;

use App\Support\Outside\Imap\Mailbox;

/**
 * Email: mark -- the email read or unread, flagged or not, in its mailbox.
 * Gives out uid, folder and marked.
 */
final class MailMark implements Step
{
    private const MARKS = [
        'read' => ['\\Seen', true],
        'unread' => ['\\Seen', false],
        'flagged' => ['\\Flagged', true],
        'unflagged' => ['\\Flagged', false],
    ];

    public function run(StepContext $step): StepResult
    {
        $mark = (string) ($step->setting('mark') ?: 'read');
        [$flag, $on] = self::MARKS[$mark] ?? throw new StepFailed("An email can't be marked {$mark}.");

        return MailSteps::on($step, function (Mailbox $mailbox, int $uid, string $folder) use ($flag, $on, $mark) {
            $mailbox->flag($uid, $flag, $on);

            return new StepResult(['uid' => $uid, 'folder' => $folder, 'marked' => $mark]);
        });
    }
}
