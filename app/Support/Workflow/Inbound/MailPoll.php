<?php

namespace App\Support\Workflow\Inbound;

use App\Models\Connection;
use App\Models\Workflow\WorkflowListener;
use App\Support\Connections\Services;
use App\Support\Outside\Imap\ImapFailed;
use App\Support\Outside\Imap\ImapMailboxes;
use App\Support\Outside\Imap\Mailbox;
use App\Support\Workflow\Ingest;
use App\Support\Workflow\Listeners;
use Illuminate\Support\Collection;
use Throwable;

/**
 * The mailboxes workflows wait on, asked for what came, once a minute: each
 * "Email (IMAP)" connection a switched-on "An email comes in" listens to,
 * signed in to once, each folder they watch opened in turn. What was taken
 * is kept on the connection -- the folder's UIDVALIDITY and the last UID --
 * so each message starts its runs once, in order, across restarts. A folder
 * first watched, or renumbered by its server, starts from now: the mail
 * already there is not run over.
 */
final class MailPoll
{
    /** Messages taken from one folder in one go: the rest wait for the next. */
    public const MOST = 25;

    /** A message larger than this is read by its head alone. */
    public const MOST_BYTES = 25 * 1024 * 1024;

    /**
     * Ask every mailbox something listens to.
     *
     * @return int how many messages came
     */
    public static function once(): int
    {
        $listening = Listeners::forKind('mail')->groupBy('key');
        $came = 0;

        foreach (Connection::where('service', Services::IMAP)->whereIn('ref_id', $listening->keys())->get() as $connection) {
            try {
                $came += self::ask($connection, $listening[$connection->ref_id]);
            } catch (ImapFailed $e) {
                // Said where it is set up, rather than as an error each minute
                self::said($connection, $e->getMessage());
            } catch (Throwable $e) {
                report($e);
            }
        }

        return $came;
    }

    /**
     * @param  Collection<int, WorkflowListener>  $listeners
     */
    private static function ask(Connection $connection, Collection $listeners): int
    {
        $mailbox = app(ImapMailboxes::class)->of($connection);
        $came = 0;

        try {
            $folders = $listeners->map(fn (WorkflowListener $listener) => self::folderOf($listener->settings))->unique();

            foreach ($folders as $folder) {
                $came += self::folder($connection, $mailbox, $folder, $listeners);
            }
        } finally {
            $mailbox->close();
        }

        self::said($connection, null);

        return $came;
    }

    /**
     * @param  Collection<int, WorkflowListener>  $listeners
     */
    private static function folder(Connection $connection, Mailbox $mailbox, string $folder, Collection $listeners): int
    {
        $box = $mailbox->open($folder);
        $kept = self::seen($connection)[$folder] ?? null;

        // First watched, or its numbers started again: from here on
        if ($kept === null || $kept['validity'] !== $box['validity']) {
            self::keep($connection, $folder, $box['validity'], $box['next'] - 1);

            return 0;
        }

        $last = (int) $kept['uid'];
        $came = 0;

        foreach (array_slice($mailbox->after($last), 0, self::MOST) as $uid) {
            $size = $mailbox->size($uid);
            $got = $mailbox->message($uid, self::MOST_BYTES);
            $envelope = MailMessage::envelope($got['raw'], $got['whole'], $folder, $box['validity'], $uid, $size);
            $taking = $listeners->filter(fn (WorkflowListener $listener) => self::wants($listener->settings, $envelope))->values();

            Ingest::fire("mail:{$connection->ref_id}", $envelope['id'], $envelope, $taking);

            // Read, when a workflow that took it says so
            if ($taking->contains(fn (WorkflowListener $listener) => ($listener->settings['mark'] ?? 'leave') === 'read')) {
                $mailbox->flag($uid, '\\Seen', true);
            }

            // Kept as each is taken: a failure part way leaves the rest for next time
            self::keep($connection, $folder, $box['validity'], $uid);
            $came++;
        }

        return $came;
    }

    /**
     * Whether a trigger's own settings take this message: its folder, and
     * who it is from and what it says it is about, when they are given.
     *
     * @param  array<string, mixed>  $settings
     * @param  array<string, mixed>  $envelope
     */
    public static function wants(array $settings, array $envelope): bool
    {
        if (strcasecmp(self::folderOf($settings), (string) $envelope['folder']) !== 0) {
            return false;
        }

        $from = trim((string) ($settings['from'] ?? ''));
        $sender = $envelope['from']['email'] ?? '';

        if ($from !== '' && ! collect(preg_split('/\s*,\s*/', strtolower($from)) ?: [])
            ->filter()
            // An address, or all of a domain as "@example.com"
            ->contains(fn (string $one) => str_starts_with($one, '@') ? str_ends_with($sender, $one) : $sender === $one)) {
            return false;
        }

        $about = trim((string) ($settings['subject'] ?? ''));

        return $about === '' || mb_stripos((string) $envelope['subject'], $about) !== false;
    }

    /**
     * @param  array<string, mixed>  $settings
     */
    private static function folderOf(array $settings): string
    {
        $folder = trim((string) ($settings['folder'] ?? ''));

        return $folder === '' || strcasecmp($folder, 'INBOX') === 0 ? 'INBOX' : $folder;
    }

    /**
     * Where each folder was read to: its UIDVALIDITY and the last UID taken,
     * kept on the connection as JSON, as its settings are kept as words.
     *
     * @return array<string, array{validity: int, uid: int}>
     */
    public static function seen(Connection $connection): array
    {
        $seen = json_decode((string) $connection->setting('seen'), true);

        return is_array($seen) ? $seen : [];
    }

    private static function keep(Connection $connection, string $folder, int $validity, int $uid): void
    {
        $seen = self::seen($connection);
        $seen[$folder] = ['validity' => $validity, 'uid' => $uid];
        $connection->settings = [...($connection->settings ?? []), 'seen' => (string) json_encode($seen)];
        $connection->save();
    }

    /** What went wrong with it last, for its page; null once it works again. */
    private static function said(Connection $connection, ?string $problem): void
    {
        if (($connection->setting('problem') ?? null) === $problem) {
            return;
        }

        $settings = $connection->settings ?? [];

        if ($problem === null) {
            unset($settings['problem']);
        } else {
            $settings['problem'] = $problem;
        }

        $connection->settings = $settings;
        $connection->save();
    }
}
