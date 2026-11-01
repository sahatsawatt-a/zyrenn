<?php

namespace App\Support\Workflow\Steps;

use App\Support\Connections\Services;
use App\Support\Outside\Imap\ImapFailed;
use App\Support\Outside\Imap\ImapMailboxes;
use App\Support\Workflow\Inbound\MailMessage;
use App\Support\Workflow\Inbound\MailPoll;
use ZBateson\MailMimeParser\Header\AddressHeader;
use ZBateson\MailMimeParser\Message;

/**
 * Email: find -- the emails in a mailbox's folder that match: from whom,
 * words in the subject, words anywhere in it, how recent. Gives out emails
 * -- newest first, each as "An email comes in" gives one, so a reply, a
 * mark or a move can follow -- count, and first: the newest, or null.
 */
final class MailFind implements Step
{
    /** The most a step gives out. */
    public const MOST = 20;

    /** The newest this many that the server finds are looked through for who from and the subject. */
    public const LOOKS_AT = 500;

    /**
     * Whether a message's head is from whom, and about what, is asked.
     *
     * @param  array<int, string>  $heads
     */
    private static function matches(array $heads, int $uid, string $from, string $subject): bool
    {
        if (! isset($heads[$uid])) {
            return false;
        }

        $head = Message::from($heads[$uid]."\r\n", false);
        $sender = $head->getHeader('from');
        $who = mb_strtolower(trim((string) $head->getHeaderValue('from').' '.($sender instanceof AddressHeader ? $sender->getPersonName() : '')));

        return ($from === '' || str_contains($who, $from))
            && ($subject === '' || str_contains(mb_strtolower((string) $head->getSubject()), $subject));
    }

    public function run(StepContext $step): StepResult
    {
        $connection = $step->connection([Services::IMAP], 'mailbox');
        $folder = trim($step->text('folder')) ?: 'INBOX';
        $from = mb_strtolower(trim($step->text('from')));
        $subject = mb_strtolower(trim($step->text('subject')));
        // The server narrows by words and date; who from and the subject are
        // matched here, as part of a word too -- Gmail's own search takes
        // "CFA" to be no part of "CFA_Ethics"
        $wanted = array_filter([
            'text' => trim($step->text('words')),
            'days' => (int) $step->text('days'),
        ]);
        $count = max(1, min(self::MOST, (int) ($step->text('count') ?: 5)));

        try {
            $mailbox = app(ImapMailboxes::class)->of($connection);
        } catch (ImapFailed $e) {
            throw new StepFailed($e->getMessage(), retryable: true);
        }

        try {
            $box = $mailbox->open($folder);
            $emails = [];

            $newest = array_slice(array_reverse($mailbox->search($wanted)), 0, self::LOOKS_AT);
            $heads = $from === '' && $subject === '' ? [] : $mailbox->heads($newest);
            $chosen = $heads === [] && $from === '' && $subject === '' ? $newest : array_values(array_filter(
                $newest,
                fn (int $uid) => self::matches($heads, $uid, $from, $subject),
            ));

            foreach (array_slice($chosen, 0, $count) as $uid) {
                $size = $mailbox->size($uid);
                $got = $mailbox->message($uid, MailPoll::MOST_BYTES);
                $emails[] = MailMessage::envelope($got['raw'], $got['whole'], $folder, $box['validity'], $uid, $size);
            }
        } catch (ImapFailed $e) {
            throw new StepFailed($e->getMessage());
        } finally {
            $mailbox->close();
        }

        return new StepResult(['emails' => $emails, 'count' => count($emails), 'first' => $emails[0] ?? null]);
    }
}
