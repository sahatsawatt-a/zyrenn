<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Drive\PictureVector;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * "Find similar" in the Drive (#75): each picture is given a vector by the
 * picture model as it comes in, and a picture's look-alikes are the same
 * Drive's pictures nearest it, most alike first. The model is faked.
 */
class DrivePictureLooksTest extends TestCase
{
    use RefreshDatabase;

    private const LOOKS = [
        'cat' => [1.0, 0.0, 0.0],
        'cat resized' => [1.0, 0.1, 0.0],
        'another cat' => [1.0, 1.0, 0.0],
        'car' => [0.0, 0.0, 1.0],
    ];

    /** A picture in `$owner`'s Drive whose bytes are `$looks`, looked at once it is in. */
    private function picture(User|Project $owner, string $looks, array $attributes = []): DriveFile
    {
        $path = 'drive/test/'.md5($looks.microtime()).'.png';
        Storage::disk(DriveFile::DISK)->put($path, $looks);
        $factory = DriveFile::factory();
        $factory = $owner instanceof Project ? $factory->state(['user_id' => null, 'project_id' => $owner->id]) : $factory->for($owner);

        return $factory->create(['name' => "{$looks}.png", 'path' => $path, ...$attributes]);
    }

    public function test_a_picture_put_in_the_drive_is_given_its_vector()
    {
        $this->fakeDino(self::LOOKS);
        $user = User::factory()->create();
        $cat = $this->picture($user, 'cat');
        $this->picture($user, 'car', ['kind' => 'pdf', 'mime' => 'application/pdf']);
        $this->picture($user, 'cat', ['mime' => 'image/svg+xml']);

        $this->work();

        $vector = PictureVector::query()->sole();
        $this->assertSame([$cat->id, 'facebook/dinov2-base:cls+mean'], [$vector->drive_file_id, $vector->model]);
        $this->assertEqualsWithDelta([1.0, 0.0, 0.0], $vector->numbers(), 1e-6);
        // Only the picture was sent: not the PDF, nor the SVG
        Http::assertSentCount(1);
    }

    public function test_nothing_is_looked_at_on_a_machine_without_the_model()
    {
        Http::fake();
        $user = User::factory()->create();
        $cat = $this->picture($user, 'cat');

        $this->work();

        $this->assertSame(0, PictureVector::query()->count());
        Http::assertNothingSent();
        $this->actingAs($user)->get(route('drive.index', ['similar' => $cat->ref_id]))
            ->assertInertia(fn (Assert $page) => $page->where('findSimilar', false)->where('similar', null));
    }

    public function test_a_pictures_look_alikes_are_its_drives_most_alike_first()
    {
        $this->fakeDino(self::LOOKS);
        $user = User::factory()->create();
        $cat = $this->picture($user, 'cat');
        $this->picture($user, 'another cat');
        $this->picture($user, 'cat resized');
        $this->picture($user, 'car');
        // The same picture in someone else's Drive, and a project's
        $this->picture(User::factory()->create(), 'cat');
        $this->picture(Project::factory()->withMember($user, Project::OWNER)->create(), 'cat');
        $this->work();

        $this->actingAs($user)->get(route('drive.index', ['similar' => $cat->ref_id]))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('findSimilar', true)
                ->where('similar.file.ref_id', $cat->ref_id)
                ->where('similar.problem', null)
                ->where('folders', [])
                ->where('files.0.name', 'cat resized.png')
                ->where('files.0.same', true)
                ->where('files.0.alike', fn (float $alike) => $alike > 0.99)
                ->where('files.1.name', 'another cat.png')
                ->where('files.1.same', false)
                // The car looks nothing like it
                ->count('files', 2));
    }

    public function test_a_picture_not_yet_looked_at_is_looked_at_when_asked_and_another_drives_is_not_found()
    {
        $user = User::factory()->create();
        $cat = $this->picture($user, 'cat');
        $theirs = $this->picture(User::factory()->create(), 'cat');
        // Put in before the model was there
        $this->fakeDino(self::LOOKS);

        $this->actingAs($user)->get(route('drive.index', ['similar' => $cat->ref_id]))
            ->assertInertia(fn (Assert $page) => $page->where('similar.file.ref_id', $cat->ref_id)->count('files', 0));
        $this->assertNotNull($cat->pictureVector()->first());

        $this->actingAs($user)->get(route('drive.index', ['similar' => $theirs->ref_id]))->assertNotFound();
    }

    public function test_the_page_says_so_when_the_model_is_down()
    {
        $user = User::factory()->create();
        $cat = $this->picture($user, 'cat');
        config(['services.dino.url' => 'http://dino:3000']);
        Http::fake(['dino:3000/*' => Http::response('down', 502)]);

        $this->actingAs($user)->get(route('drive.index', ['similar' => $cat->ref_id]))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('similar.problem', fn (string $problem) => str_contains($problem, 'isn’t answering'))
                ->count('files', 0));
    }

    public function test_the_command_looks_at_pictures_put_in_before()
    {
        $user = User::factory()->create();
        $this->picture($user, 'cat');
        $this->picture($user, 'car');
        $this->picture($user, 'not a picture at all');
        $this->fakeDino(self::LOOKS);

        $this->artisan('drive:picture-vectors')->expectsOutputToContain('2 of 3 pictures given a vector')->assertSuccessful();
        // Those that have one are left alone
        $this->artisan('drive:picture-vectors')->expectsOutputToContain('0 of 1 pictures')->assertSuccessful();
    }
}
