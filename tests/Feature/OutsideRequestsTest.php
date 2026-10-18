<?php

namespace Tests\Feature;

use App\Support\Outside\RemoteDownload;
use App\Support\Outside\RemoteDownloadFailed;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Sleep;
use Tests\TestCase;

/**
 * What the app says of itself when it fetches from the outside: who it is,
 * where it lives and who to write to -- as Wikimedia, for one, asks before it
 * gives a file -- and a site asking for fewer requests waited out once.
 */
class OutsideRequestsTest extends TestCase
{
    private const FILE = 'https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg';

    protected function setUp(): void
    {
        parent::setUp();

        config(['app.name' => 'ZyrenN', 'app.url' => 'https://zyrenn.example.com', 'app.contact' => 'admin@zyrenn.example.com']);
        Sleep::fake();
    }

    public function test_every_fetch_says_who_is_asking_and_how_to_reach_them()
    {
        Http::fake([self::FILE => Http::response('jpeg bytes', 200, ['Content-Type' => 'image/jpeg'])]);

        RemoteDownload::start(self::FILE);

        $this->assertSame('ZyrenN/1.0 (https://zyrenn.example.com; admin@zyrenn.example.com)', RemoteDownload::userAgent());
        Http::assertSent(fn (Request $request) => $request->header('User-Agent') === [RemoteDownload::userAgent()]);
    }

    public function test_with_no_contact_set_the_mail_sender_is_the_contact()
    {
        config(['app.contact' => null, 'mail.from.address' => 'hello@zyrenn.example.com']);

        $this->assertSame('ZyrenN/1.0 (https://zyrenn.example.com; hello@zyrenn.example.com)', RemoteDownload::userAgent());
    }

    public function test_a_site_asking_for_fewer_requests_is_waited_out_once()
    {
        Http::fake([self::FILE => Http::sequence()
            ->push('', 429, ['Retry-After' => '2'])
            ->push('jpeg bytes', 200, ['Content-Type' => 'image/jpeg'])]);

        [$response] = RemoteDownload::start(self::FILE);

        $this->assertSame(200, $response->status());
        Http::assertSentCount(2);
        Sleep::assertSequence([Sleep::for(2)->seconds()]);
    }

    public function test_the_wait_is_kept_short_and_a_second_refusal_is_said_plainly()
    {
        Http::fake([self::FILE => Http::sequence()
            ->push('', 429, ['Retry-After' => '3600'])
            ->push('', 429)]);

        try {
            RemoteDownload::start(self::FILE);
            $this->fail('A second 429 should not be taken as the file.');
        } catch (RemoteDownloadFailed $failed) {
            $this->assertStringContainsString('upload.wikimedia.org answered 429', $failed->getMessage());
        }

        Http::assertSentCount(2);
        Sleep::assertSequence([Sleep::for(RemoteDownload::MOST_RETRY_WAIT)->seconds()]);
    }

    public function test_any_other_answer_is_not_retried()
    {
        Http::fake([self::FILE => Http::response('', 503)]);

        $this->expectException(RemoteDownloadFailed::class);

        try {
            RemoteDownload::start(self::FILE);
        } finally {
            Http::assertSentCount(1);
            Sleep::assertNeverSlept();
        }
    }
}
