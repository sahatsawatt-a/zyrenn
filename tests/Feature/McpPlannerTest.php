<?php

namespace Tests\Feature;

use App\Mcp\Scopes;
use App\Mcp\Servers\Instructions;
use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Planner\ListPosts;
use App\Mcp\Tools\Planner\SavePost;
use App\Models\Drive\DriveFile;
use App\Models\Planner\Post;
use App\Models\Project;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\Fluent\AssertableJson;
use Tests\TestCase;

/**
 * A project's planned posts over MCP (#198): planned, written for each
 * platform, moved along and listed, by the project's name -- by the rules the
 * Planner page keeps.
 */
class McpPlannerTest extends TestCase
{
    use RefreshDatabase;

    private Project $project;

    private User $owner;

    protected function setUp(): void
    {
        parent::setUp();

        $this->owner = User::factory()->create();
        $this->project = Project::factory()->withMember($this->owner)->create(['name' => 'Lakeshore']);
    }

    public function test_a_post_is_planned_written_for_each_platform_approved_and_scheduled()
    {
        $temp = (string) tempnam(sys_get_temp_dir(), 'test-file-');
        file_put_contents($temp, base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='));
        $mug = DriveFile::keep($temp, 'mug.png', $this->project, null, $this->owner);

        // Instagram needs a picture: made, but not approved
        UserServer::actingAs($this->owner)
            ->tool(SavePost::class, [
                'project' => 'lakeshore',
                'title' => 'Autumn mugs',
                'text' => 'Our autumn mugs are in.',
                'at' => now()->addDays(2)->toIso8601String(),
                'versions' => ['threads' => ['on' => true, 'text' => 'Autumn mugs: in.']],
                'status' => 'approved',
            ])
            ->assertHasErrors(["Mend what each platform's tab says first. It is kept as a draft"]);
        $post = Post::sole();
        $this->assertSame(['Autumn mugs', true, 'Autumn mugs: in.'], [$post->title, $post->versionsOf()['threads']['on'], $post->versionsOf()['threads']['text']]);

        // A picture of the Drive's, and it is approved
        UserServer::actingAs($this->owner)
            ->tool(SavePost::class, ['project' => 'Lakeshore', 'post' => $post->ref_id, 'pictures' => [$mug->ref_id], 'status' => 'approved'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->where('status', 'approved')
                ->where('pictures', [['src' => "/drive/files/{$mug->ref_id}", 'name' => 'mug.png']])
                ->where('problems', [])
                ->where('url', route('projects.planner.index', $this->project).'?post='.$post->ref_id)
                ->etc());

        UserServer::actingAs($this->owner)
            ->tool(SavePost::class, ['project' => 'Lakeshore', 'post' => $post->ref_id, 'status' => 'scheduled'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json->where('status', 'scheduled')->etc());

        // Only a file of the project's own Drive
        UserServer::actingAs($this->owner)
            ->tool(SavePost::class, ['project' => 'Lakeshore', 'post' => $post->ref_id, 'pictures' => ['https://example.com/a.jpg']])
            ->assertHasErrors(["is not a file in \"Lakeshore\"'s Drive"]);
    }

    public function test_posts_are_listed_by_when_they_go_and_changed_only_by_those_allowed()
    {
        $later = Post::factory()->for($this->project)->create(['title' => 'Later', 'at' => now()->addDays(10)]);
        $sooner = Post::factory()->for($this->project)->create(['title' => 'Sooner', 'at' => now()->addDay(), 'status' => Post::APPROVED]);
        Post::factory()->create(['title' => 'Another project\'s']);

        UserServer::actingAs($this->owner)
            ->tool(ListPosts::class, ['project' => 'Lakeshore'])
            ->assertOk()
            ->assertStructuredContent(fn (AssertableJson $json) => $json
                ->has('posts', 2)
                ->where('posts.0.title', 'Sooner')
                ->where('posts.1.title', 'Later')
                ->etc());

        UserServer::actingAs($this->owner)
            ->tool(ListPosts::class, ['project' => 'Lakeshore', 'status' => 'approved', 'to' => now()->addDays(3)->toDateString()])
            ->assertStructuredContent(fn (AssertableJson $json) => $json->has('posts', 1)->where('posts.0.ref_id', $sooner->ref_id)->etc());

        // A draft is approved before it is scheduled
        UserServer::actingAs($this->owner)
            ->tool(SavePost::class, ['project' => 'Lakeshore', 'post' => $later->ref_id, 'status' => 'scheduled'])
            ->assertHasErrors(['Approve it first']);

        $viewer = User::factory()->create();
        $this->project->members()->attach($viewer, ['role' => Project::VIEWER]);
        UserServer::actingAs($viewer)->tool(ListPosts::class, ['project' => 'Lakeshore'])->assertOk();
        UserServer::actingAs($viewer)
            ->tool(SavePost::class, ['project' => 'Lakeshore', 'post' => $later->ref_id, 'text' => 'Mine'])
            ->assertHasErrors(['only its owners and editors can plan posts']);
    }

    public function test_a_key_is_given_the_planner_as_a_part_of_its_own()
    {
        $this->assertSame(['part' => 'planner', 'changes' => false], Scopes::of(ListPosts::class));
        $this->assertSame(['part' => 'planner', 'changes' => true], Scopes::of(SavePost::class));

        // A key sees the lines of its own parts, chats and posts apart
        $text = Instructions::text(global: false, parts: ['planner']);
        $this->assertStringContainsString('save-post', $text);
        $this->assertStringNotContainsString('say-in-chat', $text);
    }
}
