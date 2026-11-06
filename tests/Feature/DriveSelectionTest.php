<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Drive\DriveFolder;
use App\Models\Project;
use App\Models\User;
use App\Support\Drive\Selection;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;
use ZipArchive;

/**
 * Several files and folders of a Drive at once (#138).
 */
class DriveSelectionTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake(DriveFile::DISK);
    }

    private function file(User|Project $owner, ?DriveFolder $folder, string $name, string $data = 'bytes', string $kind = 'doc'): DriveFile
    {
        $file = DriveFile::factory()->create([
            $owner instanceof Project ? 'project_id' : 'user_id' => $owner->id,
            ...$owner instanceof Project ? ['user_id' => null] : [],
            'folder_id' => $folder?->id,
            'name' => $name,
            'kind' => $kind,
            'mime' => 'text/plain',
            'size' => strlen($data),
        ]);
        Storage::disk(DriveFile::DISK)->put($file->path, $data);

        return $file;
    }

    private function folder(User|Project $owner, string $name, ?DriveFolder $in = null): DriveFolder
    {
        return DriveFolder::factory()->create([
            $owner instanceof Project ? 'project_id' : 'user_id' => $owner->id,
            ...$owner instanceof Project ? ['user_id' => null] : [],
            'name' => $name,
            'parent_id' => $in?->id,
        ]);
    }

    /**
     * @param  list<DriveFile>  $files
     * @param  list<DriveFolder>  $folders
     * @return array{files: list<string>, folders: list<string>}
     */
    private static function chosen(array $files, array $folders = []): array
    {
        return [
            'files' => array_map(fn (DriveFile $file) => $file->ref_id, $files),
            'folders' => array_map(fn (DriveFolder $folder) => $folder->ref_id, $folders),
        ];
    }

    /** @return array<string, string> each entry the zip holds => its bytes */
    private function unzip(TestResponse $response): array
    {
        $zip = new ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $files = [];

        for ($at = 0; $at < $zip->numFiles; $at++) {
            $files[(string) $zip->getNameIndex($at)] = (string) $zip->getFromIndex($at);
        }

        $zip->close();

        return $files;
    }

    public function test_several_move_into_a_folder_and_undo_puts_each_back()
    {
        $user = User::factory()->create();
        $here = $this->folder($user, 'Here');
        $there = $this->folder($user, 'There');
        $sub = $this->folder($user, 'Sub', $here);
        $a = $this->file($user, null, 'a.txt');
        $b = $this->file($user, $here, 'b.txt');

        $answer = $this->actingAs($user)->postJson(route('drive.selection.move'), [...self::chosen([$a, $b], [$sub]), 'to' => $there->ref_id])
            ->assertOk()
            ->assertJsonPath('done', 3)
            ->assertJsonPath('skipped', 0)
            ->assertJsonPath('message', 'Moved 3 items to “There”.');

        $this->assertSame($there->id, $a->fresh()->folder_id);
        $this->assertSame($there->id, $b->fresh()->folder_id);
        $this->assertSame($there->id, $sub->fresh()->parent_id);

        $this->postJson(route('drive.selection.undo'), ['undo' => $answer->json('undo')])->assertOk()->assertJsonPath('done', 3);

        $this->assertNull($a->fresh()->folder_id);
        $this->assertSame($here->id, $b->fresh()->folder_id);
        $this->assertSame($here->id, $sub->fresh()->parent_id);
    }

    public function test_a_move_into_a_folder_chosen_or_inside_one_is_refused_whole()
    {
        $user = User::factory()->create();
        $trip = $this->folder($user, 'Trip');
        $day = $this->folder($user, 'Day 1', $trip);
        $loose = $this->file($user, null, 'loose.txt');

        $this->actingAs($user)->postJson(route('drive.selection.move'), [...self::chosen([$loose], [$trip]), 'to' => $trip->ref_id])
            ->assertUnprocessable()
            ->assertJsonPath('errors.to.0', '“Trip” is one of those chosen: a folder can’t go into itself.');

        $this->postJson(route('drive.selection.move'), [...self::chosen([$loose], [$trip]), 'to' => $day->ref_id])
            ->assertUnprocessable()
            ->assertJsonPath('errors.to.0', '“Day 1” is inside “Trip”, one of those chosen: a folder can’t go into itself.');

        // Nothing moved halfway
        $this->assertNull($loose->fresh()->folder_id);
        $this->assertNull($trip->fresh()->parent_id);
    }

    public function test_what_is_not_in_this_drive_is_left_out_and_said()
    {
        $user = User::factory()->create();
        $mine = $this->file($user, null, 'mine.txt');
        $also = $this->file($user, null, 'also.txt');
        $theirs = $this->file(User::factory()->create(), null, 'theirs.txt');
        $theirFolder = DriveFolder::factory()->create();

        $this->actingAs($user)->postJson(route('drive.selection.trash'), self::chosen([$mine, $also, $theirs], [$theirFolder]))
            ->assertOk()
            ->assertJsonPath('done', 2)
            ->assertJsonPath('skipped', 2)
            ->assertJsonPath('message', 'Moved 2 items to the trash. 2 left out: they aren’t in this Drive any more.');

        $this->assertSoftDeleted($mine);
        $this->assertSoftDeleted($also);
        $this->assertNotSoftDeleted($theirs);
        $this->assertModelExists($theirFolder);
    }

    public function test_a_viewer_changes_nothing_but_may_download_and_an_editor_may_do_all()
    {
        $owner = User::factory()->create();
        $project = Project::start($owner, 'Team');
        $viewer = User::factory()->create();
        $editor = User::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $project->members()->attach($editor, ['role' => Project::EDITOR]);
        $folder = $this->folder($project, 'Shared');
        $one = $this->file($project, null, 'one.txt', 'one');
        $two = $this->file($project, $folder, 'two.txt', 'two');
        $asked = self::chosen([$one], [$folder]);

        foreach (['move' => ['to' => null], 'trash' => [], 'restore' => [], 'forever' => []] as $action => $more) {
            $this->actingAs($viewer)->postJson(route("projects.drive.selection.{$action}", $project), [...$asked, ...$more])
                ->assertForbidden()
                ->assertJsonPath('message', 'You can only look in this Drive: nothing was changed.');
        }

        $this->assertNotSoftDeleted($one);
        $this->assertModelExists($folder);

        // Looking includes downloading
        $url = $this->postJson(route('projects.drive.selection.zip', $project), $asked)->assertOk()->json('url');
        $this->assertSame(['Team - Drive - 2 items/Shared/two.txt' => 'two', 'Team - Drive - 2 items/one.txt' => 'one'], $this->unzip($this->get($url)->assertOk()));

        $this->actingAs($editor)->postJson(route('projects.drive.selection.trash', $project), $asked)->assertOk()->assertJsonPath('done', 2);
        $this->assertSoftDeleted($one);
        $this->assertSoftDeleted($two);
    }

    public function test_trash_then_undo_brings_back_the_same_files_in_the_same_folders()
    {
        $user = User::factory()->create();
        $trip = $this->folder($user, 'Trip');
        $day = $this->folder($user, 'Day 1', $trip);
        $kept = $this->folder($user, 'Kept');
        $plan = $this->file($user, $trip, 'plan.txt', 'the plan');
        $walk = $this->file($user, $day, 'walk.txt', 'the walk');
        $note = $this->file($user, $kept, 'note.txt', 'a note');
        $already = $this->file($user, $day, 'old.txt', 'old');
        $already->delete();

        // A file inside a folder chosen is chosen twice over: done once
        $answer = $this->actingAs($user)->postJson(route('drive.selection.trash'), self::chosen([$note, $walk], [$trip]))
            ->assertOk()
            ->assertJsonPath('done', 3)
            ->assertJsonPath('message', 'Moved 3 items to the trash.');

        $this->assertModelMissing($trip);
        $this->assertModelMissing($day);
        $this->assertSoftDeleted($plan);
        $this->assertSoftDeleted($walk);
        $this->assertSoftDeleted($note);
        // The bytes wait with them
        Storage::disk(DriveFile::DISK)->assertExists([$plan->path, $walk->path, $note->path]);

        $this->postJson(route('drive.selection.undo'), ['undo' => $answer->json('undo')])->assertOk()->assertJsonPath('done', 5);

        // The folders as they were, by their own links, one in the other
        $tripNow = DriveFolder::query()->where('ref_id', $trip->ref_id)->firstOrFail();
        $dayNow = DriveFolder::query()->where('ref_id', $day->ref_id)->firstOrFail();
        $this->assertSame(['Trip', null, $user->id], [$tripNow->name, $tripNow->parent_id, $tripNow->user_id]);
        $this->assertSame(['Day 1', $tripNow->id], [$dayNow->name, $dayNow->parent_id]);

        $this->assertSame($tripNow->id, $plan->fresh()->folder_id);
        $this->assertSame($dayNow->id, $walk->fresh()->folder_id);
        $this->assertSame($kept->id, $note->fresh()->folder_id);
        $this->assertSame('the walk', Storage::disk(DriveFile::DISK)->get($walk->fresh()->path));
        // What was in the trash before stays there
        $this->assertSoftDeleted($already);
        $this->get(route('drive.index', ['folder' => $dayNow->ref_id]))->assertInertia(fn ($page) => $page->has('files', 1)->where('files.0.name', 'walk.txt'));
    }

    public function test_the_trash_puts_back_and_lets_go_of_several_at_once()
    {
        $user = User::factory()->create();
        $folder = $this->folder($user, 'Docs');
        $back = $this->file($user, $folder, 'back.txt');
        $also = $this->file($user, null, 'also.txt');
        $gone = $this->file($user, null, 'gone.txt');
        $out = $this->file($user, null, 'out.txt');
        collect([$back, $also, $gone])->each->delete();

        $answer = $this->actingAs($user)->postJson(route('drive.selection.restore'), self::chosen([$back, $also, $out]))
            ->assertOk()
            ->assertJsonPath('done', 2)
            ->assertJsonPath('message', 'Put back 2 items. 1 left out: they aren’t in this Drive any more.');
        $this->assertSame($folder->id, $back->fresh()->folder_id);
        $this->assertNotSoftDeleted($also);

        // Undone, they wait in the trash again
        $this->postJson(route('drive.selection.undo'), ['undo' => $answer->json('undo')])->assertOk();
        $this->assertSoftDeleted($back);

        $this->postJson(route('drive.selection.forever'), self::chosen([$back, $gone]))
            ->assertOk()
            ->assertJsonPath('done', 2)
            ->assertJsonPath('undo', null);
        $this->assertModelMissing($back);
        $this->assertModelMissing($gone);
        Storage::disk(DriveFile::DISK)->assertMissing([$back->path, $gone->path]);
        // Only what is in the trash goes for good
        $this->postJson(route('drive.selection.forever'), self::chosen([$out]))->assertOk()->assertJsonPath('done', 0);
        $this->assertModelExists($out);
    }

    public function test_the_zip_holds_what_was_chosen_as_it_sits()
    {
        $user = User::factory()->create();
        $trip = $this->folder($user, 'Trip');
        $day = $this->folder($user, 'Day 1', $trip);
        $this->folder($user, 'Elsewhere');
        $plan = $this->file($user, $trip, 'plan.txt', 'the plan');
        $this->file($user, $day, 'walk.mp4', 'film', 'video');
        $loose = $this->file($user, null, 'loose.txt', 'loose');
        $same = $this->file($user, null, 'loose.txt', 'another');
        $this->file($user, null, 'not chosen.txt', 'no');

        $answer = $this->actingAs($user)->postJson(route('drive.selection.zip'), self::chosen([$loose, $same, $plan], [$trip]))
            ->assertOk()
            ->assertJsonPath('count', 4);
        $this->assertStringStartsWith('/drive/zip?pick=', $answer->json('url'));

        $response = $this->get($answer->json('url'))->assertOk()->assertHeader('Content-Type', 'application/zip');
        $this->assertStringContainsString('filename="Drive - 4 items.zip"', $response->headers->get('Content-Disposition'));
        $files = $this->unzip($response);
        ksort($files);
        $this->assertSame([
            'Drive - 4 items/Trip/Day 1/walk.mp4' => 'film',
            'Drive - 4 items/Trip/plan.txt' => 'the plan',
            'Drive - 4 items/loose (2).txt' => 'another',
            'Drive - 4 items/loose.txt' => 'loose',
        ], $files);

        // Only for whoever chose it
        $this->actingAs(User::factory()->create())->get($answer->json('url'))->assertNotFound();
    }

    public function test_one_request_takes_at_most_its_maximum_and_at_least_one()
    {
        $user = User::factory()->create();
        $refs = array_map(fn (int $n) => "r{$n}", range(1, Selection::MAX + 1));

        $this->actingAs($user)->postJson(route('drive.selection.trash'), ['files' => $refs])->assertUnprocessable()->assertJsonValidationErrors('files');
        $this->postJson(route('drive.selection.trash'), ['files' => array_slice($refs, 0, 300), 'folders' => array_slice($refs, 0, 201)])->assertUnprocessable()->assertJsonValidationErrors('files');
        $this->postJson(route('drive.selection.trash'), [])->assertUnprocessable()->assertJsonValidationErrors('files');
    }

    public function test_an_undo_is_only_for_whoever_did_it_where_they_did_it_and_not_too_late()
    {
        $user = User::factory()->create();
        $file = $this->file($user, null, 'a.txt');
        $token = $this->actingAs($user)->postJson(route('drive.selection.trash'), self::chosen([$file]))->json('undo');

        $this->actingAs(User::factory()->create())->postJson(route('drive.selection.undo'), ['undo' => $token])->assertUnprocessable();
        $this->actingAs($user)->postJson(route('drive.selection.undo'), ['undo' => 'made up'])->assertUnprocessable();
        $project = Project::start($user, 'Team');
        $this->postJson(route('projects.drive.selection.undo', $project), ['undo' => $token])->assertUnprocessable();

        $this->travel(Selection::UNDO_MINUTES + 1)->minutes();
        $this->postJson(route('drive.selection.undo'), ['undo' => $token])->assertUnprocessable()->assertJsonPath('errors.undo.0', 'That was too long ago to undo.');
        $this->assertSoftDeleted($file);
    }
}
