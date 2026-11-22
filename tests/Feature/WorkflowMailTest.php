<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowNodeRun;
use App\Models\Workflow\WorkflowRun;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Connections\ConnectionCheck;
use App\Support\Connections\Services;
use App\Support\Outside\Imap\ImapFailed;
use App\Support\Outside\Imap\ImapMailboxes;
use App\Support\Outside\Imap\Mailbox;
use App\Support\Outside\SmtpTransports;
use App\Support\Workflow\Engine;
use App\Support\Workflow\Inbound\MailPoll;
use App\Support\Workflow\RunStatus;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\AbstractTransport;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;
use Symfony\Component\Mime\Email;
use Tests\TestCase;

/**
 * Workflows started by an email coming in: a mailbox read by IMAP once a
 * minute, from when they are switched on, each message once; and the steps
 * that keep its attachments, mark it and move it. Through the real queue,
 * with a mailbox here standing in for every mail server.
 */
class WorkflowMailTest extends TestCase
{
    use RefreshDatabase;

    private FakeMailbox $mailbox;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database']);
        Http::preventStrayRequests();
        Storage::fake(DriveFile::DISK);

        $this->mailbox = new FakeMailbox;
        $mailbox = $this->mailbox;
        $this->app->instance(ImapMailboxes::class, new class($mailbox) extends ImapMailboxes
        {
            public function __construct(private readonly FakeMailbox $mailbox) {}

            public function of(Connection $connection): Mailbox
            {
                if ($this->mailbox->refuses !== null) {
                    throw new ImapFailed($this->mailbox->refuses);
                }

                $this->mailbox->signedInAs[] = [$connection->setting('host'), $connection->setting('username'), $connection->secret('password')];

                return $this->mailbox;
            }
        });
    }

    private function node(string $key, string $type, array $config = []): array
    {
        return ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
    }

    private function listening(User $user, array $trigger, array $steps = []): Workflow
    {
        $nodes = [$trigger, ...$steps];
        $edges = [];

        foreach (array_slice($nodes, 1) as $at => $node) {
            $edges[] = ['id' => "{$nodes[$at]['id']}.out.{$node['id']}", 'source' => $nodes[$at]['id'], 'sourceHandle' => 'out', 'target' => $node['id']];
        }

        $workflow = Workflow::factory()->for($user)->steps($nodes, $edges)->create();
        $this->actingAs($user)->postJson(route('workflows.publish', $workflow), ['revision' => $workflow->revision])->assertOk();
        $this->actingAs($user)->patchJson(route('workflows.enable', $workflow), ['enabled' => true])->assertOk();

        return $workflow->fresh();
    }

    private function imap(User $user): Connection
    {
        return Connection::factory()->for($user)->create([
            'name' => 'Shop mail',
            'service' => Services::IMAP,
            'settings' => ['host' => 'imap.example.com', 'port' => '993', 'username' => 'shop@example.com'],
            'secrets' => ['password' => 'app-pass'],
        ]);
    }

    private function step(WorkflowRun $run, string $key): WorkflowNodeRun
    {
        return $run->steps()->where('node_key', $key)->sole();
    }

    private static function email(string $from, string $subject, string $body = 'Hello', string $attached = ''): string
    {
        $head = "From: Ada <{$from}>\r\nTo: shop@example.com\r\nSubject: {$subject}\r\nDate: Sat, 24 Oct 2026 10:00:00 +0700\r\nMessage-ID: <".md5($from.$subject)."@example.com>\r\nMIME-Version: 1.0\r\n";

        if ($attached === '') {
            return $head."Content-Type: text/plain; charset=UTF-8\r\n\r\n{$body}\r\n";
        }

        return $head."Content-Type: multipart/mixed; boundary=\"B\"\r\n\r\n--B\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n{$body}\r\n"
            ."--B\r\nContent-Type: image/png\r\nContent-Disposition: inline; filename=\"logo.png\"\r\nContent-Transfer-Encoding: base64\r\n\r\n".base64_encode('logo')."\r\n"
            ."--B\r\nContent-Type: application/pdf; name=\"order.pdf\"\r\nContent-Disposition: attachment; filename=\"order.pdf\"\r\nContent-Transfer-Encoding: base64\r\n\r\n".base64_encode($attached)."\r\n--B--\r\n";
    }

    public function test_mail_starts_its_runs_from_when_it_is_switched_on_each_once()
    {
        $user = User::factory()->create();
        $imap = $this->imap($user);
        $this->mailbox->arrive('INBOX', 5, self::email('old@example.com', 'Already here'));
        $workflow = $this->listening($user, $this->node('mail', 'trigger.mail', ['connection' => $imap->ref_id, 'folder' => 'INBOX', 'mark' => 'leave']));

        // First looked at: what is there already is left be
        $this->assertSame(0, MailPoll::once());
        $this->assertSame(['validity' => 7, 'uid' => 5], MailPoll::seen($imap->fresh())['INBOX']);

        $this->mailbox->arrive('INBOX', 6, self::email('ada@example.com', 'Order 42', 'Two more, please.'));
        $this->mailbox->arrive('INBOX', 7, self::email('bo@example.com', 'Hello'));
        $this->assertSame(2, MailPoll::once());
        // Asked again: nothing new
        $this->assertSame(0, MailPoll::once());
        $this->work();

        $runs = $workflow->runs()->orderBy('id')->get();
        $this->assertCount(2, $runs);
        $this->assertTrue($runs->every(fn (WorkflowRun $run) => $run->status === RunStatus::Succeeded));
        $first = $runs[0]->trigger_data;
        $this->assertSame(['ada@example.com', 'Ada', 'Order 42', 'Two more, please.', 6, 'INBOX'], [$first['from']['email'], $first['from']['name'], $first['subject'], $first['text'], $first['uid'], $first['folder']]);
        $this->assertSame('<'.md5('ada@example.comOrder 42').'@example.com>', $first['message_id']);
        $this->assertSame(['validity' => 7, 'uid' => 7], MailPoll::seen($imap->fresh())['INBOX']);
        // Left unread, and signed in as the connection says
        $this->assertSame([], $this->mailbox->flags);
        $this->assertSame(['imap.example.com', 'shop@example.com', 'app-pass'], $this->mailbox->signedInAs[0]);
    }

    public function test_only_what_its_settings_take_starts_a_run_and_that_is_marked_read()
    {
        $user = User::factory()->create();
        $imap = $this->imap($user);
        $workflow = $this->listening($user, $this->node('mail', 'trigger.mail', ['connection' => $imap->ref_id, 'folder' => 'Orders', 'from' => 'boss@example.com, @shop.co.th', 'subject' => 'order', 'mark' => 'read']));
        $this->mailbox->arrive('Orders', 1, self::email('x@example.com', 'Before'));
        MailPoll::once();

        $this->mailbox->arrive('Orders', 2, self::email('ann@shop.co.th', 'New ORDER 7'));
        $this->mailbox->arrive('Orders', 3, self::email('ann@shop.co.th', 'Lunch?'));
        $this->mailbox->arrive('Orders', 4, self::email('eve@example.com', 'Order 8'));
        $this->mailbox->arrive('Orders', 5, self::email('boss@example.com', 'order 9'));
        // Another folder is not this one's
        $this->mailbox->arrive('INBOX', 9, self::email('boss@example.com', 'Order 10'));
        $this->assertSame(4, MailPoll::once());
        $this->work();

        $this->assertSame(['New ORDER 7', 'order 9'], $workflow->runs()->orderBy('id')->get()->pluck('trigger_data.subject')->all());
        $this->assertSame([['Orders', 2, '\\Seen', true], ['Orders', 5, '\\Seen', true]], $this->mailbox->flags);
    }

    public function test_a_folder_numbered_anew_starts_again_from_then()
    {
        $user = User::factory()->create();
        $imap = $this->imap($user);
        $workflow = $this->listening($user, $this->node('mail', 'trigger.mail', ['connection' => $imap->ref_id]));
        $this->mailbox->arrive('INBOX', 1, self::email('a@example.com', 'One'));
        MailPoll::once();

        // The server numbered it again: the mail there is not run over
        $this->mailbox->validity = 8;
        $this->mailbox->arrive('INBOX', 2, self::email('a@example.com', 'Two'));
        $this->assertSame(0, MailPoll::once());
        $this->mailbox->arrive('INBOX', 3, self::email('a@example.com', 'Three'));
        $this->assertSame(1, MailPoll::once());
        $this->work();

        $this->assertSame(['Three'], $workflow->runs()->get()->pluck('trigger_data.subject')->all());
    }

    public function test_a_mailbox_that_wont_sign_in_is_said_on_its_connection_until_it_does()
    {
        $user = User::factory()->create();
        $imap = $this->imap($user);
        $this->listening($user, $this->node('mail', 'trigger.mail', ['connection' => $imap->ref_id]));

        $this->mailbox->refuses = 'Signing in, imap.example.com said: Invalid credentials';
        $this->assertSame(0, MailPoll::once());
        $this->assertSame('Signing in, imap.example.com said: Invalid credentials', $imap->fresh()->setting('problem'));

        $this->mailbox->refuses = null;
        MailPoll::once();
        $this->assertNull($imap->fresh()->setting('problem'));
    }

    public function test_its_attachments_are_kept_in_the_drive_then_it_is_marked_and_moved()
    {
        $user = User::factory()->create();
        $imap = $this->imap($user);
        $workflow = $this->listening($user, $this->node('mail', 'trigger.mail', ['connection' => $imap->ref_id]), [
            $this->node('files', 'mail.attachments', ['connection' => $imap->ref_id, 'which' => 'attached', 'folder' => 'Mail/{{ trigger.from.name }}']),
            $this->node('star', 'mail.mark', ['connection' => $imap->ref_id, 'mark' => 'flagged']),
            $this->node('done', 'mail.move', ['connection' => $imap->ref_id, 'to' => 'Done']),
        ]);
        MailPoll::once();
        $this->mailbox->arrive('INBOX', 1, self::email('ada@example.com', 'Order', 'See attached.', '%PDF-1.4 order'));
        MailPoll::once();
        $this->work();

        $run = $workflow->runs()->sole();
        $this->assertSame(RunStatus::Succeeded, $run->status, (string) json_encode($run->steps()->pluck('error')));
        $this->assertSame([['index' => 0, 'name' => 'logo.png', 'inline' => true], ['index' => 1, 'name' => 'order.pdf', 'inline' => false]], array_map(fn ($one) => ['index' => $one['index'], 'name' => $one['name'], 'inline' => $one['inline']], $run->trigger_data['attachments']));
        $this->assertSame(1, $run->trigger_data['attached'], 'the logo shown in its words is not counted as sent');

        // The one attached, not the logo shown in its words
        $file = $user->driveFiles()->sole();
        $this->assertSame(['order.pdf', 'Ada', 'Mail'], [$file->name, $file->folder->name, $file->folder->parent->name]);
        $this->assertSame('%PDF-1.4 order', Storage::disk(DriveFile::DISK)->get($file->path));
        $this->assertSame([1, ['logo.png']], [$this->step($run, 'files')->output['count'], $this->step($run, 'files')->output['skipped']]);

        $this->assertSame([['INBOX', 1, '\\Flagged', true]], $this->mailbox->flags);
        $this->assertSame([['INBOX', 1, 'Done']], $this->mailbox->moves);
    }

    public function test_a_step_wont_touch_a_folder_numbered_anew_since_the_email_came()
    {
        $user = User::factory()->create();
        $imap = $this->imap($user);
        $workflow = $this->listening($user, $this->node('mail', 'trigger.mail', ['connection' => $imap->ref_id]), [
            $this->node('done', 'mail.move', ['connection' => $imap->ref_id, 'to' => 'Done']),
        ]);
        MailPoll::once();
        $this->mailbox->arrive('INBOX', 1, self::email('ada@example.com', 'Hi'));
        MailPoll::once();
        $this->mailbox->validity = 99;
        $this->work();

        $run = $workflow->runs()->sole();
        $this->assertSame(RunStatus::Failed, $run->status);
        $this->assertStringContainsString('renumbered', (string) json_encode($this->step($run, 'done')->error));
        $this->assertSame([], $this->mailbox->moves);
    }

    public function test_a_connection_is_tried_by_signing_in_and_only_on_imaps_ports()
    {
        $user = User::factory()->create();
        $imap = $this->imap($user);

        $this->assertSame(['ok' => true, 'message' => 'Works: signed in, and the inbox opened.'], app(ConnectionCheck::class)->run($imap));
        $this->mailbox->refuses = 'Signing in, imap.example.com said: Invalid credentials';
        $this->assertFalse(app(ConnectionCheck::class)->run($imap)['ok']);

        $this->expectException(ImapFailed::class);
        (new ImapMailboxes)->open('imap.example.com', 25, 'a', 'b');
    }

    public function test_a_mail_server_is_tried_by_signing_in_without_sending()
    {
        $tried = new \ArrayObject;
        $this->app->instance(SmtpTransports::class, new class($tried) extends SmtpTransports
        {
            public function __construct(private readonly \ArrayObject $tried) {}

            public function for(string $host, int $port, string $security, ?string $username, ?string $password): EsmtpTransport
            {
                $tried = $this->tried;

                return new class($host, $tried) extends EsmtpTransport
                {
                    public function __construct(private readonly string $at, private readonly \ArrayObject $tried)
                    {
                        parent::__construct('localhost', 587);
                    }

                    public function start(): void
                    {
                        $this->tried[] = $this->at;

                        match ($this->at) {
                            'gmail.com' => throw new TransportException('Connection could not be established with host "142.250.204.69:587"'),
                            'wrong.example.com' => throw new TransportException('Expected response code "235" but got code "535", with message "535 5.7.8 Username and Password not accepted."'),
                            default => null,
                        };
                    }

                    public function stop(): void {}
                };
            }
        });
        $user = User::factory()->create();
        $smtp = fn (string $host) => Connection::factory()->for($user)->create(['name' => $host, 'service' => Services::SMTP, 'settings' => ['host' => $host, 'port' => '587', 'security' => 'tls', 'username' => 'ada@gmail.com', 'from' => 'ada@gmail.com'], 'secrets' => ['password' => 'x']]);
        $check = fn (string $host) => app(ConnectionCheck::class)->run($smtp($host));

        $this->assertSame(['ok' => true, 'message' => 'Works: connected and signed in. Nothing was sent.'], $check('smtp.gmail.com'));
        $this->assertStringContainsString("Gmail's is smtp.gmail.com", $check('gmail.com')['message']);
        $this->assertSame('wrong.example.com refused the user name or password.', $check('wrong.example.com')['message']);
        $this->assertSame(['smtp.gmail.com', 'gmail.com', 'wrong.example.com'], $tried->getArrayCopy());
    }

    public function test_emails_are_found_newest_first_and_one_answered_by_hand()
    {
        [$sent, $user] = [$this->sending(), User::factory()->create()];
        $imap = $this->imap($user);
        $smtp = Connection::factory()->for($user)->create(['name' => 'Out', 'service' => Services::SMTP, 'settings' => ['host' => 'smtp.example.com', 'port' => '587', 'security' => 'tls', 'from' => 'shop@example.com'], 'secrets' => ['password' => 'x']]);
        $this->mailbox->arrive('INBOX', 3, self::email('ada@example.com', 'CFA ethics questions'));
        $this->mailbox->arrive('INBOX', 4, self::email('bo@example.com', 'Lunch'));
        $this->mailbox->arrive('INBOX', 9, self::email('cy@example.com', 'More CFA_Ethics notes'));
        $nodes = [
            ['id' => 'start', 'key' => 'start', 'type' => 'trigger.manual', 'position' => ['x' => 0, 'y' => 0], 'config' => ['payload' => '{}']],
            $this->node('find', 'mail.find', ['connection' => $imap->ref_id, 'subject' => 'cfa', 'count' => 5]),
            $this->node('thanks', 'mail.send', ['connection' => $smtp->ref_id, 'to' => '{{ node("find").first.from.email }}', 'subject' => 'Re: {{ node("find").first.subject }}', 'body' => 'Thank you!', 'format' => 'text', 'in_reply_to' => '{{ node("find").first.message_id }}', 'unsure' => 'ask']),
        ];
        $workflow = Workflow::factory()->for($user)->steps($nodes, [
            ['id' => 'a', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'find'],
            ['id' => 'b', 'source' => 'find', 'sourceHandle' => 'out', 'target' => 'thanks'],
        ])->create();
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        $run = $run->fresh();
        $this->assertSame(RunStatus::Succeeded, $run->status, (string) json_encode($run->steps()->pluck('error')));
        $found = $this->step($run, 'find')->output;
        $this->assertSame([2, ['More CFA_Ethics notes', 'CFA ethics questions'], 9], [$found['count'], array_column($found['emails'], 'subject'), $found['first']['uid']]);
        // The server narrows by words and date alone; the subject is matched here, part of a word too
        $this->assertSame([[]], $this->mailbox->searched);
        $this->assertSame(['cy@example.com', 'Re: More CFA_Ethics notes', '<'.md5('cy@example.comMore CFA_Ethics notes').'@example.com>'], [$sent->emails[0]->getTo()[0]->getAddress(), $sent->emails[0]->getSubject(), $sent->emails[0]->getHeaders()->get('In-Reply-To')?->getBodyAsString()]);
    }

    private function sending(): AbstractTransport
    {
        $sent = new class extends AbstractTransport
        {
            /** @var list<Email> */
            public array $emails = [];

            protected function doSend(SentMessage $message): void
            {
                $original = $message->getOriginalMessage();
                $this->emails[] = $original instanceof Email ? $original : throw new \LogicException;
            }

            public function __toString(): string
            {
                return 'test://';
            }
        };
        $this->app->instance(SmtpTransports::class, new class($sent) extends SmtpTransports
        {
            public function __construct(private readonly AbstractTransport $sent) {}

            public function for(string $host, int $port, string $security, ?string $username, ?string $password): AbstractTransport
            {
                return $this->sent;
            }
        });

        return $sent;
    }

    public function test_a_reply_says_which_email_it_answers()
    {
        $sent = $this->sending();
        $user = User::factory()->create();
        $imap = $this->imap($user);
        $smtp = Connection::factory()->for($user)->create(['name' => 'Out', 'service' => Services::SMTP, 'settings' => ['host' => 'smtp.example.com', 'port' => '587', 'security' => 'tls', 'from' => 'shop@example.com'], 'secrets' => ['password' => 'x']]);
        $workflow = $this->listening($user, $this->node('mail', 'trigger.mail', ['connection' => $imap->ref_id]), [
            $this->node('reply', 'mail.send', ['connection' => $smtp->ref_id, 'to' => '{{ trigger.from.email }}', 'subject' => 'Re: {{ trigger.subject }}', 'body' => 'Thanks!', 'format' => 'text', 'in_reply_to' => '{{ trigger.message_id }}', 'unsure' => 'ask']),
        ]);
        MailPoll::once();
        $this->mailbox->arrive('INBOX', 1, self::email('ada@example.com', 'Order 42'));
        MailPoll::once();
        $this->work();

        $this->assertSame(RunStatus::Succeeded, $workflow->runs()->sole()->status);
        $headers = $sent->emails[0]->getHeaders();
        $id = '<'.md5('ada@example.comOrder 42').'@example.com>';
        $this->assertSame([$id, $id, 'Re: Order 42'], [$headers->get('In-Reply-To')?->getBodyAsString(), $headers->get('References')?->getBodyAsString(), $sent->emails[0]->getSubject()]);
    }
}

/**
 * A mailbox to read from: its folders' messages by UID, and what was done
 * to them.
 */
class FakeMailbox implements Mailbox
{
    public int $validity = 7;

    /** @var array<string, array<int, string>> */
    public array $folders = [];

    /** @var list<array{0: string, 1: int, 2: string, 3: bool}> */
    public array $flags = [];

    /** @var list<array{0: string, 1: int, 2: string}> */
    public array $moves = [];

    /** @var list<array{0: ?string, 1: ?string, 2: ?string}> */
    public array $signedInAs = [];

    public ?string $refuses = null;

    private string $open = 'INBOX';

    public function arrive(string $folder, int $uid, string $raw): void
    {
        $this->folders[$folder][$uid] = $raw;
    }

    public function open(string $folder): array
    {
        $this->open = $folder;

        return ['validity' => $this->validity, 'next' => max([0, ...array_keys($this->folders[$folder] ?? [])]) + 1];
    }

    public function after(int $uid): array
    {
        $uids = array_values(array_filter(array_keys($this->folders[$this->open] ?? []), fn (int $each) => $each > $uid));
        sort($uids);

        return $uids;
    }

    /** @var list<array<string, mixed>> */
    public array $searched = [];

    public function search(array $wanted): array
    {
        $this->searched[] = $wanted;

        return array_keys(array_filter($this->folders[$this->open] ?? [], function (string $raw) use ($wanted) {
            preg_match('/^From: (.*)$/mi', $raw, $from);
            preg_match('/^Subject: (.*)$/mi', $raw, $subject);

            return (! isset($wanted['from']) || str_contains(strtolower($from[1] ?? ''), strtolower($wanted['from'])))
                && (! isset($wanted['subject']) || str_contains(strtolower($subject[1] ?? ''), strtolower($wanted['subject'])))
                && (! isset($wanted['text']) || str_contains(strtolower($raw), strtolower($wanted['text'])));
        }));
    }

    public function heads(array $uids): array
    {
        return array_map(
            fn (string $raw) => (string) strstr($raw, "\r\n\r\n", true),
            array_intersect_key($this->folders[$this->open] ?? [], array_flip($uids)),
        );
    }

    public function size(int $uid): int
    {
        return strlen($this->folders[$this->open][$uid] ?? throw new ImapFailed('gone'));
    }

    public function message(int $uid, int $maxBytes): array
    {
        return ['raw' => $this->folders[$this->open][$uid] ?? throw new ImapFailed('gone'), 'whole' => true];
    }

    public function flag(int $uid, string $flag, bool $on): void
    {
        $this->flags[] = [$this->open, $uid, $flag, $on];
    }

    public function move(int $uid, string $folder): void
    {
        $this->moves[] = [$this->open, $uid, $folder];
    }

    public function close(): void {}
}
