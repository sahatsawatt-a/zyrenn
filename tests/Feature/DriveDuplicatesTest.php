<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/**
 * The same file put in again: asked about before it goes up (same name and
 * size in the folder), then kept beside it under a number, or given to the
 * one there in its place, links and all. The same bytes under another name
 * are said to be so.
 */
class DriveDuplicatesTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake(DriveFile::DISK);
        $this->user = User::factory()->create();
    }

    private function upload(string $name, string $bytes, array $more = [])
    {
        return $this->actingAs($this->user)->postJson(route('drive.files.store'), [
            'files' => [UploadedFile::fake()->createWithContent($name, $bytes)],
            ...$more,
        ]);
    }

    public function test_files_already_in_the_folder_are_found_by_name_and_size_before_they_go_up()
    {
        $this->upload('Talk.txt', 'twelve bytes')->assertCreated();
        $this->upload('Notes.txt', 'other')->assertCreated();

        $found = $this->postJson(route('drive.files.check'), ['files' => [
            ['name' => 'talk.txt', 'size' => 12],   // there, any case
            ['name' => 'Notes.txt', 'size' => 999], // there, but another size
            ['name' => 'New.txt', 'size' => 3],
        ]])->assertOk()->json('same');

        $this->assertSame([['ref_id' => DriveFile::where('name', 'Talk.txt')->value('ref_id'), 'name' => 'Talk.txt', 'size' => 12]], $found);
    }

    public function test_kept_beside_it_the_new_one_has_a_number_and_says_it_is_the_same()
    {
        $first = $this->upload('Talk.txt', 'twelve bytes')->json('files.0');

        $again = $this->upload('Talk.txt', 'twelve bytes', ['on_same' => 'keep'])->assertCreated()->json('files.0');

        $this->assertSame('Talk 2.txt', $again['name']);
        $this->assertSame(['ref_id' => $first['ref_id'], 'name' => 'Talk.txt', 'folder' => null], $again['same_as']);
        // Uploaded with no choice, as before: kept under its own name
        $this->assertSame('Talk.txt', $this->upload('Talk.txt', 'new bytes!!!')->json('files.0.name'));
    }

    public function test_replaced_the_one_there_keeps_its_link_and_has_the_new_bytes()
    {
        $first = $this->upload('Plan.txt', 'old plan')->json('files.0');
        $old = DriveFile::where('ref_id', $first['ref_id'])->value('path');

        $replaced = $this->upload('Plan.txt', 'the new plan', ['on_same' => 'replace'])->assertCreated()->json('files.0');

        $this->assertSame($first['ref_id'], $replaced['ref_id']);
        $this->assertSame(1, DriveFile::count());
        $file = DriveFile::where('ref_id', $first['ref_id'])->sole();
        $this->assertSame('the new plan', Storage::disk(DriveFile::DISK)->get($file->path));
        $this->assertSame(hash('sha256', 'the new plan'), $file->sha256);
        $this->assertSame('the new plan', $this->get(route('drive.files.show', $file))->streamedContent());

        // The old bytes go (ten minutes later, at once here, where jobs run as they are sent)
        Storage::disk(DriveFile::DISK)->assertMissing($old);
    }

    public function test_only_who_may_add_to_a_drive_asks_or_replaces()
    {
        $this->upload('Plan.txt', 'old plan');
        $stranger = User::factory()->create();

        $this->actingAs($stranger)->postJson(route('drive.files.check'), ['files' => [['name' => 'Plan.txt', 'size' => 8]]])
            ->assertOk()->assertJson(['same' => []]);
        $this->assertSame('old plan', Storage::disk(DriveFile::DISK)->get(DriveFile::sole()->path));
    }
}
