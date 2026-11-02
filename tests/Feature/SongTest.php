<?php

namespace Tests\Feature;

use App\Events\SongChanged;
use App\Models\Music\Song;
use App\Models\Music\SongFolder;
use App\Models\Project;
use App\Models\User;
use App\Support\Apps;
use App\Support\Music\SongContent;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class SongTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_new_song_starts_with_drums_and_a_piano_and_opens()
    {
        $user = User::factory()->create();
        $folder = SongFolder::factory()->for($user)->create(['name' => 'Demos']);

        $this->actingAs($user)->post(route('songs.store'), ['folder' => $folder->ref_id])
            ->assertRedirect(route('songs.show', $song = $user->songs()->sole()));

        $this->assertSame('New song', $song->title);
        $this->assertSame($folder->id, $song->folder_id);
        $this->assertSame(['drums', 'notes'], array_column($song->content['tracks'], 'kind'));

        $this->get(route('songs.show', $song))->assertInertia(fn (Assert $page) => $page
            ->component('songs/Show')
            ->where('song.content.tempo', 100)
            ->where('song.content.tracks.0.instrument', 'kit')
            ->where('editable', true)
            ->where('breadcrumbs.0.name', 'Demos'));
    }

    public function test_the_list_says_how_many_tracks_and_how_long_and_finds_one_by_its_title()
    {
        $user = User::factory()->create();
        Song::factory()->for($user)->create(['title' => 'Morning groove']);
        Song::factory()->for($user)->create(['title' => 'Late night']);
        Song::factory()->create();

        // Four bars of four beats at 100 a minute: 9.6 seconds
        $this->actingAs($user)->get(route('songs.index', ['q' => 'groove']))->assertInertia(fn (Assert $page) => $page
            ->component('songs/Index')
            ->has('songs', 1)
            ->where('songs.0.title', 'Morning groove')
            ->where('songs.0.summary', '2 tracks · 0:10'));
    }

    public function test_saving_keeps_only_what_a_song_holds_within_its_bounds_and_tells_others()
    {
        Event::fake([SongChanged::class]);
        $user = User::factory()->create();
        $song = Song::factory()->for($user)->create();

        $this->actingAs($user)->patchJson(route('songs.update', $song), [
            'revision' => $song->revision,
            'content' => [
                'tempo' => 999,
                'bars' => 0,
                'key' => 'H',
                'scale' => 'minor',
                'secret' => 'kept out',
                'tracks' => [
                    ['id' => 'a', 'kind' => 'drums', 'instrument' => 'tuba', 'volume' => 40, 'reverb' => 3, 'notes' => [
                        ['p' => 38, 't' => 1, 'd' => 0.25, 'v' => 2],
                        ['p' => 36, 't' => 0],
                        ['p' => 'x', 't' => 0],
                    ]],
                    ['id' => 'a', 'kind' => 'audio', 'takes' => [['file' => 'k3x9m2p7qa', 'at' => 4, 'length' => 3.5], ['file' => '../etc']]],
                    ['kind' => 'theremin', 'instrument' => 'bass'],
                ],
            ],
        ])->assertOk()->assertJsonPath('revision', 1);

        $content = $song->fresh()->content;
        $this->assertSame(300, (int) $content['tempo']);
        $this->assertSame(1, $content['bars']);
        $this->assertArrayNotHasKey('secret', $content);
        $this->assertSame(['C', 'minor'], [$content['key'], $content['scale']]);

        [$drums, $audio, $notes] = $content['tracks'];
        $this->assertSame(['kit', 6.0, 1.0, 0.0], [$drums['instrument'], (float) $drums['volume'], (float) $drums['reverb'], (float) $drums['delay']]);
        // In time order, the loudness kept within 0 to 1, a note with no pitch left out
        $this->assertSame([36, 38], array_column($drums['notes'], 'p'));
        $this->assertSame(1, (int) $drums['notes'][1]['v']);
        // A second track with the same id is given its own
        $this->assertSame('ax', $audio['id']);
        $this->assertSame(['k3x9m2p7qa'], array_column($audio['takes'], 'file'));
        $this->assertSame([4.0, 0.0, 3.5], [(float) $audio['takes'][0]['at'], (float) $audio['takes'][0]['offset'], (float) $audio['takes'][0]['length']]);
        $this->assertSame(['notes', 'bass', 't3'], [$notes['kind'], $notes['instrument'], $notes['id']]);

        Event::assertDispatched(SongChanged::class, fn (SongChanged $event) => $event->change === 'saved');
    }

    public function test_a_save_from_an_older_copy_is_refused_with_what_is_there_now()
    {
        $user = User::factory()->create(['name' => 'Ploy']);
        $song = Song::factory()->for($user)->create(['title' => 'Kept']);
        $this->actingAs($user);
        $song->update(['title' => 'Changed since']);

        $this->patchJson(route('songs.update', $song), ['revision' => 0, 'title' => 'Mine'])
            ->assertConflict()
            ->assertJsonPath('song.title', 'Changed since')
            ->assertJsonPath('song.edited_by', 'Ploy');
        $this->assertSame('Changed since', $song->fresh()->title);
    }

    public function test_in_a_project_its_members_play_it_and_only_its_editors_change_it()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        $song = (new Song(['title' => 'Band', 'content' => SongContent::starter()]))->ownedBy($project, $owner);
        $song->save();

        $this->actingAs($viewer)->get(route('songs.show', $song))->assertInertia(fn (Assert $page) => $page->where('editable', false));
        $this->patchJson(route('songs.update', $song), ['title' => 'Mine'])->assertForbidden();
        $this->post(route('projects.songs.store', $project))->assertForbidden();

        $this->actingAs(User::factory()->create())->get(route('songs.show', $song))->assertForbidden();

        $this->actingAs($owner)->delete(route('songs.destroy', $song))->assertRedirect(route('projects.songs.index', $project));
        $this->assertModelMissing($song);
    }

    public function test_a_note_plays_what_a_song_holds_for_whoever_may_hear_it()
    {
        $user = User::factory()->create();
        $song = Song::factory()->for($user)->create(['title' => 'Groove']);

        $this->actingAs($user)->getJson(route('songs.content', $song))
            ->assertOk()
            ->assertJsonPath('title', 'Groove')
            ->assertJsonPath('content.tracks.0.kind', 'drums')
            ->assertJsonPath('summary', '2 tracks · 0:10');

        $this->actingAs(User::factory()->create())->getJson(route('songs.content', $song))->assertForbidden();
    }

    public function test_music_is_an_app_of_ones_own_space()
    {
        $this->assertContains('music', Apps::keys());
    }
}
