<?php

namespace Tests\Feature;

use App\Models\Music\SongPattern;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SongPatternTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_pattern_is_saved_by_name_listed_and_saved_over()
    {
        $user = User::factory()->create();

        $this->actingAs($user)->postJson(route('song-patterns.store'), ['kind' => 'strum', 'name' => 'Push', 'text' => 'D--U-UDU', 'intensity' => 0.7])
            ->assertCreated()
            ->assertJsonPath('pattern.text', 'D--U-UDU')
            ->assertJsonPath('pattern.intensity', 0.7);
        $this->postJson(route('song-patterns.store'), ['kind' => 'strum', 'name' => 'Push', 'text' => 'DDUU'])->assertCreated();

        $this->getJson(route('song-patterns.index'))
            ->assertJsonCount(1, 'patterns')
            ->assertJsonPath('patterns.0.text', 'DDUU');
        $this->postJson(route('song-patterns.store'), ['kind' => 'banjo', 'name' => 'x', 'text' => 'D'])->assertUnprocessable();
    }

    public function test_a_projects_patterns_are_its_members_and_only_its_editors_change_them()
    {
        $owner = User::factory()->create();
        $viewer = User::factory()->create();
        $project = Project::factory()->withMember($owner, Project::OWNER)->create();
        $project->members()->attach($viewer, ['role' => Project::VIEWER]);

        $this->actingAs($owner)->postJson(route('projects.song-patterns.store', $project), ['kind' => 'pick', 'name' => 'Ours', 'text' => 'T 3 2 1'])->assertCreated();
        $pattern = SongPattern::query()->sole();

        $this->actingAs($viewer)->getJson(route('projects.song-patterns.index', $project))->assertJsonPath('patterns.0.name', 'Ours');
        $this->postJson(route('projects.song-patterns.store', $project), ['kind' => 'pick', 'name' => 'Mine', 'text' => 'T'])->assertForbidden();
        $this->deleteJson(route('song-patterns.destroy', $pattern))->assertForbidden();
        $this->actingAs(User::factory()->create())->deleteJson(route('song-patterns.destroy', $pattern))->assertForbidden();

        $this->actingAs($owner)->deleteJson(route('song-patterns.destroy', $pattern))->assertOk();
        $this->assertModelMissing($pattern);
    }
}
