<?php

namespace Tests\Feature;

use App\Http\Controllers\Drive\PhotoEditController;
use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class DriveTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
    }

    /**
     * A real 1x1 PNG, so it passes mime sniffing without the GD extension.
     */
    private static function png(string $name = 'cat.png'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent(
            $name,
            base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
        );
    }

    /**
     * The start of an MP4 -- its "ftyp" box, which is what sniffing reads. A
     * fake file guesses its type from the name instead, and guesses
     * application/mp4, so it is told what sniffing would have said.
     */
    private static function mp4(string $name = 'clip.mp4'): UploadedFile
    {
        return UploadedFile::fake()->createWithContent(
            $name,
            "\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom".str_repeat("\x00", 1000),
        )->mimeType('video/mp4');
    }

    private function upload(User $user, UploadedFile $file, ?DriveFolder $folder = null): DriveFile
    {
        $this->actingAs($user)
            ->postJson(route('drive.files.store'), ['files' => [$file], 'folder' => $folder?->ref_id])
            ->assertCreated();

        return DriveFile::query()->latest('id')->firstOrFail();
    }

    public function test_guests_are_redirected_to_the_login_page()
    {
        $this->get(route('drive.index'))->assertRedirect(route('login'));
    }

    public function test_index_lists_only_the_users_own_items_in_the_open_folder()
    {
        $user = User::factory()->create();
        $folder = DriveFolder::factory()->for($user)->create(['name' => 'Work']);
        DriveFolder::factory()->for($user)->create(['parent_id' => $folder->id]);
        DriveFile::factory()->for($user)->create(['name' => 'top.png']);
        DriveFile::factory()->for($user)->create(['folder_id' => $folder->id]);
        DriveFile::factory()->create();

        $this->actingAs($user)
            ->get(route('drive.index'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('drive/Index')
                ->where('folder', null)
                ->has('folders', 1)
                ->where('folders.0.name', 'Work')
                ->has('files', 1)
                ->where('files.0.name', 'top.png')
                ->missing('files.0.id')
                ->has('allFolders', 2)
            );

        $this->get(route('drive.index', ['folder' => $folder->ref_id]))
            ->assertInertia(fn (Assert $page) => $page
                ->where('folder.ref_id', $folder->ref_id)
                ->where('breadcrumbs.0.name', 'Work')
                ->has('folders', 1)
                ->has('files', 1)
            );
    }

    public function test_the_drive_says_how_much_it_holds_and_how_much_waits_in_the_trash()
    {
        $user = User::factory()->create();
        $folder = DriveFolder::factory()->for($user)->create(['name' => 'Work']);
        DriveFile::factory()->for($user)->create(['size' => 1_500_000]);
        DriveFile::factory()->for($user)->create(['size' => 500_000, 'folder_id' => $folder->id]);
        DriveFile::factory()->for($user)->create(['size' => 250_000])->delete();
        // Someone else's files count for them, not here
        DriveFile::factory()->create(['size' => 9_000_000]);

        $this->actingAs($user)
            ->get(route('drive.index'))
            ->assertInertia(fn (Assert $page) => $page
                ->where('usage.bytes', 2_000_000)
                ->where('usage.files', 2)
                ->where('usage.trash', 250_000)
            );
    }

    public function test_another_users_folder_cannot_be_opened()
    {
        $folder = DriveFolder::factory()->create();

        $this->actingAs(User::factory()->create())
            ->get(route('drive.index', ['folder' => $folder->ref_id]))
            ->assertNotFound();
    }

    public function test_uploads_are_stored_privately_and_described()
    {
        $user = User::factory()->create();
        $folder = DriveFolder::factory()->for($user)->create();

        $response = $this->actingAs($user)
            ->postJson(route('drive.files.store'), ['files' => [self::png()], 'folder' => $folder->ref_id])
            ->assertCreated()
            ->assertJsonPath('files.0.name', 'cat.png')
            ->assertJsonPath('files.0.kind', 'image')
            ->assertJsonPath('files.0.is_image', true);

        $file = DriveFile::query()->where('ref_id', $response->json('files.0.ref_id'))->firstOrFail();

        $this->assertSame($user->id, $file->user_id);
        $this->assertSame($folder->id, $file->folder_id);
        $this->assertSame('/drive/files/'.$file->ref_id, $response->json('files.0.url'));
        Storage::disk(DriveFile::DISK)->assertExists($file->path);
    }

    public function test_any_size_is_taken_on_the_machines_own_network_and_the_public_address_is_held_to_its_cap()
    {
        config(['services.workflows.public_url' => 'https://tunnel.example.com']);
        $user = User::factory()->create();
        $large = fn () => UploadedFile::fake()->create('film.mp4', DriveFile::MAX_KB + 1024, 'video/mp4');

        $this->actingAs($user)->postJson('https://tunnel.example.com/drive/files', ['files' => [$large()]])
            ->assertUnprocessable()->assertJsonValidationErrors('files.0');
        $this->actingAs($user)->postJson('http://localhost/drive/files', ['files' => [$large()]])->assertCreated();

        $this->assertSame(1, DriveFile::count());
    }

    public function test_uploading_into_another_users_folder_is_rejected()
    {
        $folder = DriveFolder::factory()->create();

        $this->actingAs(User::factory()->create())
            ->postJson(route('drive.files.store'), ['files' => [self::png()], 'folder' => $folder->ref_id])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('folder');
    }

    public function test_files_are_served_only_to_their_owner()
    {
        $user = User::factory()->create();
        $file = $this->upload($user, self::png());

        $this->get(route('drive.files.show', $file))
            ->assertOk()
            ->assertHeader('Content-Type', 'image/png')
            ->assertHeader('X-Content-Type-Options', 'nosniff');

        $this->actingAs(User::factory()->create())
            ->get(route('drive.files.show', $file))
            ->assertForbidden();
    }

    public function test_images_display_inline_and_other_files_download()
    {
        $user = User::factory()->create();
        $image = $this->upload($user, self::png());
        $page = $this->upload($user, UploadedFile::fake()->createWithContent('page.html', '<script>alert(1)</script>'));

        $this->assertStringStartsWith('inline', $this->get(route('drive.files.show', $image))->headers->get('Content-Disposition'));
        $this->assertStringStartsWith('attachment', $this->get(route('drive.files.show', $page))->headers->get('Content-Disposition'));
        $this->assertStringStartsWith('attachment', $this->get(route('drive.files.show', [$image, 'download' => 1]))->headers->get('Content-Disposition'));
    }

    public function test_videos_play_in_place_and_can_be_fetched_a_range_at_a_time()
    {
        $user = User::factory()->create();
        $video = $this->upload($user, self::mp4());

        $this->assertSame('video', $video->kind);
        $this->assertTrue($video->isVideo());

        $this->actingAs($user)
            ->getJson(route('drive.pick', ['kind' => 'video']))
            ->assertJsonCount(1, 'files')
            ->assertJsonPath('files.0.is_video', true);

        $whole = $this->get(route('drive.files.show', $video));
        $whole->assertOk()->assertHeader('Content-Type', 'video/mp4')->assertHeader('Accept-Ranges', 'bytes');
        $this->assertStringStartsWith('inline', $whole->headers->get('Content-Disposition'));

        // A <video> seeks by asking for the bytes it jumps to
        $part = $this->get(route('drive.files.show', $video), ['Range' => 'bytes=4-11']);
        $part->assertStatus(206)->assertHeader('Content-Range', 'bytes 4-11/1024');
        $this->assertSame('ftypmp42', $part->streamedContent());
    }

    public function test_3d_models_are_their_own_kind_and_are_picked_on_their_own()
    {
        $user = User::factory()->create();
        // An ASCII STL sniffs as text, a 3MF as a zip: the name says what they are
        $stl = $this->upload($user, UploadedFile::fake()->createWithContent('Case.STL', "solid case\nendsolid case\n"));
        $printed = $this->upload($user, UploadedFile::fake()->createWithContent('lid.3mf', "PK\x03\x04".str_repeat("\x00", 64)));
        $this->upload($user, self::png());

        $this->assertSame('model', $stl->kind);
        $this->assertSame('model', $printed->kind);
        // Fetched by the viewer, not shown by the browser itself
        $this->assertStringStartsWith('attachment', $this->get(route('drive.files.show', $stl))->headers->get('Content-Disposition'));

        $this->getJson(route('drive.pick', ['kind' => 'model']))
            ->assertOk()
            ->assertJsonCount(2, 'files')
            ->assertJsonPath('files.0.kind', 'model');
        $this->getJson(route('drive.pick'))->assertJsonCount(1, 'files');

        $this->get(route('drive.index', ['type' => 'model']))
            ->assertInertia(fn (Assert $page) => $page->has('files', 2));
    }

    public function test_a_link_to_a_file_opens_it_without_signing_in_for_a_while()
    {
        $user = User::factory()->create();
        $case = $this->upload($user, UploadedFile::fake()->createWithContent('Sensor case.3mf', "PK\x03\x04".str_repeat("\x00", 64)));

        $url = $this->actingAs($user)->getJson(route('drive.files.link', $case))->assertOk()->json('url');

        // Ending in its name, which a slicer reads its format from
        $this->assertStringContainsString('/signed/Sensor%20case.3mf?', $url);
        auth()->logout();
        $this->get($url)->assertOk();
        $this->get(str_replace('signature=', 'signature=0', $url))->assertForbidden();

        $this->travel(31)->minutes();
        $this->get($url)->assertForbidden();

        $this->actingAs(User::factory()->create())->getJson(route('drive.files.link', $case))->assertForbidden();
    }

    public function test_a_file_name_that_is_not_plain_ascii_still_downloads()
    {
        $user = User::factory()->create();
        $file = $this->upload($user, self::png('ภาพ 100%.png'));

        $disposition = $this->actingAs($user)
            ->get(route('drive.files.show', [$file, 'download' => 1]))
            ->assertOk()
            ->headers->get('Content-Disposition');

        $this->assertStringStartsWith('attachment', $disposition);
        $this->assertStringContainsString("filename*=utf-8''", $disposition);
    }

    public function test_a_file_can_be_renamed_and_moved()
    {
        $user = User::factory()->create();
        $file = DriveFile::factory()->for($user)->create();
        $folder = DriveFolder::factory()->for($user)->create();

        $this->actingAs($user)
            ->patch(route('drive.files.update', $file), ['name' => 'renamed.png', 'folder' => $folder->ref_id])
            ->assertRedirect();

        $file->refresh();
        $this->assertSame('renamed.png', $file->name);
        $this->assertSame($folder->id, $file->folder_id);

        $this->patch(route('drive.files.update', $file), ['folder' => null]);
        $this->assertNull($file->refresh()->folder_id);
    }

    public function test_other_users_cannot_change_a_file()
    {
        $file = DriveFile::factory()->create();

        $this->actingAs(User::factory()->create())
            ->patch(route('drive.files.update', $file), ['name' => 'mine.png'])
            ->assertForbidden();

        $this->delete(route('drive.files.destroy', $file))->assertForbidden();
    }

    public function test_deleting_a_file_removes_its_bytes()
    {
        $user = User::factory()->create();
        $file = $this->upload($user, self::png());

        $this->delete(route('drive.files.destroy', $file))->assertRedirect();

        // Into the trash, its bytes kept
        $this->assertSoftDeleted($file);
        Storage::disk(DriveFile::DISK)->assertExists($file->path);

        DriveFile::withTrashed()->whereKey($file->id)->first()->forceDelete();
        $this->assertModelMissing($file);
        Storage::disk(DriveFile::DISK)->assertMissing($file->path);
    }

    public function test_folders_can_be_created_renamed_and_nested()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->post(route('drive.folders.store'), ['name' => 'Work'])->assertRedirect();
        $work = $user->driveFolders()->sole();

        $this->post(route('drive.folders.store'), ['name' => 'Diagrams', 'parent' => $work->ref_id]);
        $diagrams = $user->driveFolders()->where('name', 'Diagrams')->sole();
        $this->assertSame($work->id, $diagrams->parent_id);

        $this->patch(route('drive.folders.update', $work), ['name' => 'Projects']);
        $this->assertSame('Projects', $work->refresh()->name);
    }

    public function test_a_folder_cannot_be_moved_into_itself_or_a_descendant()
    {
        $user = User::factory()->create();
        $parent = DriveFolder::factory()->for($user)->create();
        $child = DriveFolder::factory()->for($user)->create(['parent_id' => $parent->id]);

        $this->actingAs($user)
            ->patch(route('drive.folders.update', $parent), ['parent' => $child->ref_id])
            ->assertSessionHasErrors('parent');

        $this->patch(route('drive.folders.update', $parent), ['parent' => $parent->ref_id])
            ->assertSessionHasErrors('parent');

        $this->assertNull($parent->refresh()->parent_id);
    }

    public function test_deleting_a_folder_removes_everything_inside_it()
    {
        $user = User::factory()->create();
        $parent = DriveFolder::factory()->for($user)->create();
        $child = DriveFolder::factory()->for($user)->create(['parent_id' => $parent->id]);
        $outer = $this->upload($user, self::png(), $parent);
        $inner = $this->upload($user, self::png(), $child);
        $elsewhere = $this->upload($user, self::png());

        $this->delete(route('drive.folders.destroy', $parent))->assertRedirect();

        $this->assertModelMissing($parent);
        $this->assertModelMissing($child);
        // What was in it waits in the trash
        $this->assertSoftDeleted($outer);
        $this->assertSoftDeleted($inner);
        Storage::disk(DriveFile::DISK)->assertExists([$outer->path, $inner->path]);
        $this->assertNotSoftDeleted($elsewhere);
    }

    public function test_pick_lists_only_the_users_images()
    {
        $user = User::factory()->create();
        DriveFile::factory()->for($user)->create(['name' => 'diagram.png']);
        DriveFile::factory()->for($user)->create(['name' => 'photo.png']);
        DriveFile::factory()->for($user)->create(['name' => 'notes.pdf', 'mime' => 'application/pdf', 'kind' => 'pdf']);
        DriveFile::factory()->create(['name' => 'someone-elses.png']);

        $this->actingAs($user)
            ->getJson(route('drive.pick'))
            ->assertOk()
            ->assertJsonCount(2, 'files');

        $this->getJson(route('drive.pick', ['q' => 'diag']))
            ->assertJsonCount(1, 'files')
            ->assertJsonPath('files.0.name', 'diagram.png');

        // Videos are picked on their own, and never mixed in with the images
        DriveFile::factory()->for($user)->create(['name' => 'demo.mp4', 'mime' => 'video/mp4', 'kind' => 'video']);

        $this->getJson(route('drive.pick'))->assertJsonCount(2, 'files');
        $this->getJson(route('drive.pick', ['kind' => 'video']))
            ->assertJsonCount(1, 'files')
            ->assertJsonPath('files.0.name', 'demo.mp4');
    }

    public function test_deleting_a_user_removes_their_drive_files()
    {
        $user = User::factory()->create();
        $file = $this->upload($user, self::png());

        $user->delete();

        $this->assertModelMissing($file);
        Storage::disk(DriveFile::DISK)->assertMissing($file->path);
    }

    public function test_search_finds_files_and_folders_by_name_in_every_folder()
    {
        $user = User::factory()->create();
        $work = DriveFolder::factory()->for($user)->create(['name' => 'Work']);
        $diagrams = DriveFolder::factory()->for($user)->create(['name' => 'Diagrams', 'parent_id' => $work->id]);
        DriveFile::factory()->for($user)->create(['name' => 'network-diagram.png', 'folder_id' => $diagrams->id]);
        DriveFile::factory()->for($user)->create(['name' => 'photo.png']);
        DriveFile::factory()->create(['name' => 'someone-elses-diagram.png']);

        $this->actingAs($user)
            ->get(route('drive.index', ['q' => 'DIAGRAM']))
            ->assertInertia(fn (Assert $page) => $page
                ->has('files', 1)
                ->where('files.0.name', 'network-diagram.png')
                ->where('files.0.path', 'Work / Diagrams')
                ->has('folders', 1)
                ->where('folders.0.path', 'Work / Diagrams')
            );
    }

    public function test_files_can_be_sorted_and_filtered_by_type()
    {
        $user = User::factory()->create();
        $small = DriveFile::factory()->for($user)->create(['name' => 'b.png', 'size' => 10, 'created_at' => now()->subDay()]);
        $big = DriveFile::factory()->for($user)->create(['name' => 'a.png', 'size' => 999, 'created_at' => now()->subDays(2)]);
        $pdf = DriveFile::factory()->for($user)->create(['name' => 'c.pdf', 'mime' => 'application/pdf', 'kind' => 'pdf', 'size' => 50]);

        $names = fn (array $query) => array_column(
            $this->actingAs($user)->get(route('drive.index', $query))->viewData('page')['props']['files'],
            'name',
        );

        $this->assertSame(['c.pdf', 'b.png', 'a.png'], $names([]));
        $this->assertSame(['a.png', 'b.png', 'c.pdf'], $names(['sort' => 'oldest']));
        $this->assertSame(['a.png', 'b.png', 'c.pdf'], $names(['sort' => 'name']));
        $this->assertSame(['a.png', 'c.pdf', 'b.png'], $names(['sort' => 'size']));
        $this->assertSame(['c.pdf'], $names(['type' => 'pdf']));
        // Left in the order last asked for, largest first, until another is
        $this->assertSame(['a.png', 'b.png'], $names(['type' => 'image']));
        $this->assertSame(['b.png', 'a.png'], $names(['type' => 'image', 'sort' => 'newest']));
        $this->assertSame(['c.pdf', 'b.png', 'a.png'], $names([]));
    }

    // ---- the photo editor ----

    /**
     * @return array<string, mixed>
     */
    private static function photoEdit(): array
    {
        return [
            'crop' => ['x' => '0.1', 'y' => '0', 'width' => '0.5', 'height' => '1'],
            'rotate' => '90',
            'flipX' => '1',
            'flipY' => '0',
            'brightness' => '120',
            'contrast' => '100',
            'saturation' => '80',
            'warmth' => '-20',
            'vignette' => '40',
            'hidden' => [
                ['x' => '0.1', 'y' => '0.2', 'width' => '0.3', 'height' => '0.1', 'style' => 'fill', 'shape' => 'circle'],
            ],
            'angle' => '-2.5',
            'shape' => 'circle',
            'maxSide' => '1600',
        ];
    }

    public function test_an_edited_photo_is_kept_beside_its_original()
    {
        $user = User::factory()->create();
        $folder = DriveFolder::factory()->for($user)->create();
        $original = $this->upload($user, self::png('cat.png'), $folder);

        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => self::photoEdit(),
        ])->assertCreated()->assertJsonPath('file.name', 'cat (edited).png');

        $edited = DriveFile::query()->where('ref_id', $made->json('file.ref_id'))->sole();
        $this->assertSame($original->id, $edited->source_id);
        $this->assertSame($folder->id, $edited->folder_id);
        $this->assertSame(90, $edited->edit['rotate']);
        $this->assertTrue($edited->edit['flipX']);
        $this->assertSame(0.5, $edited->edit['crop']['width']);
        Storage::disk(DriveFile::DISK)->assertExists([$original->path, $edited->path]);

        // Opened again, it starts from the whole original and the edit made
        $this->actingAs($user)->getJson(route('drive.files.original', $edited))
            ->assertOk()
            ->assertJsonPath('source.ref_id', $original->ref_id)
            ->assertJsonPath('edit.saturation', 80)
            ->assertJsonPath('edit.warmth', -20)
            ->assertJsonPath('edit.angle', -2.5)
            ->assertJsonPath('edit.shape', 'circle')
            ->assertJsonPath('edit.maxSide', 1600)
            ->assertJsonPath('edit.hidden.0', ['x' => 0.1, 'y' => 0.2, 'width' => 0.3, 'height' => 0.1, 'style' => 'fill', 'shape' => 'circle']);

        // The Drive says which is a copy of which
        $this->actingAs($user)->get(route('drive.index', ['folder' => $folder->ref_id]))
            ->assertInertia(fn (Assert $page) => $page
                ->where('files.0.ref_id', $edited->ref_id)
                ->where('files.0.edited_from', ['ref_id' => $original->ref_id, 'name' => 'cat.png'])
                ->where('files.1.edits_count', 1));
        $this->actingAs($user)->getJson(route('drive.files.original', $original))
            ->assertOk()
            ->assertJsonPath('source', null)
            ->assertJsonPath('edit', null);
    }

    public function test_a_photos_marks_are_kept_with_its_edit_to_change_again()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png('sensor.png'));

        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            // As the editor sends them: every value a string, a mark pointing at nothing leaving "to" out
            'edit' => [
                ...self::photoEdit(),
                'marks' => [
                    ['kind' => 'number', 'x' => '0.2', 'y' => '0.1', 'to' => ['x' => '0.4', 'y' => '0.3'], 'text' => 'Lens', 'colour' => '#0D9488'],
                    ['kind' => 'label', 'x' => '0.7', 'y' => '0.8', 'text' => 'Jumper', 'colour' => '#dc2626'],
                    ['kind' => 'arrow', 'x' => '0.1', 'y' => '0.9', 'to' => ['x' => '0.3', 'y' => '0.7'], 'text' => '', 'colour' => '#111827'],
                ],
                'markSize' => 'large',
                'markKey' => '0',
                'keyPlace' => 'side',
            ],
        ])->assertCreated();

        $this->actingAs($user)->getJson(route('drive.files.original', $made->json('file.ref_id')))
            ->assertOk()
            ->assertJsonPath('edit.marks', [
                ['kind' => 'number', 'x' => 0.2, 'y' => 0.1, 'to' => ['x' => 0.4, 'y' => 0.3], 'text' => 'Lens', 'colour' => '#0d9488'],
                ['kind' => 'label', 'x' => 0.7, 'y' => 0.8, 'text' => 'Jumper', 'colour' => '#dc2626'],
                ['kind' => 'arrow', 'x' => 0.1, 'y' => 0.9, 'to' => ['x' => 0.3, 'y' => 0.7], 'text' => '', 'colour' => '#111827'],
            ])
            ->assertJsonPath('edit.markSize', 'large')
            ->assertJsonPath('edit.markKey', false)
            ->assertJsonPath('edit.keyPlace', 'side');

        // A mark that isn't one is turned away
        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'marks' => [['kind' => 'star', 'x' => '2', 'y' => '0', 'colour' => 'red']]],
        ])->assertUnprocessable()->assertJsonValidationErrors(['edit.marks.0.kind', 'edit.marks.0.x', 'edit.marks.0.colour']);
    }

    public function test_layers_over_a_photo_are_kept_with_its_edit_to_change_again()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png('road.png'));
        $logo = $this->upload($user, self::png('logo.png'));

        // As the editor's form sends them: every value words, none said "null"
        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [
                ...self::photoEdit(),
                'layers' => [
                    'size' => ['width' => '1080', 'height' => '720'],
                    'items' => [
                        ['id' => 'a1', 'name' => 'Logo', 'kind' => 'picture', 'src' => '/drive/files/'.$logo->ref_id, 'x' => '900', 'y' => '100',
                            'angle' => '0', 'scaleX' => '0.5', 'scaleY' => '0.5', 'flipX' => '0', 'flipY' => '0', 'opacity' => '0.8', 'blend' => 'multiply', 'hidden' => '0', 'locked' => '1'],
                        ['id' => 'b2', 'name' => 'Title', 'kind' => 'text', 'text' => "Plan it.\nPost it.", 'x' => '540', 'y' => '200', 'angle' => '-5',
                            'scaleX' => '1', 'scaleY' => '1', 'flipX' => '0', 'flipY' => '0', 'opacity' => '1', 'blend' => 'normal', 'hidden' => '0', 'locked' => '0',
                            'font' => 'serif', 'size' => '72', 'bold' => '1', 'italic' => '0', 'colour' => '#FFFFFF', 'align' => 'left', 'width' => '600', 'outline' => 'null', 'shadow' => '1'],
                        ['id' => 'c3', 'name' => 'Badge', 'kind' => 'shape', 'shape' => 'star', 'x' => '200', 'y' => '600', 'angle' => '15',
                            'scaleX' => '1.5', 'scaleY' => '1.5', 'flipX' => '0', 'flipY' => '0', 'opacity' => '1', 'blend' => 'screen', 'hidden' => '1', 'locked' => '0',
                            'width' => '120', 'height' => '120', 'fill' => '#7C3AED', 'stroke' => 'null', 'strokeWidth' => '4', 'radius' => '0'],
                    ],
                ],
            ],
        ])->assertCreated();

        $this->actingAs($user)->getJson(route('drive.files.original', $made->json('file.ref_id')))
            ->assertOk()
            ->assertJsonPath('edit.layers.size', ['width' => 1080, 'height' => 720])
            ->assertJsonPath('edit.layers.items.0', ['id' => 'a1', 'name' => 'Logo', 'kind' => 'picture', 'x' => 900, 'y' => 100, 'angle' => 0, 'scaleX' => 0.5, 'scaleY' => 0.5,
                'flipX' => false, 'flipY' => false, 'opacity' => 0.8, 'blend' => 'multiply', 'hidden' => false, 'locked' => true, 'src' => '/drive/files/'.$logo->ref_id])
            ->assertJsonPath('edit.layers.items.1.text', "Plan it.\nPost it.")
            ->assertJsonPath('edit.layers.items.1.colour', '#ffffff')
            ->assertJsonPath('edit.layers.items.1.outline', null)
            ->assertJsonPath('edit.layers.items.1.bold', true)
            ->assertJsonPath('edit.layers.items.2.shape', 'star')
            ->assertJsonPath('edit.layers.items.2.fill', '#7c3aed')
            ->assertJsonPath('edit.layers.items.2.stroke', null)
            ->assertJsonPath('edit.layers.items.2.hidden', true);

        // A picture only from the Drive, a known kind and blend; no layers kept as none at all
        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => ['size' => ['width' => '10', 'height' => '10'], 'items' => [
                ['id' => 'x', 'kind' => 'picture', 'src' => 'https://elsewhere.example/a.png', 'x' => '0', 'y' => '0', 'blend' => 'glow'],
                ['id' => 'y', 'kind' => 'video', 'x' => '0', 'y' => '0'],
            ]]],
        ])->assertUnprocessable()->assertJsonValidationErrors(['edit.layers.items.0.src', 'edit.layers.items.0.blend', 'edit.layers.items.1.kind']);

        $plain = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => self::photoEdit(),
        ])->assertCreated();
        $this->getJson(route('drive.files.original', $plain->json('file.ref_id')))->assertJsonMissingPath('edit.layers');
    }

    public function test_the_pictures_a_photos_layers_are_made_of_go_in_a_folder_of_their_own()
    {
        $user = User::factory()->create();

        // One's own Drive: the folder is made once, and each part named by what it is
        $first = $this->actingAs($user)->post(route('drive.photo-parts.store'), [
            'file' => self::png('part.png'),
            'name' => 'Mask hiding part of Road',
        ], ['Accept' => 'application/json'])->assertCreated();
        $this->actingAs($user)->post(route('drive.photo-parts.store'), [
            'file' => self::png('part.png'),
            'name' => 'Mask hiding part of Road',
        ], ['Accept' => 'application/json'])->assertCreated();

        $folder = $user->driveFolders()->where('name', PhotoEditController::PARTS)->sole();
        $this->assertSame(['Mask hiding part of Road 2.png', 'Mask hiding part of Road.png'],
            $folder->files()->orderBy('name')->pluck('name')->all());
        $this->assertSame($first->json('file.ref_id'), $folder->files()->orderBy('id')->value('ref_id'));

        // A project's, in the project's Drive; never for one who may only look
        $project = Project::start($user, 'Shop');
        $this->actingAs($user)->post(route('projects.drive.photo-parts.store', $project), [
            'file' => self::png('part.png'),
        ], ['Accept' => 'application/json'])->assertCreated();
        $this->assertSame(1, $project->driveFolders()->where('name', PhotoEditController::PARTS)->sole()->files()->count());

        $viewer = User::factory()->create();
        $project->members()->attach($viewer, ['role' => 'viewer']);
        $this->actingAs($viewer)->post(route('projects.drive.photo-parts.store', $project), [
            'file' => self::png('part.png'),
        ], ['Accept' => 'application/json'])->assertForbidden();
    }

    public function test_masks_on_layers_and_on_the_photo_are_kept_with_its_edit()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png('road.png'));
        $mask = $this->upload($user, self::png('mask.png'));

        // The photo with part of it hidden, and nothing over it, is an edit to keep
        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => [
                'size' => ['width' => '100', 'height' => '50'],
                'photoMask' => '/drive/files/'.$mask->ref_id,
            ]],
        ])->assertCreated();
        $this->getJson(route('drive.files.original', $made->json('file.ref_id')))
            ->assertJsonPath('edit.layers', ['size' => ['width' => 100, 'height' => 50], 'items' => [], 'photoMask' => '/drive/files/'.$mask->ref_id]);

        $masked = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => [
                'size' => ['width' => '100', 'height' => '50'],
                'items' => [['id' => 'a', 'kind' => 'shape', 'shape' => 'rect', 'x' => '5', 'y' => '5', 'mask' => '/drive/files/'.$mask->ref_id]],
            ]],
        ])->assertCreated();
        $this->getJson(route('drive.files.original', $masked->json('file.ref_id')))
            ->assertJsonPath('edit.layers.items.0.mask', '/drive/files/'.$mask->ref_id)
            ->assertJsonMissingPath('edit.layers.photoMask');

        // A mask is only ever a Drive picture
        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => [
                'size' => ['width' => '100', 'height' => '50'],
                'photoMask' => 'https://elsewhere.example/mask.png',
            ]],
        ])->assertUnprocessable()->assertJsonValidationErrors(['edit.layers.photoMask']);
    }

    public function test_paint_brushed_on_a_photo_is_kept_with_its_edit()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png('road.png'));
        $paint = $this->upload($user, self::png('paint.png'));
        $layer = ['id' => 'p1', 'name' => 'Paint 1', 'kind' => 'paint', 'x' => '50', 'y' => '25', 'scaleX' => '0.5', 'scaleY' => '0.5', 'blend' => 'multiply'];

        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => [
                'size' => ['width' => '100', 'height' => '50'],
                'items' => [[...$layer, 'src' => '/drive/files/'.$paint->ref_id]],
            ]],
        ])->assertCreated();
        $this->getJson(route('drive.files.original', $made->json('file.ref_id')))
            ->assertJsonPath('edit.layers.items.0.kind', 'paint')
            ->assertJsonPath('edit.layers.items.0.src', '/drive/files/'.$paint->ref_id)
            ->assertJsonPath('edit.layers.items.0.blend', 'multiply');

        // Paint is always a Drive picture: what the page held is kept there first
        foreach ([null, 'blob:http://localhost/0d6f'] as $src) {
            $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
                'file' => self::png('photo.png'),
                'source' => $original->ref_id,
                'edit' => [...self::photoEdit(), 'layers' => [
                    'size' => ['width' => '100', 'height' => '50'],
                    'items' => [[...$layer, 'src' => $src]],
                ]],
            ])->assertUnprocessable()->assertJsonValidationErrors(['edit.layers.items.0.src']);
        }
    }

    public function test_filters_styles_and_words_settings_are_kept_with_its_edit()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png('road.png'));

        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => [
                'size' => ['width' => '100', 'height' => '50'],
                'photoFilters' => [['id' => 'f1', 'kind' => 'duotone', 'amount' => '100', 'dark' => '#2D1B69', 'light' => '#f9a8d4', 'hidden' => '0']],
                'items' => [[
                    'id' => 'w', 'kind' => 'text', 'text' => 'สวัสดี', 'x' => '5', 'y' => '5', 'font' => 'display',
                    'spacing' => '120', 'lineHeight' => '1.4', 'underline' => '1', 'strike' => '0', 'highlight' => '#FDE047',
                    'style' => ['glow' => ['colour' => '#e879f9', 'opacity' => '0.9', 'size' => '20'], 'outline' => ['colour' => '#ffffff', 'width' => '8']],
                ]],
            ]],
        ])->assertCreated();

        $this->getJson(route('drive.files.original', $made->json('file.ref_id')))
            ->assertJsonPath('edit.layers.photoFilters.0', ['id' => 'f1', 'kind' => 'duotone', 'amount' => 100, 'size' => 10, 'angle' => 0, 'dark' => '#2d1b69', 'light' => '#f9a8d4'])
            ->assertJsonPath('edit.layers.items.0.font', 'display')
            ->assertJsonPath('edit.layers.items.0.spacing', 120)
            ->assertJsonPath('edit.layers.items.0.underline', true)
            ->assertJsonPath('edit.layers.items.0.highlight', '#fde047')
            ->assertJsonPath('edit.layers.items.0.style', [
                'glow' => ['colour' => '#e879f9', 'opacity' => 0.9, 'size' => 20],
                'outline' => ['colour' => '#ffffff', 'width' => 8],
            ]);

        // Filters alone on the photo are an edit to keep; an unknown one is not a filter
        $alone = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => ['size' => ['width' => '100', 'height' => '50'], 'photoFilters' => [['kind' => 'blur', 'size' => '6']]]],
        ])->assertCreated();
        $this->getJson(route('drive.files.original', $alone->json('file.ref_id')))->assertJsonPath('edit.layers.photoFilters.0.kind', 'blur');

        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'layers' => ['size' => ['width' => '100', 'height' => '50'],
                'photoFilters' => [['kind' => 'swirl']],
                'items' => [['id' => 'a', 'kind' => 'shape', 'shape' => 'rect', 'x' => '5', 'y' => '5', 'style' => ['glow' => ['colour' => 'pink']]]],
            ]],
        ])->assertUnprocessable()->assertJsonValidationErrors(['edit.layers.photoFilters.0.kind', 'edit.layers.items.0.style.glow.colour']);
    }

    /** An OpenRaster file, as the editor and GIMP write one: its type first, not squeezed. */
    private static function ora(string $name = 'layered.ora', string $stack = '<image w="2" h="2"><stack/></image>'): UploadedFile
    {
        $path = (string) tempnam(sys_get_temp_dir(), 'ora');
        $zip = new \ZipArchive;
        $zip->open($path, \ZipArchive::OVERWRITE);
        $zip->addFromString('mimetype', 'image/openraster');
        $zip->setCompressionName('mimetype', \ZipArchive::CM_STORE);
        $zip->addFromString('stack.xml', $stack);
        $zip->close();
        $bytes = (string) file_get_contents($path);
        unlink($path);

        return UploadedFile::fake()->createWithContent($name, $bytes);
    }

    public function test_a_layered_file_is_kept_beside_the_picture_and_opens_as_it_does()
    {
        $user = User::factory()->create();
        $folder = DriveFolder::factory()->for($user)->create(['name' => 'Trips']);
        $original = $this->upload($user, self::png('road.png'), $folder);
        $edit = [...self::photoEdit(), 'layers' => [
            'size' => ['width' => '100', 'height' => '50'],
            'items' => [['id' => 'a', 'kind' => 'shape', 'shape' => 'rect', 'x' => '5', 'y' => '5']],
        ]];

        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => $edit,
            'layered' => self::ora(),
        ])->assertCreated()
            ->assertJsonPath('file.name', 'road (edited).png')
            ->assertJsonPath('layered.name', 'road (edited).ora')
            ->assertJsonPath('layered.layered', true)
            ->assertJsonPath('layered.kind', 'other');

        // Beside the picture, made from the same original by the same edit
        $layered = DriveFile::query()->where('ref_id', $made->json('layered.ref_id'))->sole();
        $this->assertSame($folder->id, $layered->folder_id);
        $this->assertSame($original->id, $layered->source_id);
        $this->getJson(route('drive.files.original', $layered))
            ->assertJsonPath('source.ref_id', $original->ref_id)
            ->assertJsonPath('edit.layers.items.0.shape', 'rect');

        // Opened in the photo editor, as a page of its own
        $this->get(route('media.edit', $layered))
            ->assertOk()
            ->assertInertia(fn ($page) => $page->component('media/Edit')->where('file.layered', true));

        // The picture saved again in its place: the layered file beside it takes the new bytes
        $picture = DriveFile::query()->where('ref_id', $made->json('file.ref_id'))->sole();
        $before = $layered->path;
        $this->actingAs($user)->post(route('drive.files.photo-edit', $picture), [
            'file' => self::png('photo.png'),
            'edit' => [...$edit, 'rotate' => '90'],
            'layered' => self::ora('layered.ora', '<image w="3" h="3"><stack/></image>'),
        ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('layered.ref_id', $layered->ref_id);
        $this->assertNotSame($before, $layered->fresh()->path);
        $this->assertSame(90, $layered->fresh()->edit['rotate']);
        $this->assertSame(1, $user->driveFiles()->where('ext', 'ora')->count());

        // Only an OpenRaster file is kept as one
        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => $edit,
            'layered' => self::png('layered.ora'),
        ])->assertUnprocessable()->assertJsonValidationErrors(['layered']);
    }

    public function test_someone_elses_picture_is_edited_into_ones_own_drive_without_a_link_to_it()
    {
        $user = User::factory()->create();
        $theirs = DriveFile::factory()->create();

        $this->actingAs($user)->getJson(route('drive.files.original', $theirs))->assertForbidden();

        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png(),
            'source' => $theirs->ref_id,
            'edit' => self::photoEdit(),
        ])->assertCreated()->assertJsonPath('file.name', 'Photo (edited).png');

        $edited = DriveFile::query()->where('ref_id', $made->json('file.ref_id'))->sole();
        $this->assertSame($user->id, $edited->user_id);
        $this->assertNull($edited->source_id);
        $this->assertNull($edited->edit);
    }

    public function test_an_edit_must_be_one_the_editor_can_make()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png());

        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png(),
            'source' => $original->ref_id,
            'edit' => [
                ...self::photoEdit(),
                'rotate' => '45',
                'brightness' => '900',
                'warmth' => '-101',
                'angle' => '60',
                'shape' => 'star',
                'maxSide' => '-1',
                'hidden' => [['x' => '2', 'y' => '0', 'width' => '0.1', 'height' => '0.1', 'style' => 'erase']],
            ],
        ])->assertUnprocessable()->assertJsonValidationErrors([
            'edit.rotate', 'edit.brightness', 'edit.warmth', 'edit.hidden.0.x', 'edit.hidden.0.style',
            'edit.angle', 'edit.shape', 'edit.maxSide',
        ]);

        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => UploadedFile::fake()->createWithContent('page.html', '<script>alert(1)</script>'),
        ])->assertUnprocessable()->assertJsonValidationErrors('file');
    }

    /**
     * An expert's settings as a form sends them: every number a string.
     *
     * @return array<string, mixed>
     */
    private static function photoExpert(): array
    {
        return [
            'exposure' => '1.25',
            'shadows' => '-40',
            'tint' => '12',
            'curves' => [
                'rgb' => [['x' => '0', 'y' => '0.1'], ['x' => '0.5', 'y' => '0.6'], ['x' => '1', 'y' => '1']],
                'b' => [['x' => '0', 'y' => '0'], ['x' => '1', 'y' => '0.75']],
            ],
            'levels' => ['inBlack' => '10', 'gamma' => '1.4', 'outWhite' => '250'],
            'hsl' => ['blue' => ['hue' => '-30', 'luminance' => '20'], 'aqua' => ['saturation' => '55']],
            'sharpen' => ['amount' => '120', 'radius' => '1.5', 'threshold' => '4'],
            'noise' => ['luminance' => '20', 'colour' => '35'],
            'format' => 'webp',
            'quality' => '80',
        ];
    }

    public function test_an_experts_settings_are_kept_as_numbers_to_change_again()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png());

        $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => [...self::photoEdit(), 'maxSide' => '1234', 'expert' => self::photoExpert()],
        ])->assertCreated();

        $edited = DriveFile::query()->where('ref_id', $made->json('file.ref_id'))->sole();
        $this->assertSame(1234, $edited->edit['maxSide']);

        // JSON has one kind of number, so 1.25 and -40.0 come back as they went
        $opened = $this->actingAs($user)->getJson(route('drive.files.original', $edited))->assertOk();
        $this->assertSame(
            [
                'exposure' => 1.25,
                'shadows' => -40,
                'tint' => 12,
                'curves' => [
                    'rgb' => [['x' => 0, 'y' => 0.1], ['x' => 0.5, 'y' => 0.6], ['x' => 1, 'y' => 1]],
                    'b' => [['x' => 0, 'y' => 0], ['x' => 1, 'y' => 0.75]],
                ],
                'levels' => ['inBlack' => 10, 'gamma' => 1.4, 'outWhite' => 250],
                'hsl' => ['aqua' => ['saturation' => 55], 'blue' => ['hue' => -30, 'luminance' => 20]],
                'sharpen' => ['amount' => 120, 'radius' => 1.5, 'threshold' => 4],
                'noise' => ['luminance' => 20, 'colour' => 35],
                'format' => 'webp',
                'quality' => 80,
            ],
            $this->sortedExpert($opened->json('edit.expert')),
        );

        // Replaced in place, the same
        $this->actingAs($user)->postJson(route('drive.files.photo-edit', $edited), [
            'file' => self::png('photo.png'),
            'edit' => [...self::photoEdit(), 'expert' => ['exposure' => '-0.5']],
        ])->assertOk();
        $this->assertSame(['exposure' => -0.5], $edited->fresh()->edit['expert']);
    }

    /**
     * @param  array<string, mixed>  $expert
     * @return array<string, mixed>
     */
    private function sortedExpert(array $expert): array
    {
        ksort($expert['hsl']);

        return [...array_flip(array_keys(self::photoExpert())), ...$expert];
    }

    public function test_an_edit_with_no_expert_settings_is_kept_as_it_always_was()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png());

        foreach ([[], ['expert' => null], ['expert' => []], ['expert' => ['exposure' => null, 'hsl' => [], 'curves' => ['rgb' => []]]]] as $sent) {
            $made = $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
                'file' => self::png('photo.png'),
                'source' => $original->ref_id,
                'edit' => [...self::photoEdit(), ...$sent],
            ])->assertCreated();

            $edit = DriveFile::query()->where('ref_id', $made->json('file.ref_id'))->sole()->edit;
            $this->assertArrayNotHasKey('expert', $edit);
            $this->assertSame(1600, $edit['maxSide']);
        }
    }

    public function test_an_experts_settings_are_held_to_their_ranges()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png());

        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png(),
            'source' => $original->ref_id,
            'edit' => [
                ...self::photoEdit(),
                'maxSide' => '40000',
                'expert' => [
                    'exposure' => '9',
                    'whites' => '101',
                    'curves' => ['r' => [['x' => '2', 'y' => '0'], ['x' => '1', 'y' => 'lots']]],
                    'levels' => ['gamma' => '0'],
                    'hsl' => ['green' => ['hue' => '-200']],
                    'sharpen' => ['radius' => '50'],
                    'noise' => ['colour' => '101'],
                    'format' => 'tiff',
                    'quality' => '0',
                ],
            ],
        ])->assertUnprocessable()->assertJsonValidationErrors([
            'edit.maxSide',
            'edit.expert.exposure',
            'edit.expert.whites',
            'edit.expert.curves.r.0.x',
            'edit.expert.curves.r.1.y',
            'edit.expert.levels.gamma',
            'edit.expert.hsl.green.hue',
            'edit.expert.sharpen.radius',
            'edit.expert.noise.colour',
            'edit.expert.format',
            'edit.expert.quality',
        ]);

        // Too many points for a curve
        $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png(),
            'source' => $original->ref_id,
            'edit' => [
                ...self::photoEdit(),
                'expert' => ['curves' => ['g' => array_fill(0, 17, ['x' => '0.5', 'y' => '0.5'])]],
            ],
        ])->assertUnprocessable()->assertJsonValidationErrors('edit.expert.curves.g');
    }

    public function test_a_pictures_file_can_be_saved_in_any_type_the_editor_writes()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png());

        // A small WebP and PNG: the type is told from their first bytes
        foreach ([
            'photo.webp' => ['image/webp', base64_decode('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v3AgAA=')],
            'photo.png' => ['image/png', base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEBgIApD5fRAAAAABJRU5ErkJggg==')],
        ] as $name => [$mime, $bytes]) {
            $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
                'file' => UploadedFile::fake()->createWithContent($name, $bytes),
                'source' => $original->ref_id,
                'edit' => [...self::photoEdit(), 'expert' => ['format' => explode('/', $mime)[1]]],
            ])->assertCreated()->assertJsonPath('file.mime', $mime);
        }
    }

    public function test_a_projects_viewer_cannot_keep_an_edited_photo_in_it()
    {
        $project = Project::factory()->create();
        $viewer = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);

        $this->actingAs($viewer)->postJson(route('projects.drive.photo-edits.store', $project), [
            'file' => self::png(),
        ])->assertForbidden();
    }

    public function test_each_edited_copy_has_a_name_of_its_own()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png('cat.png'));
        $edit = fn () => $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => self::photoEdit(),
        ])->assertCreated()->json('file.name');

        $this->assertSame(['cat (edited).png', 'cat (edited 2).png', 'cat (edited 3).png'], [$edit(), $edit(), $edit()]);
    }

    public function test_an_original_replaced_keeps_its_link_and_its_old_self_beside_it()
    {
        $user = User::factory()->create();
        $folder = DriveFolder::factory()->for($user)->create();
        $file = $this->upload($user, self::png('cat.png'), $folder);
        $before = $file->path;

        $this->actingAs($user)->postJson(route('drive.files.photo-edit', $file), [
            'file' => UploadedFile::fake()->image('photo.jpg', 4, 3),
            'edit' => self::photoEdit(),
        ])->assertOk()
            ->assertJsonPath('file.ref_id', $file->ref_id)
            ->assertJsonPath('file.name', 'cat.jpg');

        $file->refresh();
        $kept = $file->source;
        $this->assertNotSame($before, $file->path);
        $this->assertSame('image/jpeg', $file->mime);
        $this->assertSame(90, $file->edit['rotate']);
        // The original, as it was, beside it: what the edit was made from
        $this->assertSame(['cat (original).png', $before, $folder->id], [$kept->name, $kept->path, $kept->folder_id]);
        Storage::disk(DriveFile::DISK)->assertExists([$before, $file->path]);

        // Opened again, the editor starts from that original
        $this->actingAs($user)->getJson(route('drive.files.original', $file))
            ->assertJsonPath('source.ref_id', $kept->ref_id)
            ->assertJsonPath('edit.rotate', 90);
    }

    public function test_an_edited_copy_replaced_keeps_its_original_and_lets_its_old_bytes_go()
    {
        $user = User::factory()->create();
        $original = $this->upload($user, self::png('cat.png'));
        $copy = DriveFile::query()->where('ref_id', $this->actingAs($user)->postJson(route('drive.photo-edits.store'), [
            'file' => self::png('photo.png'),
            'source' => $original->ref_id,
            'edit' => self::photoEdit(),
        ])->json('file.ref_id'))->sole();
        $before = $copy->path;

        $this->actingAs($user)->postJson(route('drive.files.photo-edit', $copy), [
            'file' => self::png('photo.png'),
            'edit' => [...self::photoEdit(), 'rotate' => '180'],
        ])->assertOk();

        $copy->refresh();
        $this->assertSame([$original->id, 180], [$copy->source_id, $copy->edit['rotate']]);
        $this->assertSame(2, DriveFile::query()->count());
        Storage::disk(DriveFile::DISK)->assertMissing($before);
        Storage::disk(DriveFile::DISK)->assertExists([$original->path, $copy->path]);
    }

    public function test_only_who_may_change_a_picture_replaces_it()
    {
        $project = Project::factory()->create();
        $viewer = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $file = DriveFile::factory()->for($project)->create(['name' => 'plan.png', 'kind' => 'image']);

        $this->actingAs($viewer)->postJson(route('drive.files.photo-edit', $file), [
            'file' => self::png(),
            'edit' => self::photoEdit(),
        ])->assertForbidden();
    }

    public function test_a_picture_is_asked_for_again_and_answered_unchanged_while_it_is()
    {
        $user = User::factory()->create();
        $file = $this->upload($user, self::png('cat.png'));

        $first = $this->actingAs($user)->get(route('drive.files.show', $file))->assertOk();
        $this->assertStringContainsString('no-cache', $first->headers->get('Cache-Control'));
        $tag = $first->headers->get('ETag');

        $this->actingAs($user)->get(route('drive.files.show', $file), ['If-None-Match' => $tag])->assertStatus(304);

        // Replaced, it is new to the browser
        $this->actingAs($user)->postJson(route('drive.files.photo-edit', $file), [
            'file' => self::png('photo.png'),
            'edit' => self::photoEdit(),
        ])->assertOk();
        $this->actingAs($user)->get(route('drive.files.show', $file), ['If-None-Match' => $tag])->assertOk();
    }

    // --- The trash ---

    public function test_the_trash_lists_puts_back_and_lets_go()
    {
        $user = User::factory()->create();
        $this->actingAs($user);
        $kept = $this->upload($user, self::png());
        $gone = $this->upload($user, self::png());

        $this->delete(route('drive.files.destroy', $kept))->assertRedirect();
        $this->delete(route('drive.files.destroy', $gone))->assertRedirect();

        // Out of sight, and of its address, while it waits
        $this->get(route('drive.files.show', $kept))->assertNotFound();
        $this->get(route('drive.index'))->assertInertia(fn ($page) => $page->has('files', 0));

        $this->getJson(route('drive.trash.index'))->assertOk()
            ->assertJsonCount(2, 'files')
            ->assertJsonPath('days', DriveFile::TRASH_DAYS)
            ->assertJsonPath('files.0.days_left', DriveFile::TRASH_DAYS);

        $this->postJson(route('drive.trash.restore', $kept))->assertOk()->assertJsonPath('file.ref_id', $kept->ref_id);
        $this->get(route('drive.files.show', $kept))->assertOk();

        $this->deleteJson(route('drive.trash.forever', $gone))->assertOk();
        $this->assertModelMissing($gone);
        Storage::disk(DriveFile::DISK)->assertMissing($gone->path);
    }

    public function test_only_who_may_delete_it_can_touch_it_in_the_trash()
    {
        $user = User::factory()->create();
        $file = $this->upload($user, self::png());
        $file->delete();

        $stranger = User::factory()->create();
        $this->actingAs($stranger)->postJson(route('drive.trash.restore', $file))->assertForbidden();
        $this->actingAs($stranger)->deleteJson(route('drive.trash.forever', $file))->assertForbidden();
        $this->actingAs($stranger)->getJson(route('drive.trash.index'))->assertOk()->assertJsonCount(0, 'files');
        $this->actingAs($stranger)->deleteJson(route('drive.trash.empty'))->assertOk()->assertJsonPath('deleted', 0);
        $this->assertSoftDeleted($file);
    }

    public function test_a_file_comes_back_at_the_top_when_its_folder_has_gone()
    {
        $user = User::factory()->create();
        $this->actingAs($user);
        $folder = DriveFolder::factory()->for($user)->create();
        $file = $this->upload($user, self::png(), $folder);

        $this->delete(route('drive.folders.destroy', $folder))->assertRedirect();
        $this->postJson(route('drive.trash.restore', $file))->assertOk();

        $this->assertNull($file->fresh()->folder_id);
    }

    public function test_emptying_the_trash_and_time_let_files_go_for_good()
    {
        $user = User::factory()->create();
        $this->actingAs($user);
        $emptied = $this->upload($user, self::png());
        $emptied->delete();

        $this->deleteJson(route('drive.trash.empty'))->assertOk()->assertJsonPath('deleted', 1);
        Storage::disk(DriveFile::DISK)->assertMissing($emptied->path);

        $old = $this->upload($user, self::png());
        $recent = $this->upload($user, self::png());
        $old->delete();
        $this->travel(DriveFile::TRASH_DAYS - 1)->days();
        $recent->delete();
        $this->travel(2)->days();

        $this->artisan('drive:empty-trash')->assertSuccessful();

        $this->assertModelMissing($old);
        Storage::disk(DriveFile::DISK)->assertMissing($old->path);
        $this->assertSoftDeleted($recent);
        Storage::disk(DriveFile::DISK)->assertExists($recent->path);
    }
}
