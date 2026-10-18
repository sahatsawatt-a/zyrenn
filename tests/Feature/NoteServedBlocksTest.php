<?php

namespace Tests\Feature;

use App\Mcp\Servers\UserServer;
use App\Mcp\Tools\Notes\CreateNote;
use App\Models\Note\Note;
use App\Models\User;
use App\Models\Workflow\Workflow;
use App\Models\Workflow\WorkflowVersion;
use App\Support\Live\Collab;
use App\Support\Workflow\Engine;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

/**
 * Nothing is written into a note that the built app being served would drop
 * (#65): its editor deletes a kind of block it doesn't know the next time
 * the note is opened -- which is how a lesson lost its videos.
 */
class NoteServedBlocksTest extends TestCase
{
    use RefreshDatabase;

    private const VIDEO = ['type' => 'youtube', 'attrs' => ['video' => 'dQw4w9WgXcQ', 'start' => null, 'caption' => null]];

    private string $public;

    protected function setUp(): void
    {
        parent::setUp();

        // A public folder of the test's own, so the real build is never touched
        $this->public = storage_path('framework/testing/served-'.uniqid());
        File::ensureDirectoryExists($this->public.'/build');
        $this->app->usePublicPath($this->public);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->public);

        parent::tearDown();
    }

    /** The app is served built, from a build that knows these kinds of block. */
    private function served(array $types): void
    {
        config(['app.serve_built' => true]);
        File::put($this->public.'/build/note-blocks.json', json_encode(['types' => $types]));
    }

    private function doc(array ...$blocks): array
    {
        return ['type' => 'doc', 'content' => [['type' => 'paragraph', 'content' => [['type' => 'text', 'text' => 'Watch']]], ...$blocks]];
    }

    public function test_a_kind_the_served_build_lacks_is_refused_with_why()
    {
        $this->served(['paragraph', 'heading', 'codeBlock']);
        $note = Note::factory()->create(['content' => $this->doc()]);

        try {
            $note->update(['content' => $this->doc(self::VIDEO)]);
            $this->fail('A YouTube block was written for a build without them.');
        } catch (ValidationException $refused) {
            $this->assertStringContainsString('"youtube"', $refused->getMessage());
            $this->assertStringContainsString('npx vp build', $refused->getMessage());
        }

        $this->assertCount(1, $note->fresh()->content['content']);
    }

    public function test_over_mcp_it_says_so_and_writes_nothing()
    {
        $this->served(['paragraph', 'heading', 'codeBlock']);
        $user = User::factory()->create();

        UserServer::actingAs($user)
            ->tool(CreateNote::class, ['title' => 'Lesson 3', 'markdown' => "Watch:\n\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ"])
            ->assertHasErrors(['built without']);

        $this->assertSame(0, $user->notes()->count());
    }

    public function test_a_build_that_knows_the_kind_is_written_to_as_ever()
    {
        $this->served(['paragraph', 'heading', 'codeBlock', 'youtube']);
        $note = Note::factory()->create(['content' => $this->doc()]);

        $note->update(['content' => $this->doc(self::VIDEO)]);

        $this->assertSame('youtube', $note->fresh()->content['content'][1]['type']);
    }

    public function test_the_dev_server_and_a_build_from_before_the_list_are_left_alone()
    {
        $note = Note::factory()->create(['content' => $this->doc()]);

        // Not served built: the dev server knows every kind there is
        config(['app.serve_built' => false]);
        File::put($this->public.'/build/note-blocks.json', json_encode(['types' => ['paragraph']]));
        $note->update(['content' => $this->doc(self::VIDEO)]);

        // Served built, by a build that didn't carry the list
        config(['app.serve_built' => true]);
        File::delete($this->public.'/build/note-blocks.json');
        $note->update(['content' => $this->doc(self::VIDEO, self::VIDEO)]);

        $this->assertCount(3, $note->fresh()->content['content']);
    }

    public function test_what_an_editor_stores_through_the_collaboration_server_is_kept()
    {
        $this->served(['paragraph']);
        $note = Note::factory()->create(['content' => $this->doc()]);

        // It came from a page of the served build, through the collaboration
        // server, and is already in everyone's live copy: refusing it would
        // only have the server retry it
        $note->forceFill(['ydoc' => base64_encode('state'), 'content' => $this->doc(self::VIDEO)])->save();

        $this->assertSame('youtube', $note->fresh()->content['content'][1]['type']);
    }

    public function test_a_workflow_step_that_would_write_one_fails_saying_why()
    {
        $this->served(['paragraph', 'heading', 'codeBlock']);
        $user = User::factory()->create();
        $note = Note::factory()->for($user)->create(['title' => 'Watch list', 'content' => $this->doc()]);
        $node = fn (string $key, string $type, array $config) => ['id' => $key, 'key' => $key, 'type' => $type, 'position' => ['x' => 0, 'y' => 0], 'config' => $config];
        $workflow = Workflow::factory()->steps([
            $node('start', 'trigger.manual', ['payload' => '{"n":1}']),
            $node('add', 'note.append', ['note' => 'Watch list', 'markdown' => 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'where' => 'end']),
        ], [['id' => 'start.out.add', 'source' => 'start', 'sourceHandle' => 'out', 'target' => 'add']])->for($user)->create();

        // Run as a worker runs it, off the queue
        config(['queue.default' => 'database']);
        $run = Engine::start($workflow, $workflow->freeze(WorkflowVersion::TEST, $user), $user);
        $this->work();

        $this->assertStringContainsString('built without', (string) $run->fresh()->error);
        $this->assertCount(1, $note->fresh()->content['content']);
    }

    public function test_a_live_edit_is_refused_before_it_reaches_the_live_copy()
    {
        $this->served(['paragraph']);
        config(['services.collab.url' => 'http://collab:1234', 'services.collab.secret' => 'secret']);
        Http::fake();
        $note = Note::factory()->create(['content' => $this->doc()]);

        $this->expectException(ValidationException::class);

        try {
            Collab::apply($note, [['do' => 'insert', 'at' => 'end', 'nodes' => [self::VIDEO]]]);
        } finally {
            Http::assertNothingSent();
        }
    }
}
