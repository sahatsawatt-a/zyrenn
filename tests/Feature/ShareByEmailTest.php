<?php

namespace Tests\Feature;

use App\Models\Connection;
use App\Models\Drive\DriveFile;
use App\Models\Exercise\Exercise;
use App\Models\Note\Note;
use App\Models\Project;
use App\Models\User;
use App\Support\Connections\Services;
use App\Support\Outside\SmtpTransports;
use App\Support\Sharing\ShareByEmail;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\Mailer\Exception\TransportException;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mailer\Transport\AbstractTransport;
use Symfony\Component\Mime\Email;
use Tests\TestCase;

/**
 * Something shared sent by email from its share dialog: a Drive file (a
 * spreadsheet too) attached or by its link, a note or an exercise by its
 * link -- from the only mail server of the sender's, or the one they choose
 * when they have more; a project's own too, for its editors. A mail server
 * here stands in for every one.
 */
class ShareByEmailTest extends TestCase
{
    use RefreshDatabase;

    /** @var AbstractTransport&object{emails: list<Email>, fails: ?string} */
    private AbstractTransport $sent;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
        config(['services.workflows.public_url' => 'https://public.example.com']);

        $this->sent = new class extends AbstractTransport
        {
            /** @var list<Email> */
            public array $emails = [];

            public ?string $fails = null;

            protected function doSend(SentMessage $message): void
            {
                if ($this->fails !== null) {
                    throw new TransportException($this->fails);
                }

                $original = $message->getOriginalMessage();
                $this->emails[] = $original instanceof Email ? $original : throw new \LogicException;
            }

            public function __toString(): string
            {
                return 'test://';
            }
        };
        $this->app->instance(SmtpTransports::class, new class($this->sent) extends SmtpTransports
        {
            public function __construct(private readonly AbstractTransport $sent) {}

            public function for(string $host, int $port, string $security, ?string $username, ?string $password): AbstractTransport
            {
                return $this->sent;
            }
        });
    }

    private function smtp(User|Project $owner, string $name, string $from): Connection
    {
        $factory = Connection::factory();
        $factory = $owner instanceof Project ? $factory->forProject($owner) : $factory->for($owner);

        return $factory->create(['name' => $name, 'service' => Services::SMTP, 'settings' => ['host' => 'smtp.example.com', 'port' => '587', 'security' => 'tls', 'from' => $from, 'from_name' => $name], 'secrets' => ['password' => 'x']]);
    }

    /** @param  array<string, mixed>  $attributes */
    private function file(array $attributes): DriveFile
    {
        $file = DriveFile::factory()->create(['name' => 'Budget.xlsx', 'mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'ext' => 'xlsx', 'kind' => 'document', 'size' => 5, ...$attributes]);
        Storage::disk(DriveFile::DISK)->put($file->path, 'bytes');

        return $file;
    }

    public function test_with_one_mail_server_a_drive_file_goes_attached_from_it()
    {
        $user = User::factory()->create(['name' => 'Ada']);
        $smtp = $this->smtp($user, 'Work', 'ada@work.example.com');
        $file = $this->file(['user_id' => $user->id]);

        $this->actingAs($user)->getJson(route('drive.files.email.senders', $file))
            ->assertOk()
            ->assertJsonPath('senders', [['ref_id' => $smtp->ref_id, 'name' => 'Work', 'from' => 'ada@work.example.com', 'project' => false]])
            ->assertJsonPath('attach', true)
            ->assertJsonPath('subject', 'Ada shared “Budget.xlsx” with you');

        $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com, Cy <cy@example.com>', 'how' => 'attach', 'message' => 'For Monday'])
            ->assertOk()
            ->assertJsonPath('sent', ['bo@example.com', 'cy@example.com']);

        $email = $this->sent->emails[0];
        $this->assertSame('ada@work.example.com', $email->getFrom()[0]->getAddress());
        $this->assertSame('Ada shared “Budget.xlsx” with you', $email->getSubject());
        $this->assertSame(['Budget.xlsx'], array_map(fn ($part) => $part->getFilename(), $email->getAttachments()));
        $this->assertStringContainsString('For Monday', (string) $email->getTextBody());
        // Sent attached, nothing was shared
        $this->assertNull($file->fresh()->share_token);
    }

    public function test_a_subject_of_their_own_is_kept_on_one_line()
    {
        $user = User::factory()->create(['name' => 'Ada']);
        $this->smtp($user, 'Work', 'ada@work.example.com');
        $file = $this->file(['user_id' => $user->id]);

        $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach', 'subject' => "  Budget\n for Monday  "])
            ->assertOk();
        $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach', 'subject' => str_repeat('x', 201)])
            ->assertJsonValidationErrors('subject');

        $this->assertSame(['Budget for Monday'], array_map(fn (Email $email) => $email->getSubject(), $this->sent->emails));
    }

    public function test_with_more_than_one_they_choose_which_it_comes_from()
    {
        $user = User::factory()->create();
        $this->smtp($user, 'Home', 'me@home.example.com');
        $work = $this->smtp($user, 'Work', 'me@work.example.com');
        $file = $this->file(['user_id' => $user->id]);

        $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach'])
            ->assertJsonValidationErrors(['from' => 'Choose whom it is sent from.']);

        $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach', 'from' => $work->ref_id])
            ->assertOk()
            ->assertJsonPath('from', $work->ref_id);

        $this->assertSame('me@work.example.com', $this->sent->emails[0]->getFrom()[0]->getAddress());
    }

    public function test_by_its_link_a_file_not_shared_is_shared_for_as_long_as_asked()
    {
        $user = User::factory()->create();
        $this->smtp($user, 'Work', 'me@work.example.com');
        $file = $this->file(['user_id' => $user->id]);

        $shared = $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'link', 'for' => '30d'])
            ->assertOk()
            ->json('shared');

        $file->refresh();
        $this->assertNotNull($file->share_token);
        $this->assertEqualsWithDelta(now()->addDays(30)->getTimestamp(), $file->share_until?->getTimestamp(), 5);
        $this->assertSame($file->shared(), $shared);

        // At the public address, not the machine's own, and nothing attached
        $email = $this->sent->emails[0];
        $this->assertStringContainsString('https://public.example.com/shared/files/'.$file->share_token, (string) $email->getHtmlBody());
        $this->assertSame([], $email->getAttachments());
    }

    public function test_a_file_too_large_to_attach_goes_by_its_link()
    {
        $user = User::factory()->create();
        $this->smtp($user, 'Work', 'me@work.example.com');
        $file = $this->file(['user_id' => $user->id, 'size' => ShareByEmail::MOST_ATTACHED + 1]);

        $this->actingAs($user)->getJson(route('drive.files.email.senders', $file))->assertJsonPath('attach', false);
        $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach'])
            ->assertJsonValidationErrors('how');

        $this->assertSame([], $this->sent->emails);
    }

    public function test_a_project_s_editor_sends_from_their_own_or_the_project_s_and_a_viewer_cannot()
    {
        $owner = User::factory()->create();
        $editor = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->withMember($editor, Project::EDITOR)->withMember($viewer, Project::VIEWER)->create();
        $mine = $this->smtp($editor, 'Mine', 'ed@example.com');
        $theirs = $this->smtp($project, 'Team', 'team@example.com');
        $elsewhere = $this->smtp($owner, 'Owner’s', 'owner@example.com');
        $file = $this->file(['user_id' => null, 'project_id' => $project->id]);

        $senders = $this->actingAs($editor)->getJson(route('drive.files.email.senders', $file))->assertOk()->json('senders');
        $this->assertSame([[$mine->ref_id, false], [$theirs->ref_id, true]], array_map(fn ($one) => [$one['ref_id'], $one['project']], $senders));

        // Someone else's own mail server is not theirs to send from
        $this->actingAs($editor)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach', 'from' => $elsewhere->ref_id])
            ->assertJsonValidationErrors('from');
        $this->actingAs($editor)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach', 'from' => $theirs->ref_id])
            ->assertOk();
        $this->assertSame('team@example.com', $this->sent->emails[0]->getFrom()[0]->getAddress());

        $this->actingAs($viewer)->getJson(route('drive.files.email.senders', $file))->assertForbidden();
        $this->actingAs($viewer)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach'])->assertForbidden();
    }

    public function test_without_a_mail_server_nothing_is_sent()
    {
        $user = User::factory()->create();
        $file = $this->file(['user_id' => $user->id]);

        $this->actingAs($user)->getJson(route('drive.files.email.senders', $file))
            ->assertOk()
            ->assertJsonPath('senders', [])
            ->assertJsonPath('add_url', route('connections.index'));
        $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => 'bo@example.com', 'how' => 'attach'])
            ->assertJsonValidationErrors('from');
    }

    public function test_whom_it_goes_to_is_checked_and_the_mail_server_s_answer_is_said()
    {
        $user = User::factory()->create();
        $this->smtp($user, 'Work', 'me@work.example.com');
        $file = $this->file(['user_id' => $user->id]);
        $send = fn (string $to) => $this->actingAs($user)->postJson(route('drive.files.email.send', $file), ['to' => $to, 'how' => 'attach']);

        $send('bo@example.com, not an address')->assertJsonValidationErrors(['to' => '"not an address" is not an email address.']);
        $send(implode(',', array_map(fn ($n) => "p{$n}@example.com", range(1, ShareByEmail::MOST_TO + 1))))->assertJsonValidationErrors('to');

        $this->sent->fails = 'Expected response code "235" but got code "535", with message "535 5.7.8 Username and Password not accepted."';
        $send('bo@example.com')->assertJsonValidationErrors('from');
        $this->assertStringContainsString('Username and Password not accepted', $send('bo@example.com')->json('errors.from.0'));
    }

    public function test_a_note_goes_by_its_link_once_it_is_shared()
    {
        $user = User::factory()->create(['name' => 'Ada']);
        $this->smtp($user, 'Work', 'me@work.example.com');
        $note = Note::factory()->for($user)->create(['title' => 'Trip plan']);

        $this->actingAs($user)->postJson(route('notes.email.send', $note), ['to' => 'bo@example.com'])
            ->assertJsonValidationErrors(['to' => 'Share its link first.']);

        $this->actingAs($user)->postJson(route('notes.share.store', $note))->assertOk();
        $this->actingAs($user)->postJson(route('notes.email.send', $note), ['to' => 'bo@example.com'])->assertOk();

        $email = $this->sent->emails[0];
        $this->assertSame('Ada shared “Trip plan” with you', $email->getSubject());
        $this->assertStringContainsString((string) $note->fresh()->shareUrl(), (string) $email->getTextBody());
    }

    public function test_an_exercise_goes_by_its_link()
    {
        $user = User::factory()->create();
        $this->smtp($user, 'Work', 'me@work.example.com');
        $exercise = Exercise::factory()->for($user)->create(['title' => 'Week 1']);
        $this->actingAs($user)->postJson(route('exercises.share.store', $exercise))->assertOk();

        $this->actingAs($user)->getJson(route('exercises.email.senders', $exercise))->assertOk()->assertJsonCount(1, 'senders');
        $this->actingAs($user)->postJson(route('exercises.email.send', $exercise), ['to' => 'bo@example.com'])->assertOk();

        $this->assertStringContainsString((string) $exercise->fresh()->shareUrl(), (string) $this->sent->emails[0]->getHtmlBody());
    }
}
