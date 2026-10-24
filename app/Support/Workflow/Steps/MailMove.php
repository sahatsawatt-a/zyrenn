<?php

namespace App\Support\Workflow\Steps;

use App\Support\Outside\Imap\Mailbox;

/**
 * Email: move -- the email to another folder of its mailbox: "Done",
 * "[Gmail]/Trash". Gives out uid, from and to.
 */
final class MailMove implements Step
{
    public function run(StepContext $step): StepResult
    {
        $to = trim($step->text('to'));

        if ($to === '') {
            throw new StepFailed('Say which folder to move it to.');
        }

        return MailSteps::on($step, function (Mailbox $mailbox, int $uid, string $folder) use ($to) {
            if (strcasecmp($folder, $to) === 0) {
                return new StepResult(['uid' => $uid, 'from' => $folder, 'to' => $to]);
            }

            $mailbox->move($uid, $to);

            return new StepResult(['uid' => $uid, 'from' => $folder, 'to' => $to]);
        });
    }
}
