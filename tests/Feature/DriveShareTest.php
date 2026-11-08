<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * A Drive file shared with anyone who has its link: for a day, a week, a
 * month or with no end; opened without signing in while it lasts, said to
 * have ended after, and gone once sharing stops.
 */
class DriveShareTest extends TestCase
{
    use RefreshDatabase;

    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
    }

    private function upload(User $user): DriveFile
    {
        $this->actingAs($user)
            ->postJson(route('drive.files.store'), ['files' => [UploadedFile::fake()->createWithContent('cat.png', base64_decode(self::PNG))]])
            ->assertCreated();

        return DriveFile::query()->latest('id')->firstOrFail();
    }

    public function test_shared_for_a_week_it_opens_without_signing_in_until_then()
    {
        $user = User::factory()->create();
        $file = $this->upload($user);

        $shared = $this->actingAs($user)->postJson(route('drive.files.share.store', $file), ['for' => '7d'])
            ->assertOk()
            ->json('shared');

        $this->assertStringContainsString('/shared/files/', $shared['url']);
        $this->assertEqualsWithDelta(now()->addDays(7)->getTimestamp(), strtotime($shared['until']), 5);
        $this->assertFalse($shared['ended']);

        // Opened by anyone with the link, and not for search engines to keep
        Auth::logout();
        $this->get($shared['url'])->assertOk()->assertHeader('X-Robots-Tag', 'noindex, nofollow');

        // A week and a day later: said to have ended
        $this->travel(8)->days();
        $this->get($shared['url'])->assertStatus(410);

        // Shared again for longer: the same link works again
        $this->actingAs($user)->postJson(route('drive.files.share.store', $file), ['for' => 'always'])
            ->assertOk()
            ->assertJsonPath('shared.url', $shared['url'])
            ->assertJsonPath('shared.until', null);
        Auth::logout();
        $this->get($shared['url'])->assertOk();
    }

    public function test_stopped_its_link_is_gone_and_a_new_one_is_made_next_time()
    {
        $user = User::factory()->create();
        $file = $this->upload($user);
        $first = $this->actingAs($user)->postJson(route('drive.files.share.store', $file), ['for' => '1d'])->json('shared.url');

        $this->actingAs($user)->deleteJson(route('drive.files.share.destroy', $file))->assertOk()->assertJsonPath('shared', null);
        Auth::logout();
        $this->get($first)->assertNotFound();

        $again = $this->actingAs($user)->postJson(route('drive.files.share.store', $file), ['for' => '30d'])->json('shared.url');
        $this->assertNotSame($first, $again);

        // Thrown away and brought back from the trash: its old link stays dead
        $file->fresh()->delete();
        DriveFile::withTrashed()->find($file->id)->restore();
        Auth::logout();
        $this->get($again)->assertNotFound();
        $this->assertNull($file->fresh()->share_token);
    }

    public function test_only_who_may_change_it_shares_it_and_its_card_says_so()
    {
        $user = User::factory()->create();
        $file = $this->upload($user);

        $this->actingAs(User::factory()->create())->postJson(route('drive.files.share.store', $file), ['for' => '7d'])->assertForbidden();
        $this->actingAs($user)->postJson(route('drive.files.share.store', $file), ['for' => 'forever'])->assertUnprocessable();

        $this->assertArrayNotHasKey('shared', $file->fresh()->card());
        $this->actingAs($user)->postJson(route('drive.files.share.store', $file), ['for' => '7d']);
        $this->assertSame(['url', 'until', 'ended'], array_keys($file->fresh()->card()['shared']));
    }
}
