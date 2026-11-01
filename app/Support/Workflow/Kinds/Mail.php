<?php

namespace App\Support\Workflow\Kinds;

use App\Support\Workflow\NodeTypes;
use App\Support\Workflow\Steps;

/**
 * Email's steps: one sent by SMTP, and what is done to one in a mailbox
 * read by IMAP -- found, its attachments kept, marked, moved.
 *
 * @phpstan-import-type NodeType from NodeTypes
 */
final class Mail
{
    /**
     * @return list<NodeType>
     */
    public static function all(): array
    {
        $unsure = 'When its worker stops partway, the message may have gone out already.';

        return [
            Kind::of('mail.send', Steps\MailSend::class, 'Send an email', 'mail', 'Sends an email through a mail server of your own, by SMTP. Gives out message_id, to and subject.', [
                ['name' => 'connection', 'label' => 'Mail server', 'type' => 'connection', 'required' => true, 'services' => ['smtp'], 'help' => 'An "Email (SMTP)" connection: the server, and whom it is sent from.'],
                ['name' => 'to', 'label' => 'To', 'type' => 'template', 'required' => true, 'placeholder' => 'ada@example.com, Bo <bo@example.com>', 'help' => 'One or more, with commas between. At most '.Steps\MailSend::MOST_TO.' people, with cc and bcc.'],
                ['name' => 'cc', 'label' => 'Cc', 'type' => 'template', 'required' => false],
                ['name' => 'bcc', 'label' => 'Bcc', 'type' => 'template', 'required' => false],
                ['name' => 'reply_to', 'label' => 'Replies go to', 'type' => 'template', 'required' => false],
                ['name' => 'subject', 'label' => 'Subject', 'type' => 'template', 'required' => true, 'placeholder' => 'Your order {{ trigger.order }}'],
                ['name' => 'body', 'label' => 'Message', 'type' => 'template', 'required' => true, 'html' => ['format' => 'html'], 'help' => 'Written in HTML, what its {{ formulas }} give is escaped; {{ raw(...) }} puts HTML in as it is -- an HTML step\'s, say.'],
                ['name' => 'format', 'label' => 'Written in', 'type' => 'choice', 'required' => true, 'default' => 'text', 'options' => ['text' => 'Plain text', 'markdown' => 'Markdown, sent as HTML', 'html' => 'HTML']],
                ['name' => 'in_reply_to', 'label' => 'In reply to', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.message_id }}', 'help' => 'The Message-ID of the email it answers, so mail programs show it in that conversation.'],
            ], sends: true, unsureHelp: $unsure),
            ...self::mailbox(),
        ];
    }

    /**
     * What is done to an email in its mailbox: by default the one that
     * started the run ("An email comes in"), or one named by folder and UID.
     *
     * @return list<NodeType>
     */
    private static function mailbox(): array
    {
        $mailbox = ['name' => 'connection', 'label' => 'Mailbox', 'type' => 'connection', 'required' => true, 'services' => ['imap'], 'help' => 'The "Email (IMAP)" connection it came into.'];
        $which = [
            ['name' => 'uid', 'label' => 'Email', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.uid }}', 'help' => 'Its UID. Left empty, the email that started the run.'],
            ['name' => 'folder', 'label' => 'In folder', 'type' => 'template', 'required' => false, 'placeholder' => '{{ trigger.folder }}', 'help' => 'Left empty, where the email that started the run came.'],
        ];

        return [
            Kind::of('mail.find', Steps\MailFind::class, 'Email: find', 'search', 'Finds emails in a mailbox: from whom, words in the subject or anywhere in it, how recent. Gives out emails -- newest first, each as "An email comes in" gives one: from, subject, text, message_id, uid, folder, attachments -- count, and first: the newest, or null. Reply to one with Send an email and "In reply to" {{ node("find").first.message_id }}.', [
                $mailbox,
                ['name' => 'folder', 'label' => 'In folder', 'type' => 'template', 'required' => false, 'default' => 'INBOX', 'placeholder' => 'INBOX'],
                ['name' => 'from', 'label' => 'From', 'type' => 'template', 'required' => false, 'placeholder' => 'ada@example.com', 'help' => 'An address, or part of one.'],
                ['name' => 'subject', 'label' => 'Subject has', 'type' => 'template', 'required' => false, 'placeholder' => 'CFA'],
                ['name' => 'words', 'label' => 'Has the words', 'type' => 'template', 'required' => false, 'help' => 'Anywhere in it: its subject, its words, who it is from.'],
                ['name' => 'days', 'label' => 'Came in the last', 'type' => 'number', 'required' => false, 'placeholder' => '30', 'help' => 'Days. Left empty, any time.'],
                ['name' => 'count', 'label' => 'At most', 'type' => 'number', 'required' => false, 'default' => 5, 'help' => 'Newest first; at most '.Steps\MailFind::MOST.'.'],
            ]),
            Kind::of('mail.attachments', Steps\MailAttachments::class, 'Email: get the attachments', 'paperclip', 'Keeps what came attached to an email in the Drive. Gives out files -- each as the Drive gives a file: ref_id, name, type, size, url -- count, and skipped: the names passed over.', [
                $mailbox,
                ['name' => 'which', 'label' => 'Which', 'type' => 'choice', 'required' => true, 'default' => 'attached', 'options' => ['attached' => 'Those attached', 'everything' => 'Those shown in its words too: a signature\'s logo', 'named' => 'One, by its name']],
                ['name' => 'name', 'label' => 'Named', 'type' => 'template', 'required' => false, 'placeholder' => 'order.pdf', 'when' => ['which' => 'named']],
                ['name' => 'folder', 'label' => 'Kept in', 'type' => 'folder', 'required' => false, 'placeholder' => 'Mail/Attachments', 'help' => 'A Drive folder; left empty, the top.'],
                $which[0],
                [...$which[1], 'name' => 'mail_folder'],
            ]),
            Kind::of('mail.mark', Steps\MailMark::class, 'Email: mark', 'mail-check', 'Marks an email read or unread, flagged or not, in its mailbox. Gives out uid, folder and marked.', [
                $mailbox,
                ['name' => 'mark', 'label' => 'Mark it', 'type' => 'choice', 'required' => true, 'default' => 'read', 'options' => ['read' => 'Read', 'unread' => 'Unread', 'flagged' => 'Flagged (starred)', 'unflagged' => 'Not flagged']],
                ...$which,
            ]),
            Kind::of('mail.move', Steps\MailMove::class, 'Email: move', 'folder-input', 'Moves an email to another folder of its mailbox. Gives out uid, from and to.', [
                $mailbox,
                ['name' => 'to', 'label' => 'To folder', 'type' => 'template', 'required' => true, 'placeholder' => 'Done', 'help' => 'As the mailbox names it: Archive, [Gmail]/Trash.'],
                ...$which,
            ]),
        ];
    }
}
