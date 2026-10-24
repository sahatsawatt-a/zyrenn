<?php

namespace App\Support\Outside\Imap;

use App\Models\Connection;
use App\Support\Outside\RemoteDownload;
use App\Support\Outside\RemoteDownloadFailed;

/**
 * The mailboxes a workflow reads, by IMAP: only on a mail server on the
 * public internet, on IMAP's own ports, connected to at the address that
 * was checked, its certificate checked against its name, and never in the
 * clear. Bound in the container, so a test can stand in for every server.
 */
class ImapMailboxes
{
    /** 993 is TLS from the start; 143 must be raised to TLS (STARTTLS). */
    public const PORTS = [993, 143];

    /**
     * Signed in to an "Email (IMAP)" connection's mailbox.
     *
     * @throws ImapFailed
     */
    public function of(Connection $connection): Mailbox
    {
        return $this->open(
            (string) $connection->setting('host'),
            (int) ($connection->setting('port') ?: 993),
            (string) $connection->setting('username'),
            (string) $connection->secret('password'),
        );
    }

    /**
     * @throws ImapFailed
     */
    public function open(string $host, int $port, string $username, string $password): Mailbox
    {
        if (! in_array($port, self::PORTS, true)) {
            throw new ImapFailed('Mail is only read on port '.implode(' or ', self::PORTS).'.');
        }

        try {
            [, , $ip] = RemoteDownload::publicTarget("https://{$host}");
        } catch (RemoteDownloadFailed $e) {
            throw new ImapFailed($e->getMessage());
        }

        return ImapClient::connect($host, $ip, $port, $username, $password);
    }
}
