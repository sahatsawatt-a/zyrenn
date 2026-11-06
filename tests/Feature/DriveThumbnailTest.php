<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\User;
use App\Support\Drive\Thumbnails;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * The Drive's grid shows a picture's small copy, made once, rather than the
 * photo itself: within 480 pixels, upright as the camera was held, and gone
 * with the file. A small picture, a GIF or an SVG is shown as it is.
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
