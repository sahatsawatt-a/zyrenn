<?php

namespace Tests;

use App\Mcp\Servers\UserServer;
use App\Models\Browser\BrowserSuite;
use App\Models\Project;
use App\Models\User;
use App\Support\Outside\RemoteDownload;
use Closure;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\Fluent\AssertableJson;
use Laravel\Fortify\Features;
use Laravel\Mcp\Server\Tool;

abstract class TestCase extends BaseTestCase
{
    /**
     * Every test gets a throwaway `local` disk.
     *
     * The database is an in-memory SQLite, but the disk is not swapped out, so a
     * test that writes or deletes reaches the real storage/app/private. Deleting a
     * user is the dangerous one: the factory's first user takes id 1, and
     * User::deleted drops drive/{id} -- which wiped a developer's own Drive files.
     */
    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');

        // No test waits on DNS: a name out in the world is a public address at
        // once. One this machine answers for itself -- localhost, or a number
        // written as a host -- is still asked for, since that is what a fetch
        // from the server's own network has to be caught by.
        RemoteDownload::resolveUsing(fn (string $host) => $host === 'localhost' || ! str_contains($host, '.')
            ? gethostbynamel($host)
            : ['93.184.215.14']);
    }

    /**
     * Runs whatever is queued, to the end.
     *
     * A worker that finds nothing sleeps before it looks at --stop-when-empty,
     * three seconds unless told otherwise -- which was nine tenths of the whole
     * suite's time. A job that should come due later is moved to with travel().
     */
    /**
     * A check's steps without the ids each is given to follow it through edits
     * (BrowserSuite), for comparing them with what was written.
     *
     * @param  list<array<string, mixed>>  $steps
     * @return list<array<string, mixed>>
     */
    protected function withoutStepIds(array $steps): array
    {
        return array_map(fn (array $step) => array_diff_key($step, ['id' => true]), $steps);
    }

    /**
     * A suite of one browser check, "Logging in" (id "login"), kept by $owner.
     */
    protected function browserSuite(User|Project $owner, User $by, string $title = 'Shop'): BrowserSuite
    {
        $suite = (new BrowserSuite([
            'title' => $title,
            'checks' => [['id' => 'login', 'title' => 'Logging in', 'steps' => [
                ['do' => 'open', 'url' => 'https://shop.example.com'],
                ['do' => 'click', 'target' => 'Log in'],
            ]]],
        ]))->ownedBy($owner, $by);
        $suite->save();

        return $suite;
    }

    /**
     * The picture model (App\Support\Dino) turned on and faked: a picture
     * whose bytes are a key of `$looks` gets that vector, made unit length;
     * any other is one it cannot read.
     *
     * @param  array<string, list<float>>  $looks
     */
    protected function fakeDino(array $looks): void
    {
        config(['services.dino.url' => 'http://dino:3000']);

        Http::fake(['dino:3000/embed' => fn (Request $request) => Http::response([
            'model' => 'facebook/dinov2-base:cls+mean',
            'results' => array_map(function (string $b64) use ($looks) {
                $vector = $looks[base64_decode($b64)] ?? null;

                if ($vector === null) {
                    return ['error' => 'Not a picture this can read'];
                }

                $length = sqrt(array_sum(array_map(fn (float $x) => $x * $x, $vector)));

                return ['vector' => array_map(fn (float $x) => $x / $length, $vector)];
            }, $request['images']),
        ])]);
    }

    /**
     * Speech-to-text on, answering with these lines, one JSON each, as the
     * whisper service streams them (#76) -- or with what a closure gives, asked
     * afresh for each request (a streamed answer is read once).
     *
     * @param  list<array<string, mixed>>|Closure(): list<array<string, mixed>>  $lines
     */
    protected function fakeWhisper(array|Closure $lines): void
    {
        config(['services.whisper.url' => 'http://whisper:3000']);
        Http::fake(['whisper:3000/transcribe' => fn () => Http::response(
            implode("\n", array_map(json_encode(...), $lines instanceof Closure ? $lines() : $lines))."\n", 200, ['Content-Type' => 'application/x-ndjson'],
        )]);
    }

    /**
     * An MCP tool's answer, as the structured content it gave: asserted OK.
     *
     * @param  class-string<Tool>  $tool
     * @param  array<string, mixed>  $arguments
     * @return array<string, mixed>
     */
    protected function mcpAnswer(User $user, string $tool, array $arguments = []): array
    {
        $answer = [];

        UserServer::actingAs($user)->tool($tool, $arguments)->assertOk()
            ->assertStructuredContent(function (AssertableJson $json) use (&$answer) {
                $answer = $json->toArray();
                $json->etc();
            });

        return $answer;
    }

    protected function work(string $queues = 'default'): void
    {
        // The worker's own memory cap is for a worker; here it shares the
        // test run's, which a whole suite grows past it. `$queues` as the
        // worker's --queue: "media,default" for a job on the media worker's
        $this->artisan('queue:work', ['--stop-when-empty' => true, '--sleep' => 0, '--memory' => 4096, '--queue' => $queues])->assertSuccessful();
    }

    /**
     * A note's document without the ids its blocks are given (NoteBlocks), for
     * comparing it with what was written.
     *
     * @param  array<string, mixed>|null  $doc
     * @return array<string, mixed>|null
     */
    protected function withoutBlockIds(?array $doc): ?array
    {
        if ($doc === null) {
            return null;
        }

        unset($doc['attrs']['id']);

        if (($doc['attrs'] ?? null) === []) {
            unset($doc['attrs']);
        }

        foreach ($doc['content'] ?? [] as $at => $child) {
            if (is_array($child)) {
                $doc['content'][$at] = $this->withoutBlockIds($child);
            }
        }

        return $doc;
    }

    protected function skipUnlessFortifyHas(string $feature, ?string $message = null): void
    {
        if (! Features::enabled($feature)) {
            $this->markTestSkipped($message ?? "Fortify feature [{$feature}] is not enabled.");
        }
    }

    /** One box: its size, its kind, what it holds. */
    private static function box(string $kind, string $holds): string
    {
        return pack('N', 8 + strlen($holds)).$kind.$holds;
    }

    /** A track holding `$handler` ("vide", "soun") samples coded in `$codec`. */
    private static function track(string $handler, string $codec): string
    {
        $described = self::box('stsd', "\0\0\0\0".pack('N', 1).self::box($codec, str_repeat("\0", 8)));

        return self::box('trak', self::box('mdia',
            self::box('hdlr', "\0\0\0\0\0\0\0\0{$handler}".str_repeat("\0", 12))
            .self::box('minf', self::box('stbl', $described))));
    }

    /**
     * A QuickTime movie as a phone writes one: its sound track first, its
     * picture after, and the index after the picture's bytes.
     */
    protected static function movie(string $codec): string
    {
        return self::box('ftyp', 'qt  '."\0\0\0\0".'qt  ')
            .self::box('mdat', str_repeat("\xAB", 4096))
            .self::box('moov', self::track('soun', 'mp4a').self::track('vide', $codec));
    }
}
