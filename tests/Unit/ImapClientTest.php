<?php

namespace Tests\Unit;

use App\Support\Outside\Imap\ImapClient;
use App\Support\Outside\Imap\ImapFailed;
use PHPUnit\Framework\TestCase;

/**
 * IMAP as the client speaks it, to a server whose every answer is written
 * out ahead -- the client's commands are numbered z1, z2... in order, so
 * what it is answered can be -- and what the client said read back after.
 */
class ImapClientTest extends TestCase
{
    /** @var array{0: resource, 1: resource} */
    private array $pair;

    private function server(string $answers): mixed
    {
        $this->pair = stream_socket_pair(STREAM_PF_UNIX, STREAM_SOCK_STREAM, STREAM_IPPROTO_IP) ?: throw new \RuntimeException;
        fwrite($this->pair[1], str_replace("\n", "\r\n", $answers));

        return $this->pair[0];
    }

    private function said(): string
    {
        stream_set_blocking($this->pair[1], false);

        return str_replace("\r\n", "\n", (string) stream_get_contents($this->pair[1]));
    }

    public function test_it_signs_in_reads_new_mail_and_marks_and_moves_it()
    {
        $mail = "Subject: Hi\r\n\r\nHello!!!\r\n";
        $stream = $this->server(<<<'IMAP'
            * OK IMAP ready
            z1 OK LOGIN done
            * CAPABILITY IMAP4rev1 MOVE UIDPLUS
            z2 OK
            * 3 EXISTS
            * OK [UIDVALIDITY 77] ok
            * OK [UIDNEXT 12] ok
            z3 OK [READ-WRITE] SELECT done
            * SEARCH 9 10 11
            z4 OK
            * 2 FETCH (UID 10 RFC822.SIZE 25)
            z5 OK
            * 2 FETCH (UID 10 RFC822.SIZE 25)
            z6 OK
            * 2 FETCH (UID 10 BODY[] {25}

            IMAP);
        // The literal's own bytes, then the rest of its line, as a server sends them
        fwrite($this->pair[1], $mail.")\r\nz7 OK\r\nz8 OK\r\nz9 OK\r\n* BYE bye\r\nz10 OK\r\n");

        $client = ImapClient::over($stream, 'imap.example.com', 993, 'ada@example.com', 'pa"ss');

        $this->assertSame(['validity' => 77, 'next' => 12], $client->open('INBOX'));
        $this->assertSame([10, 11], $client->after(9));
        $this->assertSame(25, $client->size(10));
        $this->assertSame(['raw' => $mail, 'whole' => true], $client->message(10, 1000));
        $client->flag(10, '\\Seen', true);
        $client->move(10, 'Done');
        $client->close();

        $this->assertSame(implode("\n", [
            'z1 LOGIN "ada@example.com" "pa\\"ss"',
            'z2 CAPABILITY',
            'z3 SELECT "INBOX"',
            'z4 UID SEARCH UID 10:*',
            'z5 UID FETCH 10 (RFC822.SIZE)',
            'z6 UID FETCH 10 (RFC822.SIZE)',
            'z7 UID FETCH 10 (BODY.PEEK[])',
            'z8 UID STORE 10 +FLAGS.SILENT (\\Seen)',
            'z9 UID MOVE 10 "Done"',
            'z10 LOGOUT',
        ])."\n", $this->said());
    }

    public function test_a_password_beyond_ascii_goes_as_a_literal_and_a_folder_in_modified_utf7()
    {
        $stream = $this->server(<<<'IMAP'
            * OK ready
            + go ahead
            z1 OK
            * CAPABILITY IMAP4rev1
            z2 OK
            * OK [UIDVALIDITY 1] ok
            z3 OK
            * SEARCH
            z4 OK

            IMAP);

        $client = ImapClient::over($stream, 'imap.example.com', 993, 'ada', 'รหัส');

        // No UIDNEXT said: one past the newest there is
        $this->assertSame(['validity' => 1, 'next' => 1], $client->open('จดหมาย'));
        $said = $this->said();
        $this->assertStringContainsString('z1 LOGIN "ada" {12}'."\n".'รหัส'."\n", $said);
        $this->assertStringContainsString('z3 SELECT "&DggOFA4rDiEOMg4i-"', $said);
    }

    public function test_a_refusal_is_said_in_the_servers_words()
    {
        $stream = $this->server(<<<'IMAP'
            * OK ready
            z1 NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)

            IMAP);

        $this->expectException(ImapFailed::class);
        $this->expectExceptionMessage('Signing in, imap.example.com said: Invalid credentials (Failure)');

        ImapClient::over($stream, 'imap.example.com', 993, 'ada', 'wrong');
    }

    public function test_a_line_break_never_goes_into_a_command()
    {
        $stream = $this->server("* OK ready\n");

        $this->expectException(ImapFailed::class);

        ImapClient::over($stream, 'imap.example.com', 993, "ada\r\nz9 DELETE INBOX", 'x');
    }

    public function test_without_move_it_copies_marks_deleted_and_expunges_only_that_one()
    {
        $stream = $this->server(<<<'IMAP'
            * OK ready
            z1 OK
            * CAPABILITY IMAP4rev1 UIDPLUS
            z2 OK
            z3 OK
            z4 OK
            z5 OK

            IMAP);

        ImapClient::over($stream, 'imap.example.com', 993, 'a', 'b')->move(4, 'Archive');

        $this->assertStringContainsString("z3 UID COPY 4 \"Archive\"\nz4 UID STORE 4 +FLAGS.SILENT (\\Deleted)\nz5 UID EXPUNGE 4\n", $this->said());
    }

    public function test_gmail_saying_it_doesnt_know_the_address_is_said_as_what_to_do()
    {
        $stream = $this->server("* OK Gimap ready\nz1 NO [ALERT] Lookup failed 41be03b00d2f7 mb230371035a12\n");

        $this->expectException(ImapFailed::class);
        $this->expectExceptionMessage('Gmail doesn\'t know "ada@outlook.com": sign in with a Gmail (or Google Workspace) address.');

        ImapClient::over($stream, 'imap.gmail.com', 993, 'ada@outlook.com', 'x');
    }

    public function test_a_search_says_only_what_is_asked_and_words_beyond_ascii_go_as_literals()
    {
        $stream = $this->server(<<<'IMAP'
            * OK ready
            z1 OK
            * CAPABILITY IMAP4rev1
            z2 OK
            * SEARCH 12 7
            z3 OK
            + go ahead
            * SEARCH
            z4 OK

            IMAP);
        $client = ImapClient::over($stream, 'imap.example.com', 993, 'a', 'b');

        $this->assertSame([7, 12], $client->search(['from' => 'cfainstitute', 'subject' => 'CFA']));
        $this->assertSame([], $client->search(['subject' => 'สอบ']));
        $said = $this->said();
        $this->assertStringContainsString('z3 UID SEARCH FROM "cfainstitute" SUBJECT "CFA"'."\n", $said);
        $this->assertStringContainsString('z4 UID SEARCH CHARSET UTF-8 SUBJECT {9}'."\n".'สอบ'."\n", $said);
    }

    public function test_heads_are_read_many_at_once_by_uid()
    {
        $head = "From: Ada <ada@example.com>\r\nSubject: CFA_Ethics\r\n\r\n";
        $stream = $this->server("* OK ready\nz1 OK\n* CAPABILITY IMAP4rev1\nz2 OK\n* 4 FETCH (UID 12 BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {".strlen($head)."}\n");
        fwrite($this->pair[1], $head.")\r\nz3 OK\r\n");

        $client = ImapClient::over($stream, 'imap.example.com', 993, 'a', 'b');

        $this->assertSame([12 => $head], $client->heads([12, 7]));
        $this->assertStringContainsString('z3 UID FETCH 12,7 (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])', $this->said());
    }
}
