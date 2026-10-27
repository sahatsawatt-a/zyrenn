<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Drive\PublicFiles;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\URL;
use Tests\TestCase;

/**
 * Large files kept off the public address, as an admin sets it: refused
 * there, opened as ever at the machine's own address, and a service's
 * signed link let through unless it counts too.
 */
class DrivePublicFilesTest extends TestCase
{
    use RefreshDatabase;

    private const PUBLIC = 'https://tunnel.example.test';

    protected function setUp(): void
    {
        parent::setUp();

        config(['services.workflows.public_url' => self::PUBLIC]);
    }

    private function file(User $user, int $kilobytes): DriveFile
    {
        return DriveFile::store(UploadedFile::fake()->create('film.mp4', $kilobytes, 'video/mp4'), $user);
    }

    public function test_a_large_file_is_kept_off_the_public_address_and_opens_at_home(): void
    {
        $user = User::factory()->create();
        $large = $this->file($user, 3 * 1024);
        $small = $this->file($user, 100);
        PublicFiles::set(['on' => true, 'most_mb' => 2, 'signed' => false, 'local' => 'http://192.168.1.3:8001']);

        $refused = $this->actingAs($user)->get(self::PUBLIC."/drive/files/{$large->ref_id}");
        $refused->assertStatus(413);
        $this->assertStringContainsString('http://192.168.1.3:8001', $refused->getContent());
        // A small one goes, and the large one at the machine's own address
        $this->actingAs($user)->get(self::PUBLIC."/drive/files/{$small->ref_id}")->assertOk();
        $this->actingAs($user)->get("http://localhost/drive/files/{$large->ref_id}")->assertOk();

        // A link given to a service still goes, until those count too
        $signed = URL::temporarySignedRoute('hooks.file', now()->addHour(), ['file' => $large], absolute: false);
        $this->get(self::PUBLIC.$signed)->assertOk();
        PublicFiles::set(['on' => true, 'most_mb' => 2, 'signed' => true, 'local' => '']);
        $this->get(self::PUBLIC.$signed)->assertStatus(413);
    }

    public function test_off_every_file_goes_as_before(): void
    {
        $user = User::factory()->create();
        $large = $this->file($user, 7 * 1024);
        PublicFiles::set(['on' => false, 'most_mb' => 5, 'signed' => false, 'local' => '']);

        $this->actingAs($user)->get(self::PUBLIC."/drive/files/{$large->ref_id}")->assertOk();
    }

    public function test_unset_it_is_on_over_5_mb(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user)->get(self::PUBLIC."/drive/files/{$this->file($user, 4 * 1024)->ref_id}")->assertOk();
        $this->actingAs($user)->get(self::PUBLIC."/drive/files/{$this->file($user, 6 * 1024)->ref_id}")->assertStatus(413);
    }

    public function test_only_an_admin_sets_it(): void
    {
        $settings = ['on' => true, 'most_mb' => 25, 'signed' => false, 'local' => 'http://192.168.1.3:8001'];

        $this->actingAs(User::factory()->create())->put('/admin/server/public-files', $settings)->assertForbidden();
        $this->actingAs(User::factory()->create(['is_admin' => true]))->put('/admin/server/public-files', $settings)->assertRedirect();

        $this->assertSame($settings, PublicFiles::settings());
    }
}
