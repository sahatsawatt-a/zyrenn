<?php

namespace App\Support\Workflow\Steps;

use App\Models\Connection;
use App\Support\Connections\Services;
use App\Support\Outside\Imap\ImapFailed;
use App\Support\Outside\Imap\ImapMailboxes;
use App\Support\Outside\Imap\Mailbox;
use App\Support\Workflow\References;

/**
 * What the steps that work on an email in its mailbox share: the "Email
 * (IMAP)" connection signed in to, and the message -- the one that started
 * the run, unless a step names another by its folder and UID. One named by
 * the trigger is only worked on while its folder keeps the numbering it
 * had, so a renumbered folder is never a different message's.
 */
final class MailSteps
{
    /**
     * Do $work on the message, signed in and its folder open.
     *
     * @template T
     *
     * @param  callable(Mailbox, int, string): T  $work  given the mailbox, the message's UID and its folder
     * @param  string  $folderSetting  the setting naming its folder, where "folder" is the Drive's
     * @return T
     *
     * @throws StepFailed
     */
    public static function on(StepContext $step, callable $work, string $folderSetting = 'folder'): mixed
    {
        $connection = self::connection($step);
        $trigger = $step->run->trigger_data ?? [];
        $folder = trim($step->text($folderSetting)) ?: (string) ($trigger['folder'] ?? 'INBOX');
        $named = trim($step->text('uid'));
        $uid = (int) ($named !== '' ? $named : ($trigger['uid'] ?? 0));

        if ($uid <= 0) {
            throw new StepFailed('There is no email here: this run was not started by one. Name its UID and folder.');
        }

        // The trigger's own is "folder:validity:uid": numbered as when it came
        $parts = explode(':', (string) ($trigger['id'] ?? ''));
        $validity = $named === '' && count($parts) >= 3 ? (int) $parts[count($parts) - 2] : null;

        try {
            $mailbox = app(ImapMailboxes::class)->of($connection);
        } catch (ImapFailed $e) {
            throw new StepFailed($e->getMessage(), retryable: true);
        }

        try {
            $box = $mailbox->open($folder);

            if ($validity !== null && $validity !== $box['validity']) {
                throw new StepFailed("{$folder} has been renumbered since the email came, so it can't be told apart any more.");
            }

            return $work($mailbox, $uid, $folder);
        } catch (ImapFailed $e) {
            throw new StepFailed($e->getMessage());
        } finally {
            $mailbox->close();
        }
    }

    /**
     * @throws StepFailed
     */
    public static function connection(StepContext $step): Connection
    {
        return References::connection($step->owner(), (string) $step->setting('connection'), [Services::IMAP])
            ?? throw new StepFailed('Its mailbox is gone, or is not this workflow\'s.');
    }
}
