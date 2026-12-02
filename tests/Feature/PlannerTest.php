<?php

namespace Tests\Feature;

use App\Models\Agent\Agent;
use App\Models\Connection;
use App\Models\Planner\Post;
use App\Models\Project;
use App\Models\User;
use App\Support\Apps;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as Sent;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * The content planner (#198): a project's posts, written once and for each
 * platform, checked against what each takes, approved and scheduled.
 */
class PlannerTest extends TestCase
{
    use RefreshDatabase;

    private User $owner;

    private Project $project;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create();
        $this->project = Project::factory()->withMember($this->owner)->create();
    }

    private function member(string $role): User
    {
        $user = User::factory()->create();
        $this->project->members()->attach($user, ['role' => $role]);

        return $user;
    }

    private function planned(array $values = []): Post
    {
        return Post::factory()->for($this->project)->create($values);
    }

    public function test_the_planner_shows_the_projects_posts_by_time()
    {
        $later = $this->planned(['title' => 'Later', 'at' => now()->addDays(5)]);
        $sooner = $this->planned(['title' => 'Sooner', 'at' => now()->addDay()]);
        $this->planned()->forceFill(['project_id' => Project::factory()->create()->id])->save();

        $this->actingAs($this->member('viewer'))
            ->get(route('projects.planner.index', $this->project))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->component('planner/Index')
                ->where('posts.0.ref_id', $sooner->ref_id)
                ->where('posts.1.ref_id', $later->ref_id)
                ->has('posts', 2)
                ->where('posts.0.versions.facebook', ['on' => true, 'text' => ''])
                ->where('posts.0.versions.threads', ['on' => false, 'text' => '']));

        // Not in the project: not its planner
        $this->actingAs(User::factory()->create())->get(route('projects.planner.index', $this->project))->assertForbidden();
    }

    public function test_a_post_is_made_as_a_draft_and_saved_as_it_is_typed()
    {
        $made = $this->actingAs($this->owner)
            ->postJson(route('projects.planner.posts.store', $this->project), ['at' => '2026-12-01T03:00:00Z'])
            ->assertCreated()
            ->json('post');

        $this->assertSame(['draft', true, true, false], [$made['status'], $made['versions']['facebook']['on'], $made['versions']['instagram']['on'], $made['versions']['linkedin']['on']]);
        $post = Post::where('ref_id', $made['ref_id'])->sole();
        $this->assertSame($this->owner->id, $post->created_by);

        $this->actingAs($this->owner)
            ->patchJson(route('projects.planner.posts.update', [$this->project, $post]), [
                'text' => 'Autumn is here.',
                'pictures' => [['src' => '/drive/files/abc123xyz9', 'name' => 'mug.png']],
                'versions' => ['threads' => ['on' => true], 'instagram' => ['text' => 'Autumn. #shop']],
            ])
            ->assertOk()
            ->assertJsonPath('post.text', 'Autumn is here.')
            ->assertJsonPath('post.versions.threads', ['on' => true, 'text' => ''])
            // Only what was sent changed: Instagram stays on
            ->assertJsonPath('post.versions.instagram', ['on' => true, 'text' => 'Autumn. #shop']);

        // A picture is one in the Drive or an https link, nothing else
        $this->actingAs($this->owner)
            ->patchJson(route('projects.planner.posts.update', [$this->project, $post]), ['pictures' => [['src' => 'javascript:alert(1)']]])
            ->assertJsonValidationErrors('pictures.0.src');
    }

    public function test_a_viewer_reads_the_planner_but_changes_nothing()
    {
        $viewer = $this->member('viewer');
        $post = $this->planned();

        $this->actingAs($viewer)->postJson(route('projects.planner.posts.store', $this->project))->assertForbidden();
        $this->actingAs($viewer)->patchJson(route('projects.planner.posts.update', [$this->project, $post]), ['text' => 'Mine'])->assertForbidden();
        $this->actingAs($viewer)->putJson(route('projects.planner.posts.status', [$this->project, $post]), ['status' => 'approved'])->assertForbidden();
        $this->actingAs($viewer)->deleteJson(route('projects.planner.posts.destroy', [$this->project, $post]))->assertForbidden();
    }

    public function test_it_is_approved_only_when_every_platform_it_goes_to_can_take_it()
    {
        // Instagram needs a picture, and Threads takes 500 letters
        $post = $this->planned([
            'text' => str_repeat('a', 600),
            'versions' => ['instagram' => ['on' => true, 'text' => ''], 'threads' => ['on' => true, 'text' => '']],
        ]);
        $this->assertSame([
            'instagram' => ['Instagram needs a picture or a video.'],
            'threads' => ['100 letters too long: Threads takes 500.'],
        ], $post->problems());

        $approve = fn () => $this->actingAs($this->owner)->putJson(route('projects.planner.posts.status', [$this->project, $post]), ['status' => 'approved']);
        $approve()->assertJsonValidationErrors(['status' => "Mend what each platform's tab says first."]);

        // Threads' own words fit, and it has a picture
        $post->update(['pictures' => [['src' => '/drive/files/abc123xyz9', 'name' => 'mug.png']], 'versions' => [...$post->versionsOf(), 'threads' => ['on' => true, 'text' => 'Short']]]);
        $approve()->assertOk()->assertJsonPath('post.status', 'approved');

        // Going nowhere: nothing to approve
        $nowhere = $this->planned(['versions' => []]);
        $this->actingAs($this->owner)->putJson(route('projects.planner.posts.status', [$this->project, $nowhere]), ['status' => 'approved'])
            ->assertJsonValidationErrors(['status' => 'It goes to no platform yet: turn one on.']);
    }

    public function test_several_pictures_go_together_up_to_what_each_platform_takes()
    {
        $pictures = fn (int $count) => array_map(fn (int $n) => ['src' => '/drive/files/pic'.$n.'xyz', 'name' => "Page {$n}.jpg"], range(1, $count));
        $post = $this->planned([
            'text' => 'A carousel',
            'pictures' => $pictures(12),
            'versions' => ['instagram' => ['on' => true, 'text' => ''], 'threads' => ['on' => true, 'text' => ''], 'facebook' => ['on' => true, 'text' => '']],
        ]);

        // Twelve: too many for Instagram and Facebook, not for Threads
        $this->assertSame([
            'facebook' => ['Facebook takes up to 10 pictures in one post, and this has 12.'],
            'instagram' => ['Instagram takes up to 10 pictures in one post, and this has 12.'],
        ], $post->problems());

        // As many as Threads and LinkedIn take, and no more
        $this->actingAs($this->owner)->patchJson(route('projects.planner.posts.update', [$this->project, $post]), ['pictures' => $pictures(20)])
            ->assertOk()->assertJsonCount(20, 'post.pictures');
        $this->actingAs($this->owner)->patchJson(route('projects.planner.posts.update', [$this->project, $post]), ['pictures' => $pictures(21)])
            ->assertJsonValidationErrors('pictures');
    }

    public function test_a_change_after_approval_makes_it_a_draft_again()
    {
        $post = $this->planned(['status' => Post::SCHEDULED]);

        // Its title is for the team: no new approval needed
        $this->actingAs($this->owner)->patchJson(route('projects.planner.posts.update', [$this->project, $post]), ['title' => 'Renamed'])
            ->assertJsonPath('post.status', 'scheduled');

        $this->actingAs($this->owner)->patchJson(route('projects.planner.posts.update', [$this->project, $post]), ['text' => 'Said otherwise'])
            ->assertJsonPath('post.status', 'draft');
    }

    public function test_it_is_scheduled_only_for_a_time_to_come_and_kept_once_posted()
    {
        $past = $this->planned(['status' => Post::APPROVED, 'at' => now()->subHour()]);
        $this->actingAs($this->owner)->putJson(route('projects.planner.posts.status', [$this->project, $past]), ['status' => 'scheduled'])
            ->assertJsonValidationErrors('status');

        $coming = $this->planned(['status' => Post::APPROVED, 'at' => now()->addDay()]);
        $this->actingAs($this->owner)->putJson(route('projects.planner.posts.status', [$this->project, $coming]), ['status' => 'scheduled'])
            ->assertJsonPath('post.status', 'scheduled');

        $posted = $this->planned(['status' => Post::POSTED]);
        $this->actingAs($this->owner)->patchJson(route('projects.planner.posts.update', [$this->project, $posted]), ['text' => 'Late edit'])
            ->assertJsonValidationErrors('post');
        $this->actingAs($this->owner)->putJson(route('projects.planner.posts.status', [$this->project, $posted]), ['status' => 'draft'])
            ->assertJsonValidationErrors('status');
    }

    public function test_a_post_of_another_project_is_not_reached_through_this_one()
    {
        $theirs = Post::factory()->create();

        $this->actingAs($this->owner)->patchJson(route('projects.planner.posts.update', [$this->project, $theirs]), ['text' => 'x'])->assertNotFound();
        $this->actingAs($this->owner)->deleteJson(route('projects.planner.posts.destroy', [$this->project, $theirs]))->assertNotFound();

        $mine = $this->planned();
        $this->actingAs($this->owner)->deleteJson(route('projects.planner.posts.destroy', [$this->project, $mine]))->assertOk();
        $this->assertModelMissing($mine);
    }

    public function test_an_agent_writes_each_platforms_version_for_a_person_to_keep()
    {
        Connection::factory()->forProject($this->project, $this->owner)->create([
            'name' => 'Local', 'service' => 'ollama', 'settings' => ['base_url' => 'http://ollama:11434', 'default_model' => 'qwen2.5:7b'],
        ]);
        $this->actingAs($this->owner)->post(route('projects.agents.store', $this->project), ['preset' => 'posts'])->assertRedirect();
        $agent = Agent::query()->of($this->project)->sole();
        $post = $this->planned([
            'text' => 'Our autumn mugs are in.',
            'versions' => ['facebook' => ['on' => true, 'text' => ''], 'threads' => ['on' => true, 'text' => '']],
        ]);

        // A model that answers as asked -- and for a platform it isn't going to
        $says = json_encode(['facebook' => 'Our autumn mugs are in! Which colour is yours?', 'threads' => 'Autumn mugs: in.', 'linkedin' => 'Not asked for']);
        $sent = [];
        Http::preventStrayRequests();
        Http::fake(['ollama:11434/v1/chat/completions' => function (Sent $request) use (&$says, &$sent) {
            $sent[] = $request->data();

            return Http::response('data: '.json_encode(['choices' => [['delta' => ['content' => $says]]]])."\n\ndata: [DONE]\n\n", 200, ['Content-Type' => 'text/event-stream']);
        }]);

        $this->actingAs($this->owner)->get(route('projects.planner.index', $this->project))
            ->assertInertia(fn (Assert $page) => $page->where('agents.0', ['ref_id' => $agent->ref_id, 'name' => 'Social media writer']));
        $this->actingAs($this->member('viewer'))->postJson(route('projects.planner.posts.write', [$this->project, $post]), ['agent' => $agent->ref_id])->assertForbidden();

        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.write', [$this->project, $post]), ['agent' => $agent->ref_id])
            ->assertOk()
            ->assertExactJson(['versions' => ['facebook' => 'Our autumn mugs are in! Which colour is yours?', 'threads' => 'Autumn mugs: in.'], 'agent' => 'Social media writer']);
        // Told each platform's limit and manner, and the post word for word -- and nothing is kept yet
        $this->assertStringContainsString('threads (Threads): at most 500 letters', $sent[0]['messages'][0]['content']);
        $this->assertStringContainsString('Our autumn mugs are in.', $sent[0]['messages'][1]['content']);
        $this->assertSame('', $post->refresh()->versionsOf()['facebook']['text']);

        // An answer in some other shape is said to be so
        $says = 'Sure! Here are some ideas.';
        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.write', [$this->project, $post]), ['agent' => $agent->ref_id])
            ->assertStatus(422)
            ->assertJsonPath('message', fn ($why) => str_contains($why, 'did not answer with a version for each platform'));

        // Nothing written yet: nothing to write it from
        $empty = $this->planned(['text' => '']);
        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.write', [$this->project, $empty]), ['agent' => $agent->ref_id])->assertJsonValidationErrors('post');
    }

    public function test_the_planner_is_a_project_app_beside_the_inbox()
    {
        $this->assertTrue(Apps::REGISTRY['planner']);

        $service = collect(Apps::templates())->firstWhere('key', 'customer-service');
        $this->assertContains('planner', $service['on']);
        $this->assertSame(['inbox', 'planner', 'chat'], $service['groups'][0]['apps']);
    }
}
