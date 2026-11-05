<?php

namespace Tests\Feature;

use App\Events\SongChanged;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Songs\CreateSong;
use App\Mcp\Tools\Songs\DeleteSong;
use App\Mcp\Tools\Songs\GetSong;
use App\Mcp\Tools\Songs\ListSongs;
use App\Mcp\Tools\Songs\UpdateSong;
use App\Models\Music\Song;
use App\Models\Music\SongPattern;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Event;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * The song tools: a beat and a bass line written as an assistant would --
 * notes by name, places by bar and beat -- read back a track at a time, and
 * changed a track at a time.
 */
class McpSongsTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_song_is_written_with_notes_by_name_and_read_back_a_track_at_a_time()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateSong::class, [
            'title' => 'Groove',
            'tempo' => 92,
            'bars' => 2,
            'key' => 'E',
            'scale' => 'minor',
            'folder' => 'Demos',
            'tracks' => [
                ['name' => 'Beat', 'kind' => 'drums', 'instrument' => 'electro', 'notes' => [
                    ['p' => 'kick', 'bar' => 1, 'beat' => 1],
                    ['p' => 'snare', 'bar' => 1, 'beat' => 2],
                    ['p' => 'hi-hat', 'bar' => 2, 'beat' => 2.5],
                ]],
                ['name' => 'Bass', 'kind' => 'notes', 'instrument' => 'bass', 'notes' => [
                    ['p' => 'E2', 't' => 0, 'd' => 2],
                    ['p' => 'G2', 't' => 4.5],
                ]],
            ],
        ])->assertStructuredContent(fn (AssertableJson $json) => $json
            ->where('title', 'Groove')
            ->where('folder', 'Demos')
            ->where('tempo', 92)
            ->where('key', 'E')
            ->where('scale', 'minor')
            ->where('tracks.0.name', 'Beat')
            ->where('tracks.0.notes', 3)
            ->where('tracks.1.instrument', 'bass')
            ->etc());

        $song = $user->songs()->sole();

        UserServer::actingAs($user)->tool(GetSong::class, ['ref_id' => $song->ref_id, 'track' => 't1', 'from_bar' => 2])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->has('track.notes', 1)
                ->where('track.notes.0.name', 'closed hi-hat')
                ->where('track.notes.0.t', 5.5)
                ->where('track.notes.0.at', '2.2.5')
                ->etc());

        UserServer::actingAs($user)->tool(GetSong::class, ['ref_id' => $song->ref_id, 'track' => 't2'])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('track.notes.0', ['p' => 40, 'name' => 'E2', 't' => 0, 'at' => '1.1', 'd' => 2, 'v' => 0.8])
                ->where('track.notes.1.d', 1)
                ->etc());

        UserServer::actingAs($user)->tool(ListSongs::class, [])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('songs.0.summary', '2 tracks · 0:05')->etc());
    }

    public function test_a_note_keeps_how_its_pitch_moves()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateSong::class, [
            'title' => 'Bent',
            'tracks' => [[
                'name' => 'Lead',
                'instrument' => 'rockguitar',
                'notes' => [
                    ['p' => 'G5', 't' => 0, 'd' => 2, 'bend' => [[1, 2], [0.25, 2], ['x', 1]], 'vib' => 0.4],
                    ['p' => 'A5', 't' => 2, 'd' => 1, 'vib' => 9],
                    ['p' => 'C6', 't' => 3, 'd' => 1, 'bend' => 'up', 'vib' => 0],
                ],
            ]],
        ])->assertOk();

        $notes = Song::where('user_id', $user->id)->sole()->content['tracks'][0]['notes'];

        $this->assertEquals([[0.25, 2], [1, 2]], $notes[0]['bend']);
        $this->assertEquals(0.4, $notes[0]['vib']);
        $this->assertEquals(2, $notes[1]['vib']);
        $this->assertArrayNotHasKey('bend', $notes[2]);
        $this->assertArrayNotHasKey('vib', $notes[2]);
    }

    public function test_a_noise_track_plays_a_kind_of_noise_and_holds_no_notes()
    {
        $user = User::factory()->create();

        UserServer::actingAs($user)->tool(CreateSong::class, [
            'title' => 'To sleep by',
            'bars' => 2,
            'tracks' => [
                ['name' => 'Rain', 'kind' => 'noise', 'instrument' => 'rain', 'volume' => -12, 'notes' => [['p' => 'C4', 'bar' => 1, 'beat' => 1]]],
                ['name' => 'Hiss', 'kind' => 'noise', 'instrument' => 'piano'],
            ],
        ])->assertOk();

        $made = Song::query()->where('title', 'To sleep by')->sole()->content;
        [$rain, $other] = $made['tracks'];
        // Made to be listened to: no clicks unless asked for
        $this->assertFalse($made['metronome']);

        $this->assertSame(['noise', 'rain', -12, []], [$rain['kind'], $rain['instrument'], $rain['volume'], $rain['notes']]);
        // Not a noise: the first that is
        $this->assertSame('rain', $other['instrument']);

        $song = Song::query()->where('title', 'To sleep by')->sole();
        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tracks' => [['add' => ['name' => 'Deep', 'kind' => 'noise', 'instrument' => 'brown', 'volume' => -20]]],
        ])->assertOk();
        $this->assertSame('brown', $song->fresh()->content['tracks'][2]['instrument']);

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tracks' => [['track' => $rain['id'], 'add_notes' => [['p' => 'C4', 'bar' => 1, 'beat' => 1]]]],
        ])->assertHasErrors();
        $this->assertSame([], $song->fresh()->content['tracks'][0]['notes']);
    }

    public function test_tracks_are_changed_one_at_a_time_and_the_open_page_is_told()
    {
        Event::fake([SongChanged::class]);
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, ['title' => 'Sketch'])->assertOk();
        $song = $user->songs()->sole();

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tempo' => 120,
            'tracks' => [
                ['id' => 'drums', 'add_notes' => [['p' => 'kick', 't' => 0], ['p' => 'kick', 't' => 2], ['p' => 'snare', 't' => 1]]],
                ['id' => 'drums', 'remove_notes' => ['from' => 1, 'to' => 4, 'p' => ['kick']]],
                ['id' => 'piano', 'instrument' => 'pad', 'reverb' => 0.4, 'notes' => [['p' => 'C4', 't' => 0, 'd' => 4]]],
                ['add' => ['name' => 'Lead', 'instrument' => 'lead', 'notes' => [['p' => 72, 'bar' => 2, 'beat' => 1]]]],
            ],
        ])->assertStructuredContent(fn (AssertableJson $json) => $json->where('added', ['t3'])->etc());

        $content = $song->refresh()->content;
        $this->assertEquals(120, $content['tempo']);
        // The kick at 2 went; the one at 0 and the snare stayed
        $this->assertSame([[36, 0.0], [38, 1.0]], array_map(fn ($note) => [$note['p'], (float) $note['t']], $content['tracks'][0]['notes']));
        $this->assertSame(['pad', 0.4], [$content['tracks'][1]['instrument'], (float) $content['tracks'][1]['reverb']]);
        $this->assertSame(4.0, (float) $content['tracks'][2]['notes'][0]['t']);
        Event::assertDispatched(SongChanged::class, fn (SongChanged $event) => $event->change === 'saved');

        UserServer::actingAs($user)->tool(UpdateSong::class, ['ref_id' => $song->ref_id, 'tracks' => [['id' => 't3', 'delete' => true]]])->assertOk();
        $this->assertCount(2, $song->refresh()->content['tracks']);
    }

    public function test_words_to_sing_are_placed_by_bar_and_beat_and_changed_by_range()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, [
            'title' => 'Our song',
            'lyrics' => [['text' => 'First line', 'bar' => 1, 'beat' => 1], ['text' => 'Second  line', 't' => 4], 'Not placed yet'],
        ])->assertStructuredContent(fn (AssertableJson $json) => $json
            // Its answer only counts them: the words are read when asked for
            ->where('lyrics_lines', 3)
            ->missing('lyrics')
            ->etc());
        $song = $user->songs()->sole();

        UserServer::actingAs($user)->tool(GetSong::class, ['ref_id' => $song->ref_id, 'lyrics' => true])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('lyrics.0', ['t' => 0, 'text' => 'First line', 'at' => '1.1'])
                ->where('lyrics.1.text', 'Second line')
                ->where('lyrics.2', ['t' => null, 'text' => 'Not placed yet', 'at' => null])
                ->etc());

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'lyrics' => ['remove' => ['from' => 4, 'to' => 8], 'add' => [['text' => 'Third', 'bar' => 3]]],
        ])->assertOk();

        $this->assertSame(
            // One waiting stays after the line it was written after
            [[0.0, 'First line'], [null, 'Not placed yet'], [8.0, 'Third']],
            array_map(fn ($line) => [$line['t'] === null ? null : (float) $line['t'], $line['text']], $song->refresh()->content['lyrics']),
        );

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'lyrics' => ['set' => [
                ['text' => 'Sung later', 't' => 8, 'part' => 'Chorus'],
                ['text' => 'Waits with it', 'part' => 'Chorus'],
                ['text' => 'Sung first', 't' => 0, 'part' => 'Verse 1'],
            ]],
        ])->assertOk();

        $this->assertSame(
            [['Sung first', 'Verse 1'], ['Sung later', 'Chorus'], ['Waits with it', 'Chorus']],
            array_map(fn ($line) => [$line['text'], $line['part']], $song->refresh()->content['lyrics']),
        );
    }

    public function test_chords_by_name_patterns_over_bars_and_an_empty_vocal_track_are_written_in()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, ['title' => 'Ballad', 'bars' => 8, 'key' => 'F'])->assertOk();
        $song = $user->songs()->sole();

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tracks' => [
                ['id' => 'piano', 'chords' => 'F Dm Bb C', 'style' => 'sustain'],
                ['id' => 'piano', 'chords' => [['bar' => 5, 'chord' => 'Bb'], ['bar' => 7, 'chord' => 'C/E']], 'style' => 'strum'],
                ['id' => 'drums', 'pattern' => ['name' => 'rock', 'from_bar' => 5, 'to_bar' => 8, 'fill' => true]],
                ['add' => ['name' => 'Bass', 'instrument' => 'contrabass', 'chords' => 'F Dm Bb C', 'bass' => true, 'to_bar' => 4]],
                ['add' => ['name' => 'Vocals', 'kind' => 'audio']],
            ],
        ])->assertStructuredContent(fn (AssertableJson $json) => $json->where('added', ['t3', 't4'])->etc());

        [$drums, $piano, $bass, $vocals] = $song->refresh()->content['tracks'];

        // Held a bar each in bars 1 to 4, strummed from bar 5 on
        $first = array_values(array_filter($piano['notes'], fn ($note) => (float) $note['t'] === 0.0));
        $this->assertSame([65, 69, 72], array_column($first, 'p'));
        $this->assertEquals(4, $first[0]['d']);
        $this->assertGreaterThan(20, count(array_filter($piano['notes'], fn ($note) => $note['t'] >= 16)));
        // The rock beat only from bar 5, its fill in bar 8
        $this->assertSame(16.0, (float) min(array_column($drums['notes'], 't')));
        $this->assertGreaterThan(3, count(array_filter($drums['notes'], fn ($note) => $note['p'] === 38 && $note['t'] >= 30)));
        // The bass on each beat, an octave under the chords' bass
        $this->assertSame([41, 41, 41, 41, 38], array_slice(array_column($bass['notes'], 'p'), 0, 5));
        $this->assertSame(['audio', [], 'Vocals'], [$vocals['kind'], $vocals['takes'], $vocals['name']]);

        UserServer::actingAs($user)->tool(UpdateSong::class, ['ref_id' => $song->ref_id, 'tracks' => [['id' => 'piano', 'chords' => 'F Hmaj']]])
            ->assertHasErrors(['"Hmaj" is no chord']);
        UserServer::actingAs($user)->tool(UpdateSong::class, ['ref_id' => $song->ref_id, 'tracks' => [['id' => 'drums', 'pattern' => 'Polka']]])
            ->assertHasErrors(['no pattern "Polka"']);
    }

    public function test_bars_are_copied_and_sections_named()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, ['title' => 'Form', 'bars' => 4])->assertOk();
        $song = $user->songs()->sole();

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tracks' => [
                ['id' => 'drums', 'pattern' => 'Rock'],
                ['id' => 'piano', 'chords' => 'F C', 'to_bar' => 2],
            ],
            'copy' => ['from_bar' => 1, 'to_bar' => 2, 'to' => 5, 'times' => 2, 'tracks' => ['piano']],
            'sections' => [['bar' => 5, 'name' => 'Chorus'], ['bar' => 1, 'name' => 'Verse']],
        ])->assertStructuredContent(fn (AssertableJson $json) => $json
            ->where('bars', 8)
            ->where('sections', [['bar' => 1, 'name' => 'Verse'], ['bar' => 5, 'name' => 'Chorus']])
            ->etc());

        [$drums, $piano] = $song->refresh()->content['tracks'];
        // The chords twice more, from bar 5 and bar 7; the drums left as they were
        $this->assertSame([0.0, 4.0, 16.0, 20.0, 24.0, 28.0], array_values(array_unique(array_map(fn ($n) => (float) $n['t'], $piano['notes']))));
        $this->assertLessThan(16, max(array_column($drums['notes'], 't')));
    }

    public function test_the_tempo_changes_along_the_song_swings_and_notes_are_loosened()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, ['title' => 'Slowing', 'tempo' => 120, 'bars' => 4])->assertOk();
        $song = $user->songs()->sole();

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tempos' => [['bar' => 3, 'bpm' => 60]],
            'swing' => 0.5,
            'tracks' => [['id' => 'piano', 'chords' => 'C G Am F', 'style' => 'block', 'humanize' => ['timing' => 1, 'loudness' => 1]]],
        ])->assertStructuredContent(fn (AssertableJson $json) => $json
            ->where('tempos', [['bar' => 3, 'bpm' => 60, 'ramp' => false]])
            ->where('swing', 0.5)
            // Two bars at 120 (4 s) and two at 60 (8 s)
            ->where('summary', '2 tracks · 0:12')
            ->etc());

        $notes = $song->refresh()->content['tracks'][1]['notes'];
        $this->assertCount(48, $notes);
        // Loosened: not every one on its beat any more
        $this->assertNotEmpty(array_filter($notes, fn ($note) => fmod((float) $note['t'], 1.0) !== 0.0));
        // Never out of the bar it was written in, nor past the song's end
        foreach ($notes as $at => $note) {
            $this->assertSame(intdiv($at, 12), (int) floor($note['t'] / 4), "note {$at} at {$note['t']}");
            $this->assertLessThan(16, $note['t']);
        }
    }

    public function test_chords_are_strummed_picked_and_walked_as_a_guitar_and_a_bass_play_them()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, ['title' => 'Acoustic', 'bars' => 4, 'tempo' => 80])->assertOk();
        $song = $user->songs()->sole();
        // One of their own, saved in the app by name
        (new SongPattern(['kind' => 'strum', 'name' => 'My push', 'text' => 'D--U-UDU', 'options' => ['ring' => 'next']]))->ownedBy($user, $user)->save();

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tracks' => [
                ['id' => 'piano', 'instrument' => 'guitar', 'chords' => [
                    ['bar' => 1, 'chord' => 'C'],
                    ['bar' => 2, 'chord' => 'G', 'pick' => 'Travis'],
                    ['bar' => 3, 'chord' => 'Am', 'strum' => 'my push'],
                    ['bar' => 4, 'chord' => 'F'],
                ], 'strum' => 'Ballad', 'intensity' => 0.9],
                ['add' => ['name' => 'Bass', 'instrument' => 'contrabass', 'chords' => 'C G Am F', 'bass_pattern' => 'Walk-up']],
            ],
        ])->assertOk();

        [, $guitar, $bass] = $song->refresh()->content['tracks'];
        // Bar 1 strummed across the C shape, x32010: five strings, low to high
        $this->assertSame([48, 52, 55, 60, 64], array_column(array_slice($guitar['notes'], 0, 5), 'p'));
        $this->assertGreaterThan(0.85, $guitar['notes'][0]['v']);
        // Bar 2 picked, a note at a time on the eighths
        $bar2 = array_values(array_filter($guitar['notes'], fn ($n) => $n['t'] >= 4 && $n['t'] < 8));
        $this->assertCount(8, $bar2);
        // Bar 3 their own, "D--U-UDU": a down on 1, nothing until an up on the and of 2
        $bar3 = array_map(fn ($n) => (float) $n['t'], array_filter($guitar['notes'], fn ($n) => $n['t'] >= 8 && $n['t'] < 12));
        $this->assertEmpty(array_filter($bar3, fn ($t) => $t > 8.2 && $t < 9.5));
        $this->assertNotEmpty(array_filter($bar3, fn ($t) => $t >= 9.5 && $t < 9.6));
        // The bass walks into each next chord: C G C, then a step next to the G below
        $this->assertSame([36, 43, 48, 32], array_column(array_slice($bass['notes'], 0, 4), 'p'));

        UserServer::actingAs($user)->tool(UpdateSong::class, ['ref_id' => $song->ref_id, 'tracks' => [['id' => 'drums', 'chords' => 'C', 'strum' => '---']]])
            ->assertHasErrors(['has nothing to play']);
    }

    public function test_what_cant_be_read_is_refused_by_name_and_nothing_changes()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, ['title' => 'Sketch'])->assertOk();
        $song = $user->songs()->sole();
        $before = $song->content;

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'tempo' => 140,
            'tracks' => [['id' => 'piano', 'notes' => [['p' => 'H9', 't' => 0]]]],
        ])->assertHasErrors(['change 1: note 1 has no pitch']);

        UserServer::actingAs($user)->tool(UpdateSong::class, ['ref_id' => $song->ref_id, 'tracks' => [['id' => 'nope', 'mute' => true]]])
            ->assertHasErrors(['no track "nope". Its tracks: drums, piano.']);

        $this->assertEquals($before, $song->refresh()->content);
    }

    public function test_a_viewer_of_a_project_reads_its_songs_and_changes_none()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);
        UserServer::actingAs($owner)->tool(CreateSong::class, ['title' => 'Band', 'project' => $project->ref_id])->assertOk();
        $song = Song::query()->sole();

        UserServer::actingAs($viewer)->tool(GetSong::class, ['ref_id' => $song->ref_id, 'project' => $project->ref_id])->assertOk();
        UserServer::actingAs($viewer)->tool(UpdateSong::class, ['ref_id' => $song->ref_id, 'project' => $project->ref_id, 'tempo' => 60])->assertHasErrors();
        UserServer::actingAs($viewer)->tool(DeleteSong::class, ['ref_id' => $song->ref_id, 'project' => $project->ref_id])->assertHasErrors();
        $this->assertModelExists($song);
    }

    public function test_a_song_is_mixed_and_its_sound_check_read_back()
    {
        $user = User::factory()->create();
        UserServer::actingAs($user)->tool(CreateSong::class, ['title' => 'Mix', 'bars' => 16]);
        $song = $user->songs()->sole();
        $before = $song->content;

        // A song not mixed has nothing new in it
        $this->assertArrayNotHasKey('fx', $before);
        $this->assertArrayNotHasKey('master', $before);
        $this->assertArrayNotHasKey('eq', $before['tracks'][1]);

        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'master' => -3,
            'fx' => ['room' => 1.2, 'echo' => 0.5, 'repeats' => 2],
            'tracks' => [[
                'id' => 'piano',
                'eq' => ['low' => -6, 'high' => 99],
                'comp' => 0.4,
                'duck' => 0.5,
                'levels' => [['bar' => 9, 'db' => 0], ['bar' => 1, 'db' => -9], ['bar' => 1, 'db' => -12], ['bar' => 500, 'db' => -99]],
            ]],
        ])->assertOk();

        $content = $song->refresh()->content;
        $piano = $content['tracks'][1];
        $this->assertEquals(-3, $content['master']);
        $this->assertEquals(['room' => 1.2, 'echo' => 0.5, 'repeats' => 0.9], $content['fx']);
        $this->assertEquals(['low' => -6, 'mid' => 0, 'high' => 15], $piano['eq']);
        $this->assertEquals(0.4, $piano['comp']);
        $this->assertEquals(0.5, $piano['duck']);
        $this->assertEquals([['bar' => 1, 'db' => -12], ['bar' => 9, 'db' => 0], ['bar' => 17, 'db' => -60]], $piano['levels']);

        // Only the echo said: the room stays. Flat and none take them away.
        UserServer::actingAs($user)->tool(UpdateSong::class, [
            'ref_id' => $song->ref_id,
            'fx' => ['echo' => 1],
            'tracks' => [['id' => 'piano', 'eq' => ['low' => 0], 'comp' => 0, 'levels' => []]],
        ])->assertOk();

        $content = $song->refresh()->content;
        $this->assertEquals(['room' => 1.2, 'echo' => 1, 'repeats' => 0.9], $content['fx']);
        $this->assertArrayNotHasKey('eq', $content['tracks'][1]);
        $this->assertArrayNotHasKey('comp', $content['tracks'][1]);
        $this->assertArrayNotHasKey('levels', $content['tracks'][1]);

        // The check the page measured is what an assistant reads
        $this->actingAs($user)->patchJson(route('songs.update', $song), [
            'revision' => $song->revision,
            'content' => [...$content, 'check' => [
                'at' => '2026-11-05T05:00:00Z',
                'of' => 'abc',
                'peak' => 0.8,
                'rms' => -21.4,
                'tracks' => [['id' => 'piano', 'name' => 'Piano', 'peak' => 0.8, 'rms' => -21.4, 'secret' => 'no']],
                'sections' => [],
                'notes' => [['level' => 'problem', 'text' => 'Claps may be hard to hear.', 'track' => 'piano', 'secret' => 'no']],
            ]],
        ])->assertOk();

        UserServer::actingAs($user)->tool(GetSong::class, ['ref_id' => $song->ref_id])
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('master', -3)
                ->where('check.rms', -21.4)
                ->where('check.notes.0', ['level' => 'problem', 'text' => 'Claps may be hard to hear.', 'track' => 'piano'])
                ->missing('check.tracks.0.secret')
                ->etc());
    }
}
