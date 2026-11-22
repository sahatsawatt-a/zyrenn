<?php

namespace App\Support\Sharing;

use App\Models\Connection;
use App\Models\Drive\DriveFile;
use App\Models\Owner;
use App\Models\Project;
use App\Models\User;
use App\Support\Connections\Services;
use App\Support\Outside\RemoteDownloadFailed;
use App\Support\Outside\SmtpTransports;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\Mailer\Exception\TransportExceptionInterface;
use Symfony\Component\Mime\Address;
use Symfony\Component\Mime\Email;

/**
 * Something shared sent to someone by email -- its link, or a Drive file
 * attached -- through a mail server of the sender's: their own "Email (SMTP)"
 * connections, and the project's when what is sent is a project's and they
 * may change what is in it. With one, it is the one; with more, they pick.
 */
final class ShareByEmail
{
    /** The most people one email goes to. */
    public const MOST_TO = 20;

    /** The largest file sent attached: most mail servers take 20–25 MB, written out as text. */
    public const MOST_ATTACHED = 15 * 1024 * 1024;

    /**
     * The mail servers `$user` may send something of `$owner`'s through.
     *
     * @return Collection<int, Connection>
     */
    public static function senders(User $user, Owner $owner): Collection
    {
        $mine = $user->connections()->where('service', Services::SMTP)->orderBy('name')->get();

        if (! $owner instanceof Project || ! Gate::forUser($user)->allows('contribute', $owner)) {
            return $mine;
        }

        return $mine->concat($owner->connections()->where('service', Services::SMTP)->orderBy('name')->get())->values();
    }

    /**
     * What the page is told of each: its name, whom it sends as, and whose it is.
     *
     * @return list<array{ref_id: string, name: string, from: string, project: bool}>
     */
    public static function described(User $user, Owner $owner): array
    {
        return array_values(self::senders($user, $owner)->map(fn (Connection $smtp) => [
            'ref_id' => $smtp->ref_id,
            'name' => $smtp->name,
            'from' => (string) $smtp->setting('from'),
            'project' => $smtp->project_id !== null,
        ])->all());
    }

    /**
     * The mail server asked for, or the only one when none was named.
     *
     * @throws ValidationException
     */
    public static function sender(User $user, Owner $owner, ?string $refId): Connection
    {
        $senders = self::senders($user, $owner);

        if ($senders->isEmpty()) {
            throw ValidationException::withMessages(['from' => 'Add an "Email (SMTP)" connection to send email from.']);
        }

        if (blank($refId) && $senders->count() === 1) {
            return $senders->first();
        }

        return $senders->firstWhere('ref_id', $refId)
            ?? throw ValidationException::withMessages(['from' => 'Choose whom it is sent from.']);
    }

    /**
     * "ada@example.com, Bo <bo@example.com>", or one on a line, as addresses.
     *
     * @return list<Address>
     *
     * @throws ValidationException
     */
    public static function addresses(string $given): array
    {
        $addresses = [];

        foreach (preg_split('/[,;\n]+/', $given) ?: [] as $part) {
            $part = trim($part);

            if ($part === '') {
                continue;
            }

            try {
                $address = Address::create($part);
            } catch (\Throwable) {
                throw ValidationException::withMessages(['to' => "\"{$part}\" is not an email address."]);
            }

            if (filter_var($address->getAddress(), FILTER_VALIDATE_EMAIL) === false) {
                throw ValidationException::withMessages(['to' => "\"{$part}\" is not an email address."]);
            }

            $addresses[strtolower($address->getAddress())] = $address;
        }

        if ($addresses === []) {
            throw ValidationException::withMessages(['to' => 'Say whom to send it to.']);
        }

        if (count($addresses) > self::MOST_TO) {
            throw ValidationException::withMessages(['to' => 'One email goes to at most '.self::MOST_TO.' people.']);
        }

        return array_values($addresses);
    }

    /**
     * Send it: `$what` is its name, `$link` where it opens (null when the
     * file goes attached), `$message` the sender's own words above, and
     * `$subject` theirs too -- left empty, "Ada shared “Budget.xlsx” with you".
     *
     * @param  list<Address>  $to
     * @return string the email's Message-ID
     *
     * @throws ValidationException when it could not go
     */
    public static function send(Connection $smtp, User $by, array $to, string $what, ?string $link, ?string $message, ?DriveFile $attached = null, ?string $subject = null): string
    {
        try {
            $from = SmtpTransports::sender($smtp);
        } catch (\InvalidArgumentException $e) {
            throw ValidationException::withMessages(['from' => $e->getMessage()]);
        }

        $message = trim((string) $message);
        $email = (new Email)->from($from)->to(...$to)->subject(self::subject($by, $what, $subject));

        if ($attached !== null) {
            $disk = Storage::disk(DriveFile::DISK);
            $size = (int) ($attached->size ?: ($disk->exists($attached->path) ? $disk->size($attached->path) : 0));

            if (! $disk->exists($attached->path)) {
                throw ValidationException::withMessages(['how' => 'Its file is not there to attach.']);
            }

            if ($size > self::MOST_ATTACHED) {
                throw ValidationException::withMessages(['how' => 'It is too large to attach (at most '.(self::MOST_ATTACHED / 1024 / 1024).' MB). Send its link instead.']);
            }

            $email->attachFromPath($disk->path($attached->path), str_replace(['/', '\\'], '-', $attached->name), $attached->mime ?? 'application/octet-stream');
        }

        $email->text(self::text($by, $what, $link, $message))->html(self::html($by, $what, $link, $message));

        $id = Str::uuid()->toString().'@share.zyrenn';
        $email->getHeaders()->addIdHeader('Message-ID', $id);

        try {
            app(SmtpTransports::class)->of($smtp)->send($email);
        } catch (RemoteDownloadFailed $e) {
            throw ValidationException::withMessages(['from' => $e->getMessage()]);
        } catch (TransportExceptionInterface $e) {
            throw ValidationException::withMessages(['from' => 'The mail server said: '.mb_strimwidth(trim($e->getMessage()), 0, 300, '…')]);
        }

        return $id;
    }

    /** What it is headed: as they wrote it, on one line, or said for them. */
    public static function subject(User $by, string $what, ?string $given = null): string
    {
        $given = trim((string) preg_replace('/\s+/u', ' ', (string) $given));

        return $given !== '' ? mb_substr($given, 0, 200) : "{$by->name} shared “{$what}” with you";
    }

    private static function text(User $by, string $what, ?string $link, string $message): string
    {
        return implode("\n\n", array_filter([
            $message,
            $link === null ? "{$by->name} sent you “{$what}”: it is attached." : "{$by->name} shared “{$what}” with you.\nOpen it: {$link}",
        ]));
    }

    private static function html(User $by, string $what, ?string $link, string $message): string
    {
        $e = fn (string $text) => htmlspecialchars($text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $who = $e($by->name);
        $name = $e($what);

        $words = $message === '' ? '' : '<p style="margin:0 0 16px;white-space:pre-line">'.$e($message).'</p>';
        $about = $link === null
            ? "<p style=\"margin:0\">{$who} sent you <strong>{$name}</strong>: it is attached.</p>"
            : "<p style=\"margin:0 0 16px\">{$who} shared <strong>{$name}</strong> with you.</p>"
                .'<p style="margin:0"><a href="'.$e($link).'" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#18181b;color:#ffffff;text-decoration:none">Open it</a></p>'
                .'<p style="margin:12px 0 0;font-size:12px;color:#71717a;word-break:break-all">'.$e($link).'</p>';

        return '<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:14px;line-height:1.5;color:#18181b">'.$words.$about.'</div>';
    }
}
