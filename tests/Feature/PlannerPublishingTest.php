<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Workflows\UpdateWorkflow;
use App\Models\Connection;
use App\Models\Drive\DriveFile;
use App\Models\Planner\Post;
use App\Models\Project;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Planner\PlannerWorkflow;
use App\Support\Planner\Publishing;
use App\Support\Workflow\Listeners;
use App\Support\Workflow\References;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

/**
 * Planned posts put out by the project's workflow (#198): made by the
 * Planner, its two steps kept, started when a post is due or published now,
 * each platform's post step given the post's own words for it and its
 * pictures, and how each went kept on the post -- tried again only where it
 * failed. Through the real queue; the platforms are faked.
 */
class PlannerPublishingTest extends TestCase
{
    use RefreshDatabase;

    /** A 1x1 transparent PNG. */
    private const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    private User $owner;

    private Project $project;

    /** Whether LinkedIn takes a post, for now. */
    private bool $linkedInTakes = true;

    /** How often Instagram has been asked how its post stands: still working through it the first time. */
    private int $instagramAsked = 0;

    protected function setUp(): void
    {
        parent::setUp();

        config(['queue.default' => 'database', 'services.workflows.public_url' => 'https://hooks.example.test']);
        Http::preventStrayRequests();
        Http::fake(fn (Request $request) => match (true) {
            str_ends_with($request->url(), '/1001/photos') => Http::response(['id' => 'photo-'.Http::recorded()->count(), 'post_id' => '1001_77']),
            str_ends_with($request->url(), '/1001/feed') => Http::response(['id' => '1001_55']),
            str_contains($request->url(), 'api.linkedin.com/v2/ugcPosts') => $this->linkedInTakes
                ? Http::response(['id' => 'urn:li:share:9'], 201, ['x-restli-id' => 'urn:li:share:9'])
                : Http::response(['message' => 'Content is a duplicate of urn:li:share:7', 'status' => 422], 422),
            str_ends_with((string) parse_url($request->url(), PHP_URL_PATH), '/1789/media') => Http::response(['id' => 'box-1']),
            str_ends_with((string) parse_url($request->url(), PHP_URL_PATH), '/box-1') => Http::response(['status_code' => $this->instagramAsked++ === 0 ? 'IN_PROGRESS' : 'FINISHED']),
            str_ends_with((string) parse_url($request->url(), PHP_URL_PATH), '/1789/media_publish') => Http::response(['id' => '17900']),
            str_ends_with((string) parse_url($request->url(), PHP_URL_PATH), '/17900') => Http::response(['permalink' => 'https://www.instagram.com/p/AbC/']),
            default => Http::response(['error' => 'not faked: '.$request->url()], 500),
        });

        $this->owner = User::factory()->create();
        $this->project = Project::factory()->withMember($this->owner)->create();
    }

    /**
     * The project's own workflow, as the Planner makes it, with an account
     * on these platforms.
     *
     * @param  list<string>  $platforms
     */
    private function publishing(array $platforms): Workflow
    {
        foreach ($platforms as $platform) {
            Connection::factory()->{$platform}()->forProject($this->project, $this->owner)->create();
        }

        $workflow = PlannerWorkflow::make($this->project, $this->owner);
        $this->assertSame([], References::allProblems($workflow));

        return $workflow;
    }

    private function picture(string $name): string
    {
        $temp = (string) tempnam(sys_get_temp_dir(), 'test-file-');

        if (str_ends_with($name, '.jpg')) {
            $image = imagecreatetruecolor(2, 2);
            imagejpeg($image, $temp);
        } else {
            file_put_contents($temp, base64_decode(self::PNG));
        }

        return '/drive/files/'.DriveFile::keep($temp, $name, $this->project, null, $this->owner)->ref_id;
    }

    /** @param  array<string, mixed>  $values */
    private function planned(array $values = []): Post
    {
        return Post::factory()->for($this->project)->create([
            'status' => Post::APPROVED,
            'text' => 'Autumn is here.',
            ...$values,
        ]);
    }

    private function publishNow(Post $post): void
    {
        $this->actingAs($this->owner)
            ->postJson(route('projects.planner.posts.publish', [$this->project, $post]))
            ->assertOk()
            ->assertJsonPath('post.status', Post::PUBLISHING);
        $this->work();
    }

    /** @return list<string> */
    private function calls(): array
    {
        return Http::recorded()->map(fn (array $pair) => $pair[0]->method().' '.preg_replace('#^https://(graph\.facebook\.com/v25\.0|api\.linkedin\.com)#', '', strtok($pair[0]->url(), '?')))->values()->all();
    }

    public function test_published_now_it_goes_out_on_each_platform_in_its_own_words()
    {
        $this->publishing(['facebook', 'linkedin']);
        $post = $this->planned(['versions' => ['facebook' => ['on' => true, 'text' => ''], 'linkedin' => ['on' => true, 'text' => 'Autumn, for colleagues.']]]);

        $this->publishNow($post);

        $this->assertSame(['POST /1001/feed', 'POST /v2/ugcPosts'], $this->calls());
        $sent = Http::recorded()->values();
        $this->assertSame('Autumn is here.', $sent[0][0]->data()['message']);
        $this->assertSame('Autumn, for colleagues.', $sent[1][0]->data()['specificContent']['com.linkedin.ugc.ShareContent']['shareCommentary']['text']);

        $post->refresh();
        $this->assertSame(Post::POSTED, $post->status);
        $this->assertSame(['state' => 'posted', 'url' => 'https://www.facebook.com/1001_55'], array_diff_key($post->results['facebook'], ['at' => 1]));
        $this->assertSame('https://www.linkedin.com/feed/update/urn:li:share:9/', $post->results['linkedin']['url']);

        // Out: not again, and kept as it went
        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.publish', [$this->project, $post]))->assertJsonValidationErrors(['status' => 'It has gone out already.']);
    }

    public function test_where_it_failed_it_says_why_and_is_tried_again_there_alone()
    {
        $this->publishing(['facebook', 'linkedin']);
        $post = $this->planned(['versions' => ['facebook' => ['on' => true, 'text' => ''], 'linkedin' => ['on' => true, 'text' => '']]]);
        $this->linkedInTakes = false;

        $this->publishNow($post);

        $post->refresh();
        $this->assertSame(Post::FAILED, $post->status);
        $this->assertSame('posted', $post->results['facebook']['state']);
        $this->assertSame('failed', $post->results['linkedin']['state']);
        $this->assertStringContainsString('duplicate', $post->results['linkedin']['error']);

        // Tried again: LinkedIn alone -- Facebook has it already
        $this->linkedInTakes = true;
        $before = count($this->calls());
        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.publish', [$this->project, $post]))->assertOk();
        $this->work();

        $this->assertSame(['POST /v2/ugcPosts'], array_slice($this->calls(), $before));
        $this->assertSame(Post::POSTED, $post->refresh()->status);
    }

    public function test_its_pictures_go_as_one_or_several_as_there_are()
    {
        $this->publishing(['facebook']);
        $one = $this->planned(['pictures' => [['src' => $this->picture('front.png'), 'name' => 'front.png']]]);
        $this->publishNow($one);
        $this->assertSame(['POST /1001/photos'], $this->calls());
        $this->assertSame(Post::POSTED, $one->refresh()->status);

        $two = $this->planned(['pictures' => [['src' => $this->picture('a.png'), 'name' => 'a.png'], ['src' => $this->picture('b.png'), 'name' => 'b.png']]]);
        $this->publishNow($two);
        // Each handed over unseen, then one post shows them together
        $this->assertSame(['POST /1001/photos', 'POST /1001/photos', 'POST /1001/feed'], array_slice($this->calls(), 1));
        $this->assertSame(Post::POSTED, $two->refresh()->status);
    }

    public function test_while_instagram_works_through_its_picture_the_step_waits_for_it_alone()
    {
        $this->publishing(['facebook', 'instagram']);
        $post = $this->planned([
            'pictures' => [['src' => $this->picture('mug.jpg'), 'name' => 'mug.jpg']],
            'versions' => ['facebook' => ['on' => true, 'text' => ''], 'instagram' => ['on' => true, 'text' => 'Autumn. #mugs']],
        ]);

        $this->publishNow($post);
        $post->refresh();
        // Facebook is out already; Instagram is still working through the picture
        $this->assertSame([Post::PUBLISHING, 'posted', 'going'], [$post->status, $post->results['facebook']['state'], $post->results['instagram']['state']]);

        $this->travel(15)->seconds();
        $this->work();

        $post->refresh();
        $this->assertSame([Post::POSTED, 'https://www.instagram.com/p/AbC/'], [$post->status, $post->results['instagram']['url']]);
        // Each once: Facebook not again when the step carried on
        $this->assertSame(1, collect($this->calls())->filter(fn (string $call) => $call === 'POST /1001/photos')->count());
        $made = Http::recorded(fn ($request) => str_ends_with((string) parse_url($request->url(), PHP_URL_PATH), '/1789/media'))->values();
        $this->assertCount(1, $made);
        $this->assertSame('Autumn. #mugs', $made[0][0]['caption']);
    }

    public function test_a_scheduled_post_goes_when_its_time_comes_once()
    {
        $this->publishing(['facebook']);
        $due = $this->planned(['status' => Post::SCHEDULED, 'at' => now()->subMinute()]);
        $later = $this->planned(['status' => Post::SCHEDULED, 'at' => now()->addHour()]);
        $approved = $this->planned(['at' => now()->subMinute()]);

        $this->artisan('planner:due')->assertSuccessful();
        $this->artisan('planner:due')->assertSuccessful();
        $this->work();

        $this->assertSame(['POST /1001/feed'], $this->calls());
        $this->assertSame([Post::POSTED, Post::SCHEDULED, Post::APPROVED], [$due->refresh()->status, $later->refresh()->status, $approved->refresh()->status]);
    }

    public function test_where_it_has_no_account_or_the_workflow_is_off_it_fails_and_says_so()
    {
        // Facebook alone has an account: Instagram fails there, saying where to choose one
        $workflow = $this->publishing(['facebook']);
        $post = $this->planned([
            'pictures' => [['src' => $this->picture('mug.png'), 'name' => 'mug.png']],
            'versions' => ['facebook' => ['on' => true, 'text' => ''], 'instagram' => ['on' => true, 'text' => '']],
        ]);
        $this->publishNow($post);
        $post->refresh();
        $this->assertSame([Post::FAILED, 'posted'], [$post->status, $post->results['facebook']['state']]);
        $this->assertStringContainsString('No Instagram account is chosen for it: choose one in "Publish the post"', $post->results['instagram']['error']);

        // Switched off: nothing runs, and it says so
        $workflow->forceFill(['enabled' => false])->save();
        Listeners::rebuild($workflow);
        $off = $this->planned();
        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.publish', [$this->project, $off]))
            ->assertOk()
            ->assertJsonPath('post.status', Post::FAILED)
            ->assertJsonPath('post.results.facebook.error', 'Its workflow "Publish planned posts" is switched off: switch it on in the project\'s Workflows.');
    }

    public function test_a_platform_no_word_comes_back_for_within_the_hour_has_failed()
    {
        // A workflow of the project's own, made by hand, that never says how it went
        $silent = Workflow::factory()->forProject($this->project, $this->owner)->create(['definition' => ['nodes' => [
            ['id' => 'due', 'key' => 'due', 'type' => 'trigger.post', 'position' => ['x' => 0, 'y' => 0], 'config' => []],
        ], 'edges' => []]]);
        $version = $silent->freeze(WorkflowVersion::PUBLISHED, $this->owner);
        $silent->forceFill(['published_version_id' => $version->id, 'enabled' => true])->save();
        Listeners::rebuild($silent->fresh());

        $post = $this->planned();
        $this->publishNow($post);
        // It starts on a post: the Planner makes no second
        $this->assertSame(1, Workflow::where('project_id', $this->project->id)->count());
        $this->assertSame([Post::PUBLISHING, 'going'], [$post->refresh()->status, $post->results['facebook']['state']]);

        $this->travel(Publishing::ANSWER_MINUTES + 1)->minutes();
        $this->artisan('planner:due')->assertSuccessful();

        $post->refresh();
        $this->assertSame([Post::FAILED, Publishing::UNANSWERED], [$post->status, $post->results['facebook']['error']]);
    }

    public function test_while_it_goes_out_it_is_not_changed()
    {
        $post = $this->planned(['status' => Post::PUBLISHING]);

        $this->actingAs($this->owner)->patchJson(route('projects.planner.posts.update', [$this->project, $post]), ['text' => 'Late'])->assertJsonValidationErrors('post');
        $this->actingAs($this->owner)->putJson(route('projects.planner.posts.status', [$this->project, $post]), ['status' => 'draft'])->assertJsonValidationErrors('status');
        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.publish', [$this->project, $post]))->assertJsonValidationErrors(['status' => 'It is going out now.']);

        // A draft is approved first
        $draft = $this->planned(['status' => Post::DRAFT]);
        $this->actingAs($this->owner)->postJson(route('projects.planner.posts.publish', [$this->project, $draft]))->assertJsonValidationErrors(['status' => 'Approve it first.']);
    }

    public function test_the_planner_makes_its_workflow_once_and_its_two_steps_stay()
    {
        $page = Connection::factory()->facebook()->forProject($this->project, $this->owner)->create();
        $viewer = User::factory()->create();
        $this->project->members()->attach($viewer, ['role' => Project::VIEWER]);

        // A viewer makes nothing; the first who can change the project does, once
        $this->actingAs($viewer)->get(route('projects.planner.index', $this->project))->assertOk()->assertInertia(fn (Assert $page) => $page->where('publishing', null));
        $this->actingAs($this->owner)->get(route('projects.planner.index', $this->project))->assertOk();
        $this->actingAs($this->owner)->get(route('projects.planner.index', $this->project))
            ->assertInertia(fn (Assert $shown) => $shown
                ->where('publishing.title', 'Publish planned posts')
                ->where('publishing.enabled', true)
                ->where('publishing.accounts', ['facebook' => 'Shop page', 'instagram' => null, 'threads' => null, 'linkedin' => null]));

        $workflow = Workflow::where('project_id', $this->project->id)->sole();
        $this->assertSame(['trigger.post', 'planner.publish'], array_column($workflow->definition['nodes'], 'type'));
        $this->assertSame([true, true], array_column($workflow->definition['nodes'], 'kept'));
        $this->assertSame($page->ref_id, $workflow->definition['nodes'][1]['config']['facebook']);
        $this->assertNotNull($workflow->published_version_id);

        // Steps added after it, and its settings changed: kept
        $more = $workflow->definition;
        $more['nodes'][1]['config']['facebook_text'] = '{{ trigger.facebook.text }} #shop';
        $more['nodes'][] = ['id' => 'note', 'key' => 'note', 'type' => 'logic.if', 'position' => ['x' => 640, 'y' => 0], 'config' => ['condition' => 'len(node("publish").failed) > 0']];
        $more['edges'][] = ['id' => 'publish.out.note', 'source' => 'publish', 'sourceHandle' => 'out', 'target' => 'note'];
        $this->actingAs($this->owner)->patchJson(route('workflows.update', $workflow), ['definition' => $more, 'revision' => $workflow->revision])->assertOk();

        // Taken away -- in the editor, or over MCP -- it is not
        $without = $workflow->refresh()->definition;
        $without['nodes'] = array_values(array_filter($without['nodes'], fn (array $node) => $node['key'] !== 'publish'));
        $without['edges'] = [];
        $this->actingAs($this->owner)->patchJson(route('workflows.update', $workflow), ['definition' => $without, 'revision' => $workflow->revision])
            ->assertStatus(422)
            ->assertJsonPath('errors.definition.0', fn (string $why) => str_contains($why, '"Publish the post" is what this workflow is made around'));

        UserServer::actingAs($this->owner)
            ->tool(UpdateWorkflow::class, ['project' => $this->project->ref_id, 'ref_id' => $workflow->ref_id, 'remove' => ['due']])
            ->assertHasErrors(['"A planned post is due" is what this workflow is made around']);
        $this->assertSame(['due', 'publish', 'note'], array_column($workflow->refresh()->definition['nodes'], 'key'));
    }
}
