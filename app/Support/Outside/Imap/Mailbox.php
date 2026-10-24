<?php

namespace App\Support\Outside\Imap;

/**
 * A mailbox signed in to, by IMAP: what a workflow reads mail from and
 * marks and moves it in. Messages are named by their UID, which stays a
 * message's own in its folder while the folder's UIDVALIDITY does.
 */
interface Mailbox
{
    /**
     * Open a folder, to read and change what is in it.
     *
     * @return array{validity: int, next: int}
     *
     * @throws ImapFailed
     */
    public function open(string $folder): array;

    /**
     * The UIDs of the open folder's messages after this one, oldest first.
     *
     * @return list<int>
     */
    public function after(int $uid): array;

    /**
     * The UIDs of the open folder's messages that match, oldest first: by
     * who sent it, words in its subject, words anywhere in it, and how long
     * ago it came (at most this many days).
     *
     * @param  array{from?: string, subject?: string, text?: string, days?: int}  $wanted
     * @return list<int>
     */
    public function search(array $wanted): array;

    /**
     * The heads of these messages -- who from, the subject, the date --
     * by UID: enough to choose among many without reading them all.
     *
     * @param  list<int>  $uids
     * @return array<int, string>
     */
    public function heads(array $uids): array;

    /** How many bytes a message is. */
    public function size(int $uid): int;

    /**
     * A message as it was sent -- or its head alone, for one larger than
     * $maxBytes. Read without marking it read.
     *
     * @return array{raw: string, whole: bool}
     */
    public function message(int $uid, int $maxBytes): array;

    /** Set or clear a flag: \Seen, \Flagged. */
    public function flag(int $uid, string $flag, bool $on): void;

    /** Move a message to another folder. */
    public function move(int $uid, string $folder): void;

    public function close(): void;
}
