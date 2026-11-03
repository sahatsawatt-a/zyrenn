<?php

namespace Tests\Feature;

use App\Models\Drive\DriveFile;
use App\Models\Exercise\Exercise;
use App\Models\Exercise\ExerciseFolder;
use App\Models\Project;
use App\Models\User;
use App\Support\Exercise\Guest;
use App\Support\Exercise\Questions;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ExerciseFolderShareTest extends TestCase
{
    use RefreshDatabase;

    private const QUESTION = [['id' => 'q1', 'kind' => 'truefalse', 'prompt' => 'True?', 'answer' => true]];

    protected function setUp(): void
    {
        parent::setUp();

        $this->withoutVite();
    }

    private function folder(User $owner, string $name = 'CFA', ?ExerciseFolder $parent = null): ExerciseFolder
    {
        $folder = new ExerciseFolder(['name' => $name, 'parent_id' => $parent?->id]);
        $folder->ownedBy($owner, $owner)->save();

        return $folder;
    }

    private function exercise(User $owner, ?ExerciseFolder $folder, string $title = 'Quant', array $questions = self::QUESTION): Exercise
    {
        $exercise = (new Exercise(['title' => $title, 'intro' => '']))->ownedBy($owner, $owner);
        $exercise->folder_id = $folder?->id;
        $exercise->questions = Questions::clean($questions);
        $exercise->save();

        return $exercise;
    }

    /** The folder switched on: its secret, from its link. */
    private function share(User $owner, ExerciseFolder $folder): string
    {
        $url = (string) $this->actingAs($owner)->postJson(route('exercise-folders.share.store', $folder))->assertOk()->json('url');
        $this->assertMatchesRegularExpression('#/shared/exercise-folders/[A-Za-z0-9]{40}$#', $url);
        auth()->logout();

        return basename($url);
    }

    public function test_only_those_who_may_change_a_folder_share_it(): void
    {
        $owner = User::factory()->create();
        $folder = $this->folder($owner);

        $this->actingAs(User::factory()->create())->postJson(route('exercise-folders.share.store', $folder))->assertForbidden();
        $this->assertNull($folder->refresh()->share_token);

        $viewer = User::factory()->create();
        $project = Project::factory()->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $held = new ExerciseFolder(['name' => 'Theirs']);
        $held->ownedBy($project, $owner)->save();
        $this->actingAs($viewer)->postJson(route('exercise-folders.share.store', $held))->assertForbidden();
    }

    public function test_its_page_lists_what_it_holds_and_each_opens_to_do_as_a_guest(): void
    {
        $owner = User::factory()->create();
        $folder = $this->folder($owner);
        $inner = $this->folder($owner, 'Mock', $folder);
        $quant = $this->exercise($owner, $folder);
        $mock = $this->exercise($owner, $inner, 'Mock 1');
        $outside = $this->exercise($owner, null, 'Not in it');
        $token = $this->share($owner, $folder);

        $this->get(route('exercise-folders.public', $token))->assertOk()
            ->assertHeader('X-Robots-Tag', 'noindex, nofollow')
            ->assertInertia(fn (Assert $page) => $page->component('exercises/SharedFolder')
                ->where('title', 'CFA')
                ->has('exercises', 2)
                ->where('exercises.0.title', 'Quant')
                ->where('exercises.0.questions', 1)
                ->where('exercises.0.path', null)
                ->where('exercises.1.path', 'Mock'));

        $address = "{$token}-{$quant->ref_id}";
        $this->get(route('exercises.public', $address))->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('exercises/Shared')
                ->where('title', 'Quant')
                ->where('folder.title', 'CFA')
                ->missing('doing.questions.0.answer'));
        $this->get(route('exercises.public', "{$token}-{$mock->ref_id}"))->assertOk();
        $this->get(route('exercises.public', "{$token}-{$outside->ref_id}"))->assertNotFound();

        // One name for the whole folder, and the try is kept for its owner
        $this->withCredentials();
        $cookie = $this->postJson(route('exercises.public.guest', $address), ['name' => 'Ann'])->assertOk()
            ->getCookie(Guest::COOKIE)?->getValue();
        $this->assertNotEmpty($cookie);
        $this->withCookie(Guest::COOKIE, (string) $cookie)->get(route('exercises.public', "{$token}-{$mock->ref_id}"))
            ->assertInertia(fn (Assert $page) => $page->where('who.name', 'Ann'));

        $attempt = $this->withCookie(Guest::COOKIE, (string) $cookie)->postJson(route('exercises.public.attempts.store', $address))->assertOk()->json('attempt.id');
        $this->withCookie(Guest::COOKIE, (string) $cookie)->postJson(route('exercises.public.attempts.finish', [$address, $attempt]))->assertOk();
        $this->assertSame('Ann', $quant->attempts()->sole()->guest_name);
    }

    public function test_its_link_follows_the_folder_until_told_to_hold_what_it_has(): void
    {
        $owner = User::factory()->create();
        $folder = $this->folder($owner);
        $this->exercise($owner, $folder);
        $token = $this->share($owner, $folder);
        $this->assertTrue($folder->refresh()->share_later);

        $added = $this->exercise($owner, $folder, 'Added later');
        $this->get(route('exercises.public', "{$token}-{$added->ref_id}"))->assertOk();
        $this->get(route('exercise-folders.public', $token))->assertInertia(fn (Assert $page) => $page->has('exercises', 2));

        // Off: what is there now, and not what comes after
        $this->actingAs($owner)->putJson(route('exercise-folders.share.update', $folder), ['later' => false])->assertOk();
        auth()->logout();
        $after = $this->exercise($owner, $folder, 'After');
        $this->get(route('exercises.public', "{$token}-{$added->ref_id}"))->assertOk();
        $this->get(route('exercises.public', "{$token}-{$after->ref_id}"))->assertNotFound();
        $this->get(route('exercise-folders.public', $token))->assertInertia(fn (Assert $page) => $page->has('exercises', 2));

        // On again, it takes that in too
        $this->actingAs($owner)->putJson(route('exercise-folders.share.update', $folder), ['later' => true])->assertOk();
        auth()->logout();
        $this->get(route('exercises.public', "{$token}-{$after->ref_id}"))->assertOk();

        // Moved out is off the link, whatever it was
        $added->folder_id = null;
        $added->saveQuietly();
        $this->get(route('exercises.public', "{$token}-{$added->ref_id}"))->assertNotFound();

        // Switched off and on again, it follows again
        $this->actingAs($owner)->putJson(route('exercise-folders.share.update', $folder), ['later' => false])->assertOk();
        $this->actingAs($owner)->deleteJson(route('exercise-folders.share.destroy', $folder))->assertOk();
        auth()->logout();
        $this->share($owner, $folder);
        $this->assertTrue($folder->refresh()->share_later);
    }

    public function test_its_link_and_an_exercises_own_leave_each_other_alone(): void
    {
        $owner = User::factory()->create();
        $folder = $this->folder($owner);
        $exercise = $this->exercise($owner, $folder);

        $own = basename((string) $this->actingAs($owner)->postJson(route('exercises.share.store', $exercise))->json('url'));
        $token = $this->share($owner, $folder);

        $this->assertSame($own, $exercise->refresh()->share_token);
        $this->get(route('exercises.public', $own))->assertOk()->assertInertia(fn (Assert $page) => $page->where('folder', null));

        $this->actingAs($owner)->deleteJson(route('exercise-folders.share.destroy', $folder))->assertOk();
        auth()->logout();
        $this->assertSame($own, $exercise->refresh()->share_token);
        $this->get(route('exercises.public', $own))->assertOk();
        $this->get(route('exercise-folders.public', $token))->assertNotFound();
        $this->get(route('exercises.public', "{$token}-{$exercise->ref_id}"))->assertNotFound();

        // On again it is a new link, and an exercise's own going off doesn't touch it
        $again = $this->share($owner, $folder);
        $this->assertNotSame($token, $again);
        $this->actingAs($owner)->deleteJson(route('exercises.share.destroy', $exercise))->assertOk();
        auth()->logout();
        $this->assertNull($exercise->refresh()->share_token);
        $this->get(route('exercises.public', "{$again}-{$exercise->ref_id}"))->assertOk();
    }

    public function test_a_picture_shows_through_the_folder_link_and_only_what_it_shows(): void
    {
        Storage::fake(DriveFile::DISK);
        $owner = User::factory()->create();
        $folder = $this->folder($owner);
        $shown = DriveFile::store(UploadedFile::fake()->image('a.png', 40, 30), $owner);
        $hidden = DriveFile::store(UploadedFile::fake()->image('b.png', 40, 30), $owner);
        $exercise = $this->exercise($owner, $folder, 'Pictures', [[...self::QUESTION[0], 'prompt' => "![a](/drive/files/{$shown->ref_id})"]]);
        $token = $this->share($owner, $folder);
        $address = "{$token}-{$exercise->ref_id}";

        $this->get(route('exercises.public', $address))->assertInertia(fn (Assert $page) => $page->where(
            'doing.questions.0.prompt.content.0.attrs.src',
            "/shared/exercises/{$address}/files/{$shown->ref_id}",
        ));
        $this->get("/shared/exercises/{$address}/files/{$shown->ref_id}")->assertOk();
        $this->get("/shared/exercises/{$address}/files/{$hidden->ref_id}")->assertNotFound();
    }

    public function test_share_links_use_the_public_address_when_there_is_one(): void
    {
        $owner = User::factory()->create();
        $folder = $this->folder($owner);
        $exercise = $this->exercise($owner, $folder);

        config(['services.workflows.public_url' => 'https://out.example/']);
        $this->assertStringStartsWith('https://out.example/shared/exercise-folders/', (string) $this->actingAs($owner)->postJson(route('exercise-folders.share.store', $folder))->json('url'));
        $this->assertStringStartsWith('https://out.example/shared/exercises/', (string) $this->actingAs($owner)->postJson(route('exercises.share.store', $exercise))->json('url'));

        config(['services.workflows.public_url' => '']);
        $this->assertStringStartsWith(url('/shared/exercises/'), (string) $exercise->refresh()->shareUrl());
    }

    public function test_the_list_page_offers_it_only_to_those_who_may_change_it(): void
    {
        $owner = User::factory()->create();
        $folder = $this->folder($owner);

        $this->actingAs($owner)->get(route('exercises.index', ['folder' => $folder->ref_id]))
            ->assertInertia(fn (Assert $page) => $page->where('folderShare.ref_id', $folder->ref_id)->where('folderShare.url', null)->where('folderShare.later', false));
        $this->actingAs($owner)->get(route('exercises.index'))
            ->assertInertia(fn (Assert $page) => $page->where('folderShare', null));
    }
}
