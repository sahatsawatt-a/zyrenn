<?php

namespace App\Support\Workflow\Steps;

use App\Models\Drive\DriveFile;
use App\Support\Outside\Imap\Mailbox;
use App\Support\Workflow\Inbound\MailMessage;

/**
 * Email: get the attachments -- what came attached to the email, kept in
 * the Drive of the workflow's owner, in its folder: all of them, those
 * shown in its words too (a signature's logo), or one by its name. Gives
 * out files (each as the Drive gives a file), count and skipped (names
 * passed over).
 */
final class MailAttachments implements Step
{
    public function run(StepContext $step): StepResult
    {
        $which = (string) ($step->setting('which') ?: 'attached');
        $named = mb_strtolower(trim($step->text('name')));

        if ($which === 'named' && $named === '') {
            throw new StepFailed('Say which attachment, by its name.');
        }

        $folder = DriveSteps::folder($step);

        return MailSteps::on($step, function (Mailbox $mailbox, int $uid) use ($step, $which, $named, $folder) {
            $got = $mailbox->message($uid, DriveSteps::MAX_BYTES);

            if (! $got['whole']) {
                throw new StepFailed('The email is larger than '.(DriveSteps::MAX_BYTES / 1024 / 1024).' MB, so its attachments are not read.');
            }

            $files = [];
            $skipped = [];

            foreach (MailMessage::attached($got['raw']) as $index => $part) {
                $name = MailMessage::nameOf($part, $index);
                $inline = strtolower((string) $part->getContentDisposition()) === 'inline';

                if (($which === 'attached' && $inline) || ($which === 'named' && mb_strtolower($name) !== $named)) {
                    $skipped[] = $name;

                    continue;
                }

                $path = (string) tempnam(sys_get_temp_dir(), 'mail-');

                try {
                    file_put_contents($path, (string) $part->getBinaryContentStream()?->getContents());
                    $files[] = DriveSteps::summary(DriveFile::keep($path, DriveFile::nameOnly($name) ?: "attachment-{$index}.bin", $step->owner(), $folder, $step->run->actor()));
                } finally {
                    @unlink($path);
                }
            }

            if ($which === 'named' && $files === []) {
                throw new StepFailed("The email has no attachment called \"{$step->text('name')}\".");
            }

            return new StepResult(['files' => $files, 'count' => count($files), 'skipped' => $skipped]);
        }, 'mail_folder');
    }
}
