<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Map\Place;
use App\Models\Map\PlaceList;
use App\Models\User;
use App\Support\Drive\Thumbnails;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia;
use Tests\TestCase;

/**
 * The Drive's grid and a note show a picture's small copy, made once, rather
 * than the photo itself: within 480 pixels or as wide as a note's page,
 * upright as the camera was held, and gone with the file. A small picture, a
 * GIF or an SVG is shown as it is. How large it is, is kept with it.
 */
class DriveThumbnailTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(DriveFile::DISK);
        Storage::fake('local');
        $this->user = User::factory()->create();
    }

    /** A JPEG of noise (so it is large), `$width` by `$height`, said to be held at `$orientation`. */
    private function photo(int $width, int $height, int $orientation = 1): string
    {
        $picture = imagecreatetruecolor($width, $height);
        mt_srand(7);

        for ($y = 0; $y < $height; $y += 2) {
            for ($x = 0; $x < $width; $x += 2) {
                imagefilledrectangle($picture, $x, $y, $x + 1, $y + 1, mt_rand(0, 0xFFFFFF));
            }
        }

        ob_start();
        imagejpeg($picture, null, 95);
        $jpeg = (string) ob_get_clean();

        // EXIF with one entry, Orientation (0x0112), big-endian TIFF
        $tiff = "MM\x00\x2A\x00\x00\x00\x08".pack('n', 1).pack('nnNn', 0x0112, 3, 1, $orientation)."\x00\x00".pack('N', 0);
        $exif = "Exif\x00\x00".$tiff;

        return "\xFF\xD8\xFF\xE1".pack('n', strlen($exif) + 2).$exif.substr($jpeg, 2);
    }

    private function file(string $name, string $mime, string $bytes): DriveFile
    {
        $path = 'drive/1/'.uniqid().'.'.pathinfo($name, PATHINFO_EXTENSION);
        Storage::disk(DriveFile::DISK)->put($path, $bytes);

        return DriveFile::factory()->for($this->user)->create([
            'name' => $name, 'kind' => 'image', 'mime' => $mime, 'path' => $path, 'size' => strlen($bytes),
        ]);
    }

    public function test_a_photo_is_shown_small_and_upright()
    {
        $bytes = $this->photo(1200, 800, orientation: 6);
        $held = $this->temp($bytes);
        $this->assertSame(6, Thumbnails::orientation($held));
        unlink($held);
        $file = $this->file('Beach.jpg', 'image/jpeg', $bytes);

        // Asked for first, it is the photo itself while its small copy is made
        // by a worker (here at once): a page's request never makes one
        $this->actingAs($this->user)->get(route('drive.files.thumb', $file))->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $small = $this->get(route('drive.files.thumb', $file));

        $small->assertOk()->assertHeader('Content-Type', 'image/webp');
        $size = getimagesizefromstring((string) file_get_contents($small->getFile()->getPathname()));
        // Held on its side: stood up, 800 by 1200 made 320 by 480
        $this->assertSame([320, 480], [$size[0], $size[1]]);
        $this->assertLessThan(strlen($bytes) / 4, $small->getFile()->getSize());

        // Made once, and gone with the file
        $this->assertCount(1, Storage::disk('local')->files('drive-thumbs'));
        $this->get(route('drive.files.thumb', $file))->assertOk();
        $this->assertCount(1, Storage::disk('local')->files('drive-thumbs'));
        DriveFile::withTrashed()->whereKey($file->id)->first()->forceDelete();
        $this->assertCount(0, Storage::disk('local')->files('drive-thumbs'));
    }

    public function test_a_small_picture_a_gif_and_an_svg_are_shown_as_they_are()
    {
        $tiny = imagecreatetruecolor(40, 30);
        ob_start();
        imagepng($tiny);
        $png = $this->file('Icon.png', 'image/png', (string) ob_get_clean());
        $gif = $this->file('Wave.gif', 'image/gif', str_repeat('G', 300 * 1024));
        $svg = $this->file('Logo.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>');

        $this->actingAs($this->user)->get(route('drive.files.thumb', $png))->assertOk()->assertHeader('Content-Type', 'image/png');
        $this->get(route('drive.files.thumb', $gif))->assertOk()->assertHeader('Content-Type', 'image/gif');
        $this->get(route('drive.files.thumb', $svg))->assertOk()->assertHeader('Content-Type', 'image/svg+xml');
        $this->assertCount(0, Storage::disk('local')->files('drive-thumbs'));
    }

    public function test_a_note_shows_a_picture_by_a_copy_as_wide_as_its_page()
    {
        $bytes = $this->photo(2000, 1000);
        $file = $this->file('Beach.jpg', 'image/jpeg', $bytes);
        $asked = route('drive.files.show', ['file' => $file, 'as' => 'page']);

        // The photo itself the first time, while the copy is made
        $this->actingAs($this->user)->get($asked)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $small = $this->get($asked)->assertOk()->assertHeader('Content-Type', 'image/webp');
        $size = getimagesizefromstring((string) file_get_contents($small->getFile()->getPathname()));
        $this->assertSame([1600, 800], [$size[0], $size[1]]);

        // Seen again, the browser keeps the one it has
        $this->get($asked, ['If-None-Match' => $small->headers->get('ETag')])->assertStatus(304);

        // Opened full size, edited or downloaded, it is the photo
        $this->get(route('drive.files.show', $file))->assertHeader('Content-Type', 'image/jpeg');
        $this->get($asked.'&download=1')->assertHeader('Content-Type', 'image/jpeg');

        // Only for who may see the photo
        $this->actingAs(User::factory()->create())->get($asked)->assertForbidden();
        $this->actingAs($this->user);

        // Its card in the Drive has a copy of its own, and both go with it
        $this->get(route('drive.files.thumb', $file));
        $this->assertCount(2, Storage::disk('local')->files('drive-thumbs'));
        DriveFile::withTrashed()->whereKey($file->id)->first()->forceDelete();
        $this->assertCount(0, Storage::disk('local')->files('drive-thumbs'));
    }

    public function test_a_place_on_the_map_shows_its_photo_by_a_tiny_copy_made_when_it_is_given()
    {
        $file = $this->file('Beach.jpg', 'image/jpeg', $this->photo(1600, 800));
        $place = Place::factory()->for(PlaceList::factory()->for($this->user), 'list')->create(['photo' => "/drive/files/{$file->ref_id}"]);

        // Made already: never the photo itself, hundreds of them on one map
        $small = $this->actingAs($this->user)->get(route('drive.files.show', ['file' => $file, 'as' => 'pin']))->assertOk()->assertHeader('Content-Type', 'image/webp');
        $size = getimagesizefromstring((string) file_get_contents($small->getFile()->getPathname()));
        $this->assertSame([264, 132], [$size[0], $size[1]]);

        // One too light for the Drive's cards to have a copy of still has one here
        // (well under it: how heavy the same JPEG is goes by the machine's GD)
        $light = $this->file('Light.jpg', 'image/jpeg', $this->photo(180, 180));
        $this->assertFalse(Thumbnails::wanted($light));
        $place->update(['photo' => "/drive/files/{$light->ref_id}"]);
        $this->assertNotNull(Thumbnails::kept($light, Thumbnails::PIN));
    }

    public function test_a_copy_no_smaller_than_the_picture_is_not_tried_again()
    {
        // Already a WebP, as small as it gets
        $picture = imagecreatefromstring($this->photo(700, 700));
        ob_start();
        imagewebp($picture, null, 30);
        $webp = (string) ob_get_clean();
        $this->assertGreaterThan(150 * 1024, strlen($webp));
        $file = $this->file('Noise.webp', 'image/webp', $webp);

        $this->assertTrue(Thumbnails::toMake($file, Thumbnails::PAGE));
        $this->assertNull(Thumbnails::make($file, Thumbnails::PAGE));
        $this->assertFalse(Thumbnails::toMake($file, Thumbnails::PAGE));
        $this->actingAs($this->user)->get(route('drive.files.show', ['file' => $file, 'as' => 'page']))->assertOk();
        $this->assertSame($webp, Storage::disk(DriveFile::DISK)->get($file->path));
    }

    public function test_a_picture_is_kept_with_how_large_it_is_shown()
    {
        // Held on its side: shown 800 by 1200
        $file = $this->file('Beach.jpg', 'image/jpeg', $this->photo(1200, 800, orientation: 6));
        $this->assertSame([800, 1200], [$file->width, $file->height]);

        // Other bytes, another size; what is no picture has none
        $path = 'drive/1/other.jpg';
        Storage::disk(DriveFile::DISK)->put($path, $this->photo(300, 200));
        $file->update(['path' => $path]);
        $this->assertSame([300, 200], [$file->width, $file->height]);
        $this->assertNull($this->file('Logo.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>')->width);

        // One from before it was kept is given it
        DriveFile::query()->whereKey($file->id)->toBase()->update(['width' => null, 'height' => null]);
        $this->artisan('drive:picture-sizes')->assertSuccessful();
        $this->assertSame([300, 200], [$file->refresh()->width, $file->height]);
    }

    public function test_a_note_is_told_how_large_its_own_pictures_are()
    {
        $mine = $this->file('Beach.jpg', 'image/jpeg', $this->photo(300, 200));
        $theirs = DriveFile::factory()->for(User::factory())->create(['kind' => 'image', 'mime' => 'image/jpeg', 'path' => $mine->path]);
        $shown = fn (DriveFile $file) => ['type' => 'image', 'attrs' => ['src' => $file->url(), 'size' => 'full']];
        $note = $this->user->notes()->create(['title' => 'Trip', 'content' => ['type' => 'doc', 'content' => [$shown($mine), $shown($theirs)]]]);

        // Not how large someone else's is, whose address was only written in
        $this->actingAs($this->user)->get(route('notes.show', $note))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('pictures', [$mine->ref_id => [300, 200]]));

        // Read by its public link too, and there by the same small copy
        $note->share(true);
        auth()->logout();
        $this->get(route('notes.public', $note->share_token))
            ->assertInertia(fn (AssertableInertia $page) => $page->where('pictures', [$mine->ref_id => [300, 200]]));
        $this->get(route('notes.public.file', ['token' => $note->share_token, 'file' => $mine, 'as' => 'page']))->assertOk();
    }

    public function test_only_those_who_may_see_it_get_its_thumbnail()
    {
        $file = $this->file('Beach.jpg', 'image/jpeg', $this->photo(1200, 800));

        $this->actingAs(User::factory()->create())->get(route('drive.files.thumb', $file))->assertForbidden();
    }

    private function temp(string $bytes): string
    {
        $path = tempnam(sys_get_temp_dir(), 'exif-');
        file_put_contents($path, $bytes);

        return $path;
    }
}
